// L2. Mantener validación de origen, límites y referencia del pedido sin identificadores del SDK anterior.
// Fase 3. Límites y validaciones HTTP de pagos. La sesión se gestiona en modules/checkout/server/session.
import { isIP } from 'node:net';
// LEGACY-WOMPI | FASE 03 | INICIO · Criptografía trasladada a session.ts.
// import { createHmac, timingSafeEqual } from 'node:crypto';
// LEGACY-WOMPI | FASE 03 | FIN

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

// LEGACY-WOMPI | L2 | INICIO · Smart Checkout valida sus referencias en el adaptador.
// export function validTransactionId(value: unknown): value is string {
//   return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,150}$/.test(value);
// }
// LEGACY-WOMPI | L2 | FIN

// LEGACY-WOMPI | FASE 03 | INICIO · Firma sustituida por sesión privada con vencimiento. Pruebas en payment-flow.test.cjs.
// export function checkoutProof(reference: string): string {
//   const key = process.env.WOMPI_INTEGRITY_SECRET;
//   if (!key) throw new Error('WOMPI_INTEGRITY_SECRET no configurado');
//   return createHmac('sha256', key).update(`checkout:${reference}`).digest('hex');
// }
//
// export function hasCheckoutProof(req: Request, reference: string): boolean {
//   const name = `soft_checkout_${reference}=`;
//   const proof = req.headers.get('cookie')?.split(';').map(c => c.trim()).find(c => c.startsWith(name))?.slice(name.length);
//   if (!proof || !/^[a-f0-9]{64}$/.test(proof)) return false;
//   return timingSafeEqual(Buffer.from(proof, 'hex'), Buffer.from(checkoutProof(reference), 'hex'));
// }
// LEGACY-WOMPI | FASE 03 | FIN
