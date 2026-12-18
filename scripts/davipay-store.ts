// SC1. Cambiar únicamente el mantenimiento en Supabase durante el despliegue de Contabo.
// Exigir el piloto conciliado antes de abrir. El cierre de emergencia conserva pagos en curso.
import { dbClient } from '../modules/payments/server/smart-checkout';
import { pilotInvoice, publicSales } from '../modules/payments/server/smart-config';

async function run(action:string) {
  if (!['check','open','close'].includes(action) || process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/,'')!=='https://soft-lingerie.com') {
    throw Error();
  }
  const db=dbClient();
  const closing=action==='close';
  if (!closing) {
    if (!publicSales()) throw Error();
    const {data:pilot}=await db.from('transacciones_pago').select('id')
      .eq('referencia_intento',pilotInvoice).eq('ambiente','live').eq('estado','APPROVED')
      .eq('en_revision',false).single();
    if (!pilot) throw Error();
    const {data:queue}=await db.from('verificaciones_davipay').select('estado')
      .eq('intento_id',pilot.id).single();
    if (queue?.estado!=='resuelta') throw Error();
    const {data:site}=await db.from('configuracion_sitio').select('mantenimiento').eq('id',1).single();
    if (site?.mantenimiento!==true) throw Error();
    if (action==='check') return;
  }
  let change=db.from('configuracion_sitio').update({
    mantenimiento:closing,actualizado_en:new Date().toISOString()
  }).eq('id',1);
  if (!closing) change=change.eq('mantenimiento',true);
  const {data}=await change.select('mantenimiento').single();
  if (data?.mantenimiento!==closing) throw Error();
  console.info('Mantenimiento',closing);
}

run(process.argv[2]).catch(()=>{
  console.error('No se pudo confirmar el estado de la tienda en Supabase.');
  process.exitCode=1;
});
