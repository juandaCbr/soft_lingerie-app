// SC1. Wompi se conserva solo para las regresiones y el desarrollo local.
// SC1. Resolver el adaptador alojado con configuración privada completa. Fallar cerrado en producción.
/**
 * Fase 14.8. Selección privada del checkout desde Next.js. Nunca leer el proveedor del comprador.
 * Solo permite simulación local. La configuración inválida no debe terminar en un cobro Wompi.
 */
import 'server-only';
import { smartConfig } from './smart-config';

export type CheckoutProvider = 'wompi' | 'davipay' | 'smart' | 'blocked';

export function checkoutProvider(req: Request): CheckoutProvider {
// LEGACY-WOMPI | SC1 | INICIO · Evitar la selección implícita de Wompi en producción.
//   const provider = process.env.PAYMENT_PROVIDER ?? 'wompi';
// LEGACY-WOMPI | SC1 | FIN
  const provider = process.env.PAYMENT_PROVIDER ?? (process.env.NODE_ENV==='production'?'blocked':'wompi');
  if (provider === 'davipay-smart') return smartConfig() ? 'smart' : 'blocked';
// LEGACY-WOMPI | SC1 | INICIO · Retirar Wompi de producción sin activar otra pasarela por defecto.
//   if (provider === 'wompi') return 'wompi';
// LEGACY-WOMPI | SC1 | FIN
  if (provider === 'wompi') return process.env.NODE_ENV==='production'?'blocked':'wompi';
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
