// SC1. Verificar el despliegue restringido sin cobrar. Seguir procesando avisos tardíos de test.
// SC1. Proceso independiente de PM2 para consultar pagos pendientes en Supabase. No iniciar sesiones de compra.
import { setTimeout as pause } from 'node:timers/promises';
import { writeFileSync } from 'node:fs';
import { processNext } from '../modules/payments/server/davipay-queue';
import { dbClient } from '../modules/payments/server/smart-checkout';
import { smartConfig, pilotInvoice, pilotOpen } from '../modules/payments/server/smart-config';

async function main() {
  const config = smartConfig();
  if (!config || process.env.DAVIPAY_QUEUE_ENABLED!=='true') throw Error('config');
  const db = dbClient();
  if (process.argv.includes('--check')) {
    const pilot = process.argv.includes('--pilot');
    if ((pilot ? !pilotOpen() : !config.test) || process.env.DAVIPAY_ADMIN_PREVIEW!=='true' ||
        config.origin!=='https://soft-lingerie.com') throw Error('test');
    const site = await db.from('configuracion_sitio').select('mantenimiento').eq('id',1).single();
    if (site.error || site.data?.mantenimiento!==true) throw Error('mantenimiento');
    const queue = await db.from('verificaciones_davipay').select('id').limit(0);
    if (queue.error) throw Error('sql');
    if (!process.env.NTFY_TOPIC && !(process.env.PUSHOVER_USER_KEY && process.env.PUSHOVER_API_TOKEN)) {
      console.warn('[davipay:cola] sin canal de avisos, revisar ntfy o Pushover');
    }
    if (pilot) {
      const prior = await db.from('transacciones_pago').select('id')
        .or('ambiente.eq.live,referencia_intento.eq.'+pilotInvoice).limit(1);
      if (prior.error || prior.data?.length!==0) throw Error('reserva');
    }
    console.info('[davipay:cola] SQL accesible y mantenimiento activo',config.environment);
    return;
  }
  let stopping = false;
  const stop = () => { stopping=true; };
  process.once('SIGTERM',stop);
  process.once('SIGINT',stop);
  let ready = false;
  while (!stopping) {
    try {
      const processed = await processNext(db,config);
      const legacyTest = !config.test && await processNext(db,{...config,test:true,environment:'test'});
      if (!ready) {
        // El despliegue comprueba que este PID realmente pudo consultar la cola.
        writeFileSync('.next/davipay-worker.mode',config.environment+'\n',{mode:0o600});
        writeFileSync('.next/davipay-worker.pid',String(process.pid),{mode:0o600});
        console.info('[davipay:cola] disponible',config.environment);
        ready=true;
      }
      if (!processed && !legacyTest && !stopping) await pause(3000);
    } catch {
      console.error('[davipay:cola] fallo de reserva o cierre');
      if (!stopping) await pause(10000);
    }
  }
}

main().catch((error:unknown)=>{
  const code = error instanceof Error && ['config','test','mantenimiento','sql','reserva'].includes(error.message)
    ? error.message : 'inicio';
  console.error('[davipay:cola] fallo de preparación',code);
  process.exitCode=1;
});
