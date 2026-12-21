// Tras fase 7. Numeración visible de pedidos en Supabase. Conservar referencias de pago e historial.
// SC1. Aplicar mínimo y cerrar solo reservas nuevas con fallo inequívoco mediante la RPC versionada.
// Conciliación DaviPay. Registrar conflictos autenticados en SC1 sin aprobar por retorno ni sustituir identificadores.
// L1. Usar notificaciones-venta desde el servidor. Mantener separadas las revisiones y las ventas.
// SC1. Reservar una factura por intento público y notificar solo la primera aprobación verificada.
// SC1. Indicar cobertura desde la venta autenticada sin exponer la ciudad.
// SC1. Reservar una única factura real con la RPC atómica de Supabase antes de contactar a Apify.
// SC1. Confirmar recepción solo tras encolar en Supabase. Reutilizar la conciliación desde el proceso PM2.
// SC1. Resolver carreras de versión entre webhook y retorno con Supabase. Registrar solo causas técnicas en PM2.
// SC1. Webhook por detalle Apify y retorno por consulta pública. Ambos pasan por el mismo historial idempotente.
// SC1. Vincular la consulta de DaviPay al pedido autorizado o al aviso firmado. Fallar cerrado sin evidencia.
// SC1. Recuperar el último intento verificado del pedido firmado. No liberar reservas por errores de consulta.
// SC1. Coordina Smart Checkout con sesiones firmadas, catálogo, historial y aprobación atómica.
// Solo servidor. El navegador no decide el monto, la factura, el estado ni el ambiente.
import 'server-only';
import { esCiudadEnvioLocal, MINIMO_DAVIPAY_COP, MENSAJE_MINIMO_DAVIPAY } from '@/app/lib/checkout-config';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { validPaymentOrigin, validPaymentReference, allowPaymentRequest, paymentClientIp } from '@/app/lib/payment-security';
import { maintenancePurchaseGuard } from '@/app/lib/maintenance';
import { enviarNotificacionAdmin, mensajeVenta } from '@/app/lib/notificaciones-venta';
import { approveOrder } from '../../checkout/server/approval';
import { readSession, sessionFields } from '../../checkout/server/session';
import { quoteOrder } from '../../checkout/server/quote';
import { evaluateObservation } from '../core/observation';
import { cop } from '../core/money';
import { openSession, SessionFailure, lookupSignedDetail, lookupSmart, signedNotice, validPayco } from '../adapters/davipay/smart';
import { pilotInvoice, pilotAmount, pilotOpen, publicSales, smartConfig, type SmartConfig } from './smart-config';
import { reportVerification, VerificationError } from '../adapters/davipay/verification-error';
import type { PaymentObservation } from '../core/attempt';

export const dbClient = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,
  {auth:{persistSession:false,autoRefreshToken:false}});
type DB = ReturnType<typeof dbClient>;
const json = (data:object,status=200) => Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const provider = 'davipay-smart';
const pending = () => json({ok:false,status:'PENDING'},202);


// La respuesta firmada identifica la transacción. El estado se lee por un canal independiente.
async function reconcile(db:DB,config:SmartConfig,lookup:string,order?:string,notice?:NonNullable<ReturnType<typeof signedNotice>>,queued=false) {
  if (!order && !notice) throw Error('Falta el pedido o el aviso firmado');
  const evidence = notice ? await lookupSignedDetail(config,notice.paymentRef,queued) : await lookupSmart(config,lookup);
  const invoice = evidence.attemptReference;
  if (notice && (notice.invoice!==invoice || notice.tx!==evidence.transactionId || notice.amount!==evidence.amount.pesos)) {
    throw new VerificationError('notice');
  }
  const {status,orderReference} = await persistObservation(db,evidence,order,queued && !!notice);
  // La RPC de aprobación sigue siendo la única que autoriza la primera notificación y el inventario.
  if (!config.test && status==='APPROVED') {
    await applyVerifiedOrder(db,invoice,orderReference);
  }
  return status;
}

// Tanto el worker como la conciliación autorizada pasan por la misma RPC idempotente.
export async function applyVerifiedOrder(db:DB,invoice:string,orderReference:string) {
  const result = await approveOrder(db,invoice).catch(()=>{throw new VerificationError('approval');});
  let avisoAceptado: boolean | null = null;
  if (result.primera) {
    try {
      const {data:sale,error}=await db.from('ventas_realizadas')
        .select('numero_pedido,monto_total,nombre_cliente,ciudad,detalle_compra').eq('referencia_pedido',orderReference).maybeSingle();
      if (error || !sale) throw new VerificationError('notification');
      avisoAceptado = await enviarNotificacionAdmin(mensajeVenta(sale));
    }
    catch { throw new VerificationError('notification'); }
  }
  if (result.stockPendiente) throw new VerificationError('stock');
  return {...result,avisoAceptado};
}

async function persistObservation(db:DB,evidence:PaymentObservation,order:string|undefined,signed:boolean,reloaded=false):Promise<{status:PaymentObservation['outcome']['status'];orderReference:string}> {
  const invoice = evidence.attemptReference;
  const {data:t,error} = await db.from('transacciones_pago')
    .select('referencia_pedido,referencia_intento,estado,version,monto_cop,id_externo,en_revision,metodo,ambiente,proveedor,comercio')
    .eq('referencia_intento',invoice).maybeSingle();
  if (error) throw new VerificationError('attempt_read');
  if (!t) throw new VerificationError('attempt_missing');
  if (t.en_revision) throw new VerificationError('attempt_review');
  if (t.metodo!=='HOSTED' || (order && order!==t.referencia_pedido)) throw new VerificationError('attempt_mismatch');
  const decision = evaluateObservation({provider:t.proveedor,environment:t.ambiente,merchantId:t.comercio,
    attemptReference:t.referencia_intento,orderReference:t.referencia_pedido,method:'HOSTED',
    status:t.estado,transactionId:t.id_externo??undefined,amount:cop(Number(t.monto_cop))},evidence);
  // Solo el aviso encolado contrastado con Apify puede registrar esta discrepancia.
  // No bloquear una venta a partir de parámetros del navegador ni de un aviso antiguo.
  const changed = decision.type==='REVIEW' && decision.reason==='TRANSACTION' &&
    signed && t.ambiente==='live' && t.estado==='PENDING' && evidence.outcome.status==='APPROVED';
  if (decision.type==='REVIEW' && !changed) throw new VerificationError('conflict');
  const orderReference = t.referencia_pedido;
  if (decision.type==='IGNORE') return {status:evidence.outcome.status,orderReference};
  const outcome = decision.type==='ACCEPT' ? decision.outcome : evidence.outcome;
  const saved = await db.rpc('registrar_evento_pago',{p_intento:invoice,p_version:t.version,
    p_estado:outcome.status,p_externo:evidence.transactionId,p_revision:changed?'TRANSACTION':null,
    p_motivo:outcome.status==='PENDING'?outcome.reason:null});
  // Si ganó el otro canal, evaluar la misma evidencia una vez más sin consultar de nuevo a DaviPay.
  if (saved.error?.message==='Versión desactualizada') {
    if (reloaded) throw new VerificationError('version');
    return persistObservation(db,evidence,order,signed,true);
  }
  if (saved.error || !saved.data) throw new VerificationError('event_write');
  if (changed) throw new VerificationError('attempt_review');
  // SC1 también devuelve versión al registrar conflictos de unicidad.
  if (outcome.status==='APPROVED') {
    const {data:stored,error:readError}=await db.from('transacciones_pago')
      .select('estado,id_externo,en_revision,version').eq('referencia_intento',invoice).maybeSingle();
    if (readError || !stored) throw new VerificationError('attempt_read');
    if (stored.en_revision || stored.estado!=='APPROVED' || stored.id_externo!==evidence.transactionId ||
        stored.version!==saved.data) throw new VerificationError('attempt_review');
  }
  return {status:outcome.status,orderReference};
}

// La reserva nace en versión 1. Nunca sobrescribir una observación concurrente ni reintentar la escritura.
async function closeFailedSession(db:DB,invoice:string) {
  const saved=await db.rpc('registrar_evento_pago',{
    p_intento:invoice,p_version:1,p_estado:'FAILED',p_externo:null,p_motivo:null,p_revision:null,
  });
  const {data:row,error}=await db.from('transacciones_pago')
    .select('estado,version,id_externo,en_revision').eq('referencia_intento',invoice).maybeSingle();
  return !saved.error && saved.data===2 && !error && row?.version===2 && row.estado==='FAILED' &&
    row.id_externo===null && row.en_revision===false;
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
    const published=publicSales();
    const {reference,refPayco,pilotConfirmed,live} = await req.json();
    // Las pestañas antiguas de simulación no pueden reservar por accidente una sesión real.
    if (start && !config.test && (published ? live!==true : pilotConfirmed!==true)) return json({error:'Confirma la compra real desde el carrito.'},403);
    const verify = validPaymentReference(reference) && readSession(req,reference);
    if (!verify) return json({error:'Sesión vencida.'},403);
    const db = dbClient();
    const {data:row,error} = await db.from('ventas_realizadas').select(`${sessionFields},numero_pedido`).eq('referencia_pedido',reference).maybeSingle();
    // Solo el estado cambia al confirmar. Nunca aceptar un pedido distinto con el mismo importe.
    if (error || !row || !verify({...row,estado_pago:'PENDIENTE'})) return json({error:'Pedido no autorizado.'},403);
    const {numero_pedido: numeroPedido, ...versionPedido} = row;
    const estado = (data: object, code = 200) => json({...data, numeroPedido}, code);
    const pendiente = () => estado({ok:false,status:'PENDING'},202);
    const revision = () => estado({ok:false,status:'REVIEW'},202);
    if (!start && row.estado_pago==='APROBADO' && !config.test) return estado({ok:true,status:'APPROVED',localDelivery:esCiudadEnvioLocal(row.ciudad)});
    if (row.estado_pago!=='PENDIENTE') return estado({error:'El pedido ya no está pendiente.'},409);
    if (!start) {
      // El SDK puede cerrarse sin referencia. Un webhook ya verificado sigue siendo válido.
      if (validPayco(refPayco)) {
        try {
          const status = await reconcile(db,config,refPayco,reference);
          if (status==='APPROVED' && !config.test) return estado({ok:true,status,test:false,localDelivery:esCiudadEnvioLocal(row.ciudad)});
        } catch (error) {
          if (error instanceof VerificationError && ['attempt_review','conflict'].includes(error.reason)) return revision();
          // Una consulta fallida no invalida un resultado persistido por el otro canal.
        }
      }
      // Un retorno antiguo nunca debe ofrecer un reintento sobre una reserva más reciente.
      const {data:last,error:readError} = await db.from('transacciones_pago')
        .select('id,estado,version,id_externo,en_revision,metodo,ambiente,proveedor,comercio,monto_cop,referencia_pedido')
        .eq('referencia_pedido',reference).order('id',{ascending:false}).limit(1).maybeSingle();
      if (readError || !last || last.referencia_pedido!==reference ||
          last.metodo!=='HOSTED' || last.ambiente!==config.environment || last.proveedor!==provider ||
          last.comercio!==config.merchantId || Number(last.monto_cop)!==Number(row.monto_total)) return pendiente();
      if (last.en_revision) return revision();
      if (last.id && !config.test && process.env.DAVIPAY_QUEUE_ENABLED==='true') {
        const queue = await db.from('verificaciones_davipay').select('estado').eq('intento_id',last.id)
          .eq('estado','revision').limit(1).maybeSingle();
        if (queue.error) return pendiente();
        if (queue.data) return revision();
      }
      // Un rechazo al abrir no tiene transacción externa. Nunca liberar un CREATED por antigüedad.
      if (last.estado==='FAILED' && last.version===2 && last.id_externo===null && (config.test || published)) {
        return estado({ok:false,status:'FAILED',test:config.test,retry:true,total:Number(last.monto_cop)});
      }
      if (!validPayco(last.id_externo)) return pendiente();
      if (last.estado==='APPROVED' && config.test) return estado({ok:false,status:'APPROVED',test:true});
      if (last.estado==='DECLINED' || last.estado==='FAILED' || last.estado==='CANCELLED') {
        return estado({ok:false,status:last.estado,test:config.test,retry:config.test || published,total:Number(last.monto_cop)});
      }
      return pendiente();
    }
    if (!allowPaymentRequest('smart-order:'+reference,3,900000)) return json({error:'Demasiados intentos para el pedido.'},429);
    const lines = row.detalle_compra.filter((l:{es_envio?:boolean})=>!l.es_envio);
    const quote = await quoteOrder(db,lines,row.ciudad);
    if (!quote || quote.amount.pesos!==Number(row.monto_total)) return json({error:'Verifica el precio y el stock.'},409);
    if (quote.amount.pesos<MINIMO_DAVIPAY_COP) return json({error:MENSAJE_MINIMO_DAVIPAY},422);
    if (!config.test && !published && (!pilotOpen() || quote.amount.pesos!==pilotAmount)) {
      return json({error:'La autorización de $7.500 COP no está vigente.'},403);
    }
    const invoice = config.test || published ? 'SC-'+randomUUID().replaceAll('-','') : pilotInvoice;
    const reserved = await db.rpc('iniciar_intento_pago_verificado',{p_pedido:reference,p_intento:invoice,
      p_proveedor:provider,p_comercio:config.merchantId,p_ambiente:config.environment,p_metodo:'HOSTED',
      p_monto:quote.amount.pesos,p_version_pedido:versionPedido});
    if (reserved.error || !reserved.data) return json({error:'No se pudo reservar otro intento. Consulta tu pedido antes de pagar.'},409);
    // Incluso si expira el plazo durante la reserva, conservarla para no repetir un cobro incierto.
    if (!config.test && !published && !pilotOpen()) return json({error:'Autorización vencida. No repitas el pago.'},403);
    try {
      return json(await openSession(config,invoice,reference,quote.amount.pesos));
    } catch (error) {
      if (!(error instanceof SessionFailure)) throw error;
      console.warn('[davipay:session]',error.reason,error.http ?? '-');
      if ((config.test || published) && (error.reason==='auth' || error.reason==='validation')) {
        if (await closeFailedSession(db,invoice)) {
          return json({retry:true,error:'No se creó la sesión de DaviPay. Puedes volver a intentarlo en unos minutos.'},503);
        }
        console.warn('[davipay:session] conflicto al cerrar la reserva');
      }
      return json({error:'No pudimos confirmar la apertura de DaviPay. Verifica tu pedido antes de volver a pagar.'},503);
    }
  } catch {
    return start?json({error:'No se pudo abrir DaviPay. Verifica tu pedido antes de reintentar.'},503):pending();
  }
}

export function reconcileQueued(db:DB,config:SmartConfig,notice:NonNullable<ReturnType<typeof signedNotice>>) {
  return reconcile(db,config,notice.paymentRef,undefined,notice,true);
}

export async function smartNotice(req:Request) {
  const config = smartConfig();
  if (!config) {
    reportVerification(new VerificationError('config'));
    return json({ok:false},503);
  }
  if (req.method==='POST' && !req.headers.get('content-type')?.toLowerCase().startsWith('application/x-www-form-urlencoded')) return json({ok:false},415);
  if (Number(req.headers.get('content-length'))>32768) return json({ok:false},413);
  try {
    const raw = req.method==='GET'?new URL(req.url).search.slice(1):await req.text();
    if (raw.length>32768) return json({ok:false},413);
    const notice = signedNotice(config,new URLSearchParams(raw));
    if (!notice) return json({ok:false},401);
    if (process.env.DAVIPAY_QUEUE_ENABLED==='true') {
      // Una confirmación tardía de pruebas conserva su ambiente. La RPC exige coincidencia
      // con la factura, el comercio y el importe ya registrados antes de encolar.
      let environment=config.environment;
      if (publicSales()) {
        const {data:attempt,error}=await dbClient().from('transacciones_pago')
          .select('ambiente').eq('referencia_intento',notice.invoice).maybeSingle();
        if (error || !attempt || !['test','live'].includes(attempt.ambiente)) throw new VerificationError('queue');
        environment=attempt.ambiente;
      } else if (!config.test && process.env.DAVIPAY_PILOT_UNTIL && notice.invoice!==pilotInvoice) {
        environment='test';
      }
      const {data,error} = await dbClient().rpc('encolar_davipay',{
        p_factura:notice.invoice,p_ref:notice.paymentRef,p_tx:notice.tx,p_monto:notice.amount,
        p_comercio:config.merchantId,p_ambiente:environment
      });
      if (error || data!==true) throw new VerificationError('queue');
      return json({ok:true});
    }
    await reconcile(dbClient(),config,notice.paymentRef,undefined,notice);
    return json({ok:true});
  } catch (error) {
    reportVerification(error);
    return json({ok:false},503);
  }
}
