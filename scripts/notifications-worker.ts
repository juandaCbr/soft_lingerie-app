// Fase 5. Worker único de PM2 con alertas internas de cuota y errores. Sin cola real en pruebas.
import { enviarNotificacionAdmin } from '@/app/lib/notificaciones-venta';
import { mailAlerts } from '@/modules/notifications/alerts';
import { setTimeout as pause } from 'node:timers/promises';
import { mailConfig } from '@/app/lib/mail-config';
import { processBatch } from '@/modules/notifications/processor';
import { renderNotification } from '@/modules/notifications/templates';
import { mailQueue } from '@/modules/notifications/repository';
import { smtpSender } from '@/modules/notifications/smtp';

async function main() {
  const config = mailConfig();
  if (!config || config.test) {
    console.info('[correo] En pausa por configuración');
    return;
  }
  const queue = mailQueue();
  const notify = mailAlerts(config, message => enviarNotificacionAdmin(message, { titulo: 'Correos de pedidos' }));
  const send = smtpSender(config);
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () => controller.abort();
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  while (!signal.aborted) {
    try {
      const report = await processBatch(config, queue, renderNotification, send, signal);
      if (report) await notify(report);
    } catch {
      console.error('[correo] Lote interrumpido');
      await notify({ failures: 1 });
    }
    if (!signal.aborted) await pause(config.interval * 1000, undefined, { signal }).catch(() => {});
  }
}

main().catch(() => {
  console.error('[correo] Error de configuración');
  process.exitCode = 1;
});
