/**
 * Fase 14.8. Selección privada del checkout desde Next.js. Nunca leer el proveedor del comprador.
 * Solo permite simulación local. La configuración inválida no debe terminar en un cobro Wompi.
 */
import 'server-only';

export type CheckoutProvider = 'wompi' | 'davipay' | 'blocked';

export function checkoutProvider(req: Request): CheckoutProvider {
  const provider = process.env.PAYMENT_PROVIDER ?? 'wompi';
  if (provider === 'wompi') return 'wompi';
  if (provider !== 'davipay' || process.env.DAVIPAY_PAYMENT_MODE !== 'simulation' ||
      process.env.NEXT_PHASE === 'phase-production-build' ||
      (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')) return 'blocked';

  try {
    const site = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? '');
    const url = new URL(req.url);
    // Next normaliza las IP de bucle local a localhost. El Host original debe seguir coincidiendo.
    const loopback = ['localhost', '127.0.0.1', '[::1]'];
    if (!loopback.includes(site.hostname) || !loopback.includes(url.hostname) ||
        !['http:', 'https:'].includes(site.protocol) || url.protocol !== site.protocol || url.port !== site.port ||
        (req.headers.has('host') && req.headers.get('host') !== site.host) ||
        (req.headers.has('origin') && req.headers.get('origin') !== site.origin)) return 'blocked';
    return 'davipay';
  } catch {
    return 'blocked';
  }
}

// Defensa adicional para llamadas directas a los handlers del checkout anterior.
export function guardWompi(req: Request) {
  if (checkoutProvider(req) === 'wompi') return null;
  return Response.json({ error: 'El checkout de Wompi está deshabilitado en este entorno.' },
    { status: 403, headers: { 'Cache-Control': 'no-store' } });
}
