// Fase 5. Previsualización y prueba SMTP con React Email. Usar solo ejemplos internos ficticios.
import { renderNotification } from './templates';
import type { MailConfig } from '@/app/lib/mail-config';
import type { Send } from './processor';

type Template = { plantilla: string; asunto: string };
export function sample(type: Template) {
  return renderNotification({
    id: 0, bloqueo_id: '', destinatario: 'ejemplo@example.invalid', ...type,
    datos: {
      referencia: 'DEMO-001', direccion: 'Calle de ejemplo 12, Valledupar', envio: 6000, total: 76000,
      productos: [{ nombre: 'Conjunto de ejemplo', talla: 'M', color: 'Marfil', cantidad: 2, precio_unitario: 35000 }],
      transportadora: 'Transportadora de ejemplo', guia: 'DEMO-123',
    },
  });
}

export async function testDelivery(config: MailConfig | null, type: Template,
  reserve: () => Promise<boolean>, send: Send) {
  if (!config?.test || !config.target) return 'bloqueada';
  const body = await sample(type);
  if (!await reserve()) return 'limite';
  const result = await send(config.target, '[PRUEBA] ' + type.asunto, body);
  return result.status;
}
