// Conciliación DaviPay · Solo operador en servidor, datos de SC1 y detalle independiente de Apify.
// Nunca iniciar pagos. Exigir autorización individual y evidencia comercial antes de aplicar.
import 'server-only';
import { lookupSignedDetail, validInvoice, validPayco } from '../adapters/davipay/smart';
import { applyVerifiedOrder, type dbClient } from './smart-checkout';
import type { SmartConfig } from './smart-config';

type Case = { id:number; version:number; monto:number; aplicar:boolean };
type DB = ReturnType<typeof dbClient>;
const fields = 'referencia_pedido,referencia_intento,estado,version,monto_cop,id_externo,en_revision,metodo,ambiente,proveedor,comercio';
const read = (db:DB,id:number) => db.from('transacciones_pago').select(fields).eq('id',id).single();

export async function conciliar(db:DB,config:SmartConfig,caso:Case) {
  const {id,version,monto,aplicar} = caso;
  if (config.test || config.environment!=='live' || ![id,version,monto].every(n=>Number.isSafeInteger(n) && n>0))
    throw Error('Entorno o caso inválido');
  const {data:t,error} = await read(db,id);
  if (error || !t || t.ambiente!=='live' || t.comercio!==config.merchantId || t.metodo!=='HOSTED' ||
      t.proveedor!=='davipay-smart' || !validInvoice(t.referencia_intento) || !validPayco(t.id_externo) ||
      Number(t.monto_cop)!==monto) throw Error('Intento incompatible');

  // La versión original sirve también para continuar tras una caída entre RPC.
  const resume = t.estado==='APPROVED';
  if (resume ? (t.version!==version+1 || t.en_revision) : (t.estado!=='PENDING' || t.version!==version))
    throw Error('Releer el caso');
  const {data:rows,error:queueError}=await db.from('verificaciones_davipay')
    .select('referencia_pago,transaccion,estado,reserva,proxima').eq('intento_id',id).limit(3);
  if (queueError || !rows || rows.length!==2 || rows[0].referencia_pago!==rows[1].referencia_pago ||
      rows[0].transaccion===rows[1].transaccion || !rows.some(q=>q.transaccion===t.id_externo) ||
      rows.some(q=>!validPayco(q.transaccion) || q.reserva || q.proxima)) throw Error('Avisos incompatibles');
  const ref=rows[0].referencia_pago;
  const other=rows.find(q=>q.transaccion!==t.id_externo)!.transaccion;
  const anterior=resume ? other : t.id_externo;
  const nuevo=resume ? t.id_externo : other;
  if (resume) {
    const {data:entry,error:entryError}=await db.from('conciliaciones_davipay')
      .select('finalizado_en').eq('intento_id',id).eq('anterior',anterior).eq('definitivo',nuevo)
      .eq('version_previa',version).eq('referencia_pago',ref).single();
    if (entryError || !entry) throw Error('Sin conciliación previa');
    if (entry.finalizado_en) return {estado:'ya_finalizada'};
  }
  if (rows.some(q=>q.estado!=='revision')) throw Error('Cola no disponible');
  const detail=await lookupSignedDetail(config,ref,true);
  if (detail.outcome.status!=='APPROVED' || detail.attemptReference!==t.referencia_intento ||
      detail.transactionId!==nuevo || detail.amount.pesos!==monto || detail.amount.currency!=='COP' ||
      detail.environment!=='live' || detail.merchantId!==t.comercio || detail.provider!==t.proveedor)
    throw Error('Detalle no conciliable');
  if (!aplicar) return {estado:'detalle_verificado',continuacion:resume,revision:t.en_revision};

  if (!resume) {
    const saved=await db.rpc('conciliar_davipay',{p_id:id,p_version:version,p_factura:t.referencia_intento,
      p_comercio:t.comercio,p_monto:monto,p_ref:ref,p_anterior:anterior,p_nuevo:nuevo});
    if (saved.error || saved.data!==version+1) throw Error('Verificar la persistencia');
  }
  const {data:actual,error:problem}=await read(db,id);
  if (problem || !actual || actual.version!==version+1 || actual.estado!=='APPROVED' || actual.en_revision ||
      actual.id_externo!==nuevo || actual.referencia_intento!==t.referencia_intento ||
      actual.referencia_pedido!==t.referencia_pedido) throw Error('Estado modificado');
  const result=await applyVerifiedOrder(db,t.referencia_intento,t.referencia_pedido);
  const end=await db.rpc('cerrar_conciliacion_davipay',{p_id:id});
  if (end.error || end.data!==true) throw Error('Revisar cierre');
  return {estado:'finalizada',primera:result.primera,avisoAceptado:result.avisoAceptado};
}
