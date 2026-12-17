// SC1. Webhook por detalle Apify y retorno por consulta pública. Ambos pasan por el mismo historial idempotente.
// SC1. Vincular la consulta de DaviPay al pedido autorizado o al aviso firmado. Fallar cerrado sin evidencia.
// SC1. Recuperar el último intento verificado del pedido firmado. No liberar reservas por errores de consulta.
// SC1. Coordina Smart Checkout con sesiones firmadas, catálogo, historial y aprobación atómica.
// Solo servidor. El navegador no decide el monto, la factura, el estado ni el ambiente.
import 'server-only';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { validPaymentOrigin, validPaymentReference, allowPaymentRequest, paymentClientIp } from '@/app/lib/payment-security';
import { maintenancePurchaseGuard } from '@/app/lib/maintenance';
import { enviarNotificacionAdmin } from '@/app/lib/procesar-pedido-wompi-aprobado';
import { approveOrder } from '../../checkout/server/approval';
import { readSession, sessionFields } from '../../checkout/server/session';
import { quoteOrder } from '../../checkout/server/quote';
import { evaluateObservation } from '../core/observation';
import { cop } from '../core/money';
import { openSession, lookupSignedDetail, lookupSmart, signedNotice, validPayco } from '../adapters/davipay/smart';
import { smartConfig, type SmartConfig } from './smart-config';

const dbClient = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,
  {auth:{persistSession:false,autoRefreshToken:false}});
type DB = ReturnType<typeof dbClient>;
const json = (data:object,status=200) => Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const provider = 'davipay-smart';
const pending = () => json({ok:false,status:'PENDING'},202);

// La respuesta firmada identifica la transacción. El estado se lee por un canal independiente.
async function reconcile(db:DB,config:SmartConfig,lookup:string,order?:string,notice?:NonNullable<ReturnType<typeof signedNotice>>) {
  if (!order && !notice) throw Error('Falta el pedido o el aviso firmado');
  const evidence = notice ? await lookupSignedDetail(config,notice.paymentRef) : await lookupSmart(config,lookup);
  const invoice = evidence.attemptReference;
  if (notice && (notice.invoice!==invoice || notice.tx!==evidence.transactionId || notice.amount!==evidence.amount.pesos)) throw Error();
  const {data:t,error} = await db.from('transacciones_pago')
    .select('referencia_pedido,referencia_intento,estado,version,monto_cop,id_externo,en_revision,metodo,ambiente,proveedor,comercio')
    .eq('referencia_intento',invoice).maybeSingle();
  if (error || !t || t.en_revision || t.metodo!=='HOSTED' || (order && order!==t.referencia_pedido)) throw Error();
  const decision = evaluateObservation({provider:t.proveedor,environment:t.ambiente,merchantId:t.comercio,
    attemptReference:t.referencia_intento,orderReference:t.referencia_pedido,method:'HOSTED',
    status:t.estado,transactionId:t.id_externo??undefined,amount:cop(Number(t.monto_cop))},evidence);
  if (decision.type==='REVIEW') throw Error();
  const outcome = decision.type==='ACCEPT'?decision.outcome:evidence.outcome;
  if (decision.type==='ACCEPT') {
    const saved = await db.rpc('registrar_evento_pago',{p_intento:invoice,p_version:t.version,
      p_estado:outcome.status,p_externo:evidence.transactionId,p_revision:null,
      p_motivo:outcome.status==='PENDING'?outcome.reason:null});
    if (saved.error || !saved.data) throw Error();
  }
  // Reintentar la aplicación si falló después de persistir la aprobación. La RPC comprueba conflictos.
  if (!config.test && outcome.status==='APPROVED') {
    const result = await approveOrder(db,invoice);
    if (result.primera) await enviarNotificacionAdmin('Pago DaviPay confirmado · '+t.referencia_pedido+' · $'+evidence.amount.pesos+' COP').catch(()=>false);
    if (result.stockPendiente) throw Error();
  }
  return outcome.status;
}

export async function smartRequest(req:Request,start:boolean) {
  const config = smartConfig();
  if (!config || !validPaymentOrigin(req) || req.headers.get('origin')!==config.origin) return json({error:'Checkout no disponible.'},403);
  const ip = paymentClientIp(req)??'unknown';
  if (!allowPaymentRequest('smart:'+start+':'+ip,start?5:80, start?900000:60000)) return json({error:'Espera antes de volver a intentar.'},429);
  try {
    if (start) {
      const maintenance = await maintenancePurchaseGuard();
      if (maintenance) return maintenance;
    }
    const {reference,refPayco} = await req.json();
    const verify = validPaymentReference(reference) && readSession(req,reference);
    if (!verify) return json({error:'Sesión vencida.'},403);
    const db = dbClient();
    const {data:row,error} = await db.from('ventas_realizadas').select(sessionFields).eq('referencia_pedido',reference).maybeSingle();
    // Solo el estado cambia al confirmar. Nunca aceptar un pedido distinto con el mismo importe.
    if (error || !row || !verify({...row,estado_pago:'PENDIENTE'})) return json({error:'Pedido no autorizado.'},403);
    if (!start && row.estado_pago==='APROBADO' && !config.test) return json({ok:true,status:'APPROVED'});
    if (row.estado_pago!=='PENDIENTE') return json({error:'El pedido ya no está pendiente.'},409);
    if (!start) {
      // El SDK puede cerrarse sin referencia. Un webhook ya verificado sigue siendo válido.
      if (validPayco(refPayco)) {
        try {
          const status = await reconcile(db,config,refPayco,reference);
          if (status==='APPROVED' && !config.test) return json({ok:true,status,test:false});
        } catch {
          // Una consulta fallida no invalida un resultado persistido por el otro canal.
        }
      }
      // Un retorno antiguo nunca debe ofrecer un reintento sobre una reserva más reciente.
      const {data:last,error:readError} = await db.from('transacciones_pago')
        .select('estado,id_externo,en_revision,metodo,ambiente,proveedor,comercio,monto_cop,referencia_pedido')
        .eq('referencia_pedido',reference).order('id',{ascending:false}).limit(1).maybeSingle();
      if (readError || !last || last.referencia_pedido!==reference || last.en_revision ||
          last.metodo!=='HOSTED' || last.ambiente!==config.environment || last.proveedor!==provider ||
          last.comercio!==config.merchantId || Number(last.monto_cop)!==Number(row.monto_total) ||
          !validPayco(last.id_externo)) return pending();
      if (last.estado==='APPROVED' && config.test) return json({ok:false,status:'APPROVED',test:true});
      if (last.estado==='DECLINED' || last.estado==='FAILED') {
        return json({ok:false,status:last.estado,test:config.test,retry:true,total:Number(last.monto_cop)});
      }
      return pending();
    }
    if (!allowPaymentRequest('smart-order:'+reference,3,900000)) return json({error:'Demasiados intentos para el pedido.'},429);
    const lines = row.detalle_compra.filter((l:{es_envio?:boolean})=>!l.es_envio);
    const quote = await quoteOrder(db,lines,row.ciudad);
    if (!quote || quote.amount.pesos!==Number(row.monto_total)) return json({error:'Verifica el precio y el stock.'},409);
    const invoice = 'SC-'+randomUUID().replaceAll('-','');
    const reserved = await db.rpc('iniciar_intento_pago_verificado',{p_pedido:reference,p_intento:invoice,
      p_proveedor:provider,p_comercio:config.merchantId,p_ambiente:config.environment,p_metodo:'HOSTED',
      p_monto:quote.amount.pesos,p_version_pedido:row});
    if (reserved.error || !reserved.data) return json({error:'No se pudo reservar otro intento. Consulta tu pedido antes de pagar.'},409);
    return json(await openSession(config,invoice,reference,quote.amount.pesos));
  } catch {
    return start?json({error:'No se pudo abrir DaviPay. Verifica tu pedido antes de reintentar.'},503):pending();
  }
}

export async function smartNotice(req:Request) {
  const config = smartConfig();
  if (!config) return json({ok:false},503);
  if (req.method==='POST' && !req.headers.get('content-type')?.toLowerCase().startsWith('application/x-www-form-urlencoded')) return json({ok:false},415);
  if (Number(req.headers.get('content-length'))>32768) return json({ok:false},413);
  try {
    const raw = req.method==='GET'?new URL(req.url).search.slice(1):await req.text();
    if (raw.length>32768) return json({ok:false},413);
    const notice = signedNotice(config,new URLSearchParams(raw));
    if (!notice) return json({ok:false},401);
    await reconcile(dbClient(),config,notice.paymentRef,undefined,notice);
    return json({ok:true});
  } catch { return json({ok:false},503); }
}
