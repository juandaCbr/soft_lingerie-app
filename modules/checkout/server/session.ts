// Fase 3. Sesión privada del checkout. Firma la versión leída de la venta sin depender de la pasarela.
import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

export const sessionSeconds = 3600;
export const sessionFields = 'id,estado_pago,monto_total,email_cliente,nombre_cliente,telefono_cliente,documento_cliente,direccion_envio,ciudad,detalle_compra';

export function sessionKey() {
  const key = process.env.CHECKOUT_SESSION_SECRET?.trim();
  if (!key || key.length < 32) throw new Error('Falta configurar la clave privada del checkout');
  return key;
}

// Ambas lecturas usan la misma proyección de PostgreSQL, incluido el orden del JSON almacenado.
function sign(reference: string, order: Record<string, unknown>, expires: number) {
  const values = sessionFields.split(',').map(field => order[field]);
  return createHmac('sha256', sessionKey()).update(JSON.stringify(['checkout-v1', reference, expires, values])).digest('hex');
}

export function issueSession(reference: string, order: Record<string, unknown>) {
  const expires = Math.floor(Date.now() / 1000) + sessionSeconds;
  return expires + '.' + sign(reference, order, expires);
}

export function readSession(req: Request, reference: string) {
  const prefix = 'soft_checkout_' + reference + '=';
  const token = req.headers.get('cookie')?.split(';').map(c => c.trim()).find(c => c.startsWith(prefix))?.slice(prefix.length);
  if (!token || !/^\d{10}\.[a-f0-9]{64}$/.test(token)) return null;
  const [timestamp, mac] = token.split('.');
  const expires = Number(timestamp);
  // También se comprueba en el servidor. Max-Age por sí solo no impide reutilizar una cookie.
  if (expires <= Math.floor(Date.now() / 1000)) return null;
  return (order: Record<string, unknown>) => expires > Math.floor(Date.now() / 1000) &&
    timingSafeEqual(Buffer.from(mac, 'hex'), Buffer.from(sign(reference, order, expires), 'hex'));
}
