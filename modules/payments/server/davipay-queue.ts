// L1. Usar notificaciones-venta sin depender de Wompi. Mantener separadas las revisiones y las ventas.
// SC1. Ejecutar una reserva de Supabase con el verificador de Apify. Solo PM2, sin crear cobros.
import 'server-only';
// LEGACY-WOMPI | L1 | INICIO · Consumir el módulo común de avisos.
// import { enviarNotificacionAdmin } from '@/app/lib/procesar-pedido-wompi-aprobado';
// LEGACY-WOMPI | L1 | FIN
import { enviarNotificacionAdmin } from '@/app/lib/notificaciones-venta';
import { VerificationError } from '../adapters/davipay/verification-error';
import { validInvoice, validPayco } from '../adapters/davipay/smart';
import { dbClient, reconcileQueued } from './smart-checkout';
import type { SmartConfig } from './smart-config';

type Job = {
  id:string; lease:string; alert:boolean; invoice:string;
  paymentRef:string; tx:string; amount:number;
};

export async function processNext(db:ReturnType<typeof dbClient>,config:SmartConfig):Promise<boolean> {
  const {data,error} = await db.rpc('reservar_davipay',{
    p_comercio:config.merchantId,p_ambiente:config.environment
  });
  if (error) throw new VerificationError('queue');
  if (!data) return false;
  const job:Job = data;
  if (!job.id || !job.lease || typeof job.alert!=='boolean' || !validInvoice(job.invoice) ||
      !validPayco(job.tx) || !validPayco(job.paymentRef) || !Number.isSafeInteger(job.amount)) {
    throw new VerificationError('queue');
  }
  let result:'resuelta'|'reintentar'|'avisada'|'sin_aviso';
  let reason:string|null = null;
  if (job.alert) {
    // La alerta se reintenta por separado. Nunca repetir un pago para enviar una notificación.
    const sent = await enviarNotificacionAdmin(
      'DaviPay ('+config.environment+'): revisar factura '+job.invoice+' en la cola. No repetir el cobro.',{titulo:'Revisar pago DaviPay'}
    ).catch(()=>false);
    result = sent ? 'avisada' : 'sin_aviso';
  } else {
    try {
      const status = await reconcileQueued(db,config,job);
      if (['APPROVED','DECLINED','FAILED','CANCELLED'].includes(status)) result='resuelta';
      else { result='reintentar'; reason='pending'; }
    } catch (error) {
      result='reintentar';
      reason = error instanceof VerificationError ? error.reason : 'unexpected';
    }
  }
  const finished = await db.rpc('finalizar_davipay',{
    p_id:job.id,p_reserva:job.lease,p_resultado:result,p_motivo:reason
  });
  if (finished.error || !finished.data || finished.data==='caducada') throw new VerificationError('queue');
  console.info('[davipay:cola]',result,finished.data,reason ?? '-');
  return true;
}
