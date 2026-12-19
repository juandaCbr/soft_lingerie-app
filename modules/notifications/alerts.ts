// Fase 5. Alertas de un worker PM2 por ntfy/Pushover. No enviar detalles del pedido ni del proveedor.
import type { MailConfig } from '@/app/lib/mail-config';

export function mailAlerts(config: Pick<MailConfig,'limit'|'warning'>, send: (message: string) => Promise<boolean>) {
  const last = new Map<string, number>();
  async function alert(key: string, message: string, delay: number) {
    const now = Date.now();
    if (now < (last.get(key) ?? 0)) return;
    const delivered = await send(message).catch(() => false);
    last.set(key, now + (delivered ? delay : 900_000));
  }
  return async ({ used, failures }: { used?: number; failures: number }) => {
    if (used !== undefined && used >= config.warning) {
      const paused = used >= config.limit;
      await alert(paused ? 'limit' : 'warning',
        (paused ? 'Envíos pausados. ' : 'Consumo alto. ') + used + ' de ' + config.limit + ' en 24 horas.', 86_400_000);
    }
    if (failures) await alert('failure','Hubo un problema al procesar correos. Revisa el panel.',3_600_000);
  };
}
