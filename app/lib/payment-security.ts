// L4. Retirar bloques históricos sin cambiar el flujo activo.
// L2. Mantener validación de origen, límites y referencia del pedido sin identificadores del SDK anterior.
// Fase 3. Límites y validaciones HTTP de pagos. La sesión se gestiona en modules/checkout/server/session.
import { isIP } from 'node:net';

import { getSiteUrl } from './site-url';

// Protección por proceso. En varios workers debe complementarse en el proxy/WAF.
const buckets = new Map<string, { count: number; until: number }>();
export function allowPaymentRequest(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  for (const [id, bucket] of buckets) if (bucket.until <= now) buckets.delete(id);
  const bucket = buckets.get(key);
  if (bucket) return ++bucket.count <= limit;
  if (buckets.size >= 10_000) return false;
  buckets.set(key, { count: 1, until: now + windowMs });
  return true;
}

export function paymentClientIp(req: Request): string | undefined {
  // El proxy debe SOBRESCRIBIR X-Real-IP; nunca confiar en el primer X-Forwarded-For.
  const ip = req.headers.get('x-real-ip')?.trim();
  return ip && isIP(ip) ? ip : undefined;
}

export function validPaymentOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  return !origin || origin === new URL(getSiteUrl()).origin;
}

export function validPaymentReference(value: unknown): value is string {
  return typeof value === 'string' && /^SOFT-\d{13}-[a-zA-Z0-9-]{1,64}$/.test(value);
}
