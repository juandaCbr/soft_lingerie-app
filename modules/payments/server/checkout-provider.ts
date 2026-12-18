// L4. Retirar bloques históricos sin cambiar el flujo activo.
// L2. Seleccionar Smart Checkout o simulación aislada sin proveedor predeterminado.
import 'server-only';
import { smartConfig } from './smart-config';

export type CheckoutProvider = 'davipay' | 'smart' | 'blocked';

export function checkoutProvider(req: Request): CheckoutProvider {
  const provider = process.env.PAYMENT_PROVIDER;
  if (provider === 'davipay-smart') return smartConfig() ? 'smart' : 'blocked';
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
