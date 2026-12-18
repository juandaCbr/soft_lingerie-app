// SC1. Conciliar la factura única con Apify y Supabase bajo mantenimiento.
// Solo VPS. No crear sesiones ni modificar la venta. PM2 procesa el aviso existente.
import { setTimeout as wait } from 'node:timers/promises';
import { dbClient } from '../modules/payments/server/smart-checkout';
import { smartConfig, pilotAmount, pilotInvoice } from '../modules/payments/server/smart-config';
import { lookupSignedDetail } from '../modules/payments/adapters/davipay/smart';

let step = 'configuración';
async function main() {
  const [action,ref] = process.argv.slice(2);
  const config = smartConfig();
  if (!config || config.test || config.origin!=='https://soft-lingerie.com' ||
      process.env.DAVIPAY_QUEUE_ENABLED!=='true' || process.env.DAVIPAY_ADMIN_PREVIEW!=='true' ||
      !['--check','--resolve'].includes(action) || !/^[1-9]\d{8}$/.test(ref)) throw Error();
  const db = dbClient();
  async function snapshot() {
    step='mantenimiento';
    const site=await db.from('configuracion_sitio').select('mantenimiento').eq('id',1).single();
    if (site.data?.mantenimiento!==true) throw Error();
    step='pago';
    const {data:t}=await db.from('transacciones_pago').select('id,referencia_pedido,id_externo')
      .eq('referencia_intento',pilotInvoice).eq('ambiente','live').eq('comercio',config!.merchantId)
      .eq('proveedor','davipay-smart').eq('metodo','HOSTED').eq('estado','APPROVED')
      .eq('monto_cop',pilotAmount).eq('en_revision',false).eq('version',2).single();
    if (!t?.id_externo) throw Error();
    step='venta e inventario';
    const sale=await db.from('ventas_realizadas').select('id').eq('referencia_pedido',t.referencia_pedido)
      .eq('estado_pago','APROBADO').eq('stock_descontado',true).eq('monto_total',pilotAmount).single();
    if (!sale.data) throw Error();
    step='aviso original';
    const {data:q}=await db.from('verificaciones_davipay').select('estado,consultas,motivo,transaccion')
      .eq('intento_id',t.id).eq('referencia_pago',ref).eq('transaccion',t.id_externo).single();
    if (!q) throw Error();
    console.info({cola:q.estado,consultas:q.consultas,motivo:q.motivo,pago:'APPROVED',version:2,stock_descontado:true});
    return q;
  }
  const q=await snapshot();
  if (q.estado==='resuelta') return;
  if (q.estado!=='revision' || q.consultas!==4 || q.motivo!=='summary') throw Error();
  step='detalle autenticado';
  const result=await lookupSignedDetail(config,ref,true);
  if (result.attemptReference!==pilotInvoice || result.transactionId!==q.transaccion ||
      result.amount.pesos!==pilotAmount || result.outcome.status!=='APPROVED') throw Error();
  console.info('Detalle live confirmado');
  if (action==='--check') return;
  step='reencolar';
  const queued=await db.rpc('encolar_davipay',{p_factura:pilotInvoice,p_ref:ref,p_tx:q.transaccion,
    p_monto:pilotAmount,p_comercio:config.merchantId,p_ambiente:'live'});
  if (queued.data!==true) throw Error();
  for (let i=0;i<12;i++) {
    await wait(3000);
    const current=await snapshot();
    if (current.estado==='resuelta') return;
    if (current.estado==='revision') break;
  }
  step='cola aún sin resolver';
  throw Error();
}
main().catch(()=>{console.error('Verificación detenida en',step);process.exitCode=1;});
