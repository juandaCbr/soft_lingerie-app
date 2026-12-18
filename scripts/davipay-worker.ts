// SC1. Proceso independiente de PM2 para consultar pagos pendientes en Supabase. No iniciar sesiones de compra.
import { setTimeout as pause } from 'node:timers/promises';
import { writeFileSync } from 'node:fs';
import { processNext } from '../modules/payments/server/davipay-queue';
import { dbClient } from '../modules/payments/server/smart-checkout';
import { smartConfig } from '../modules/payments/server/smart-config';

async function main() {
  const config = smartConfig();
  if (!config || process.env.DAVIPAY_QUEUE_ENABLED!=='true') throw Error('config');
  const db = dbClient();
  if (process.argv.includes('--check')) {
    // La preparación del VPS es de solo lectura y está limitada a la tienda en mantenimiento.
    if (!config.test || process.env.DAVIPAY_ADMIN_PREVIEW!=='true' ||
        config.origin!=='https://soft-lingerie.com') throw Error('test');
    const site = await db.from('configuracion_sitio').select('mantenimiento').eq('id',1).single();
    if (site.error || site.data?.mantenimiento!==true) throw Error('mantenimiento');
    const queue = await db.from('verificaciones_davipay').select('id').limit(0);
    if (queue.error) throw Error('sql');
    if (!process.env.NTFY_TOPIC && !(process.env.PUSHOVER_USER_KEY && process.env.PUSHOVER_API_TOKEN)) {
      console.warn('[davipay:cola] sin canal de avisos, revisar ntfy o Pushover');
    }
    console.info('[davipay:cola] SQL accesible, mantenimiento y test activos');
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
      if (!ready) {
        // El despliegue comprueba que este PID realmente pudo consultar la cola.
        writeFileSync('.next/davipay-worker.pid',String(process.pid),{mode:0o600});
        console.info('[davipay:cola] disponible',config.environment);
        ready=true;
      }
      if (!processed && !stopping) await pause(3000);
    } catch {
      console.error('[davipay:cola] fallo de reserva o cierre');
      if (!stopping) await pause(10000);
    }
  }
}

main().catch((error:unknown)=>{
  const code = error instanceof Error && ['config','test','mantenimiento','sql'].includes(error.message)
    ? error.message : 'inicio';
  console.error('[davipay:cola] fallo de preparación',code);
  process.exitCode=1;
});
