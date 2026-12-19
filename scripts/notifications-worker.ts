// Fase 2. Proceso único de PM2 con Node, tsx y variables privadas. Sin cola real en pruebas.
import { setTimeout as pause } from 'node:timers/promises';
import { mailConfig } from '@/app/lib/mail-config';
import { processBatch, type Render } from '@/modules/notifications/processor';
import { mailQueue } from '@/modules/notifications/repository';
import { smtpSender } from '@/modules/notifications/smtp';

async function main(render?: Render) {
  const config = mailConfig();
  if (!config || config.test || !render) {
    console.info('[correo] En pausa por configuración o plantillas pendientes');
    return;
  }
  const queue = mailQueue();
  const send = smtpSender(config);
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () => controller.abort();
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  while (!signal.aborted) {
    try {
      await processBatch(config, queue, render, send, signal);
    } catch {
      console.error('[correo] Lote interrumpido');
    }
    if (!signal.aborted) await pause(config.interval * 1000, undefined, { signal }).catch(() => {});
  }
}

// Conectar el renderizador en la fase 3 antes de habilitar reservas.
main().catch(() => {
  console.error('[correo] Error de configuración');
  process.exitCode = 1;
});
