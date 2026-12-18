// L4. Validar la configuración privada de Smart Checkout sin credenciales heredadas.
// SC1. Autorizar ventas públicas solo con credenciales, cola y dominio de producción sin piloto.
// SC1. Compra real restringida con pausa, sesión de admin, cola y plazo del servidor.
// Smart Checkout SC1. Configuración privada y explícita para el checkout alojado.
// No activar cobros con la configuración de simulación.
import 'server-only';

export function smartConfig() {
  const env = process.env;
  const mode = env.DAVIPAY_PAYMENT_MODE;
  const merchantId = env.DAVIPAY_CUSTOMER_ID?.trim() ?? '';
  const signingKey = env.DAVIPAY_P_KEY?.trim();
  const publicKey = env.DAVIPAY_PUBLIC_KEY?.trim();
  const privateKey = env.DAVIPAY_PRIVATE_KEY?.trim();
  const origin = env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/,'');
  if (env.PAYMENT_PROVIDER !== 'davipay-smart' || (mode !== 'test' && mode !== 'live') ||
      (mode === 'live' && env.NODE_ENV !== 'production') || env.NEXT_PHASE === 'phase-production-build' ||
      !/^\d{1,20}$/.test(merchantId) || !signingKey || signingKey.includes('^') || !publicKey || !privateKey ||
      !origin || !env.SUPABASE_SERVICE_ROLE_KEY || !env.NEXT_PUBLIC_SUPABASE_URL ||
      (env.CHECKOUT_SESSION_SECRET?.trim().length ?? 0)<32) return null;
  try {
    const site = new URL(origin);
    if (site.origin !== origin || site.protocol !== 'https:') return null;
  } catch { return null; }
  return { merchantId, signingKey, publicKey, privateKey, origin, test:mode==='test',
    environment:mode as 'test'|'live' };
}
export type SmartConfig = NonNullable<ReturnType<typeof smartConfig>>;

// La restricción única de referencia_intento impide reutilizar la autorización incluso
// si hay varias pestañas, nuevos pedidos o reinicios. Nunca rotar para reintentar.
export const pilotInvoice = 'SC-f3482ae7c31d4ff2a883cdb95e41d195';
export const pilotAmount = 7500;

export function publicSales() {
  if (process.env.DAVIPAY_PUBLIC_SALES!=='true' || process.env.DAVIPAY_QUEUE_ENABLED!=='true' ||
      process.env.DAVIPAY_ADMIN_PREVIEW==='true' || process.env.DAVIPAY_PILOT_UNTIL) return false;
  const config=smartConfig();
  return config?.environment==='live' && config.origin==='https://soft-lingerie.com';
}

export function liveRestricted() {
  return process.env.PAYMENT_PROVIDER==='davipay-smart' && process.env.DAVIPAY_PAYMENT_MODE==='live' && !publicSales();
}

export function pilotOpen() {
  const left = Number(process.env.DAVIPAY_PILOT_UNTIL) - Date.now();
  return liveRestricted() && process.env.DAVIPAY_ADMIN_PREVIEW==='true' &&
    process.env.DAVIPAY_QUEUE_ENABLED==='true' && smartConfig()?.origin==='https://soft-lingerie.com' &&
    Number.isSafeInteger(left) && left>0 && left<=1800000;
}

export function smartPreviewEnabled(): boolean {
  return process.env.DAVIPAY_ADMIN_PREVIEW === 'true' && (smartConfig()?.test === true || pilotOpen());
}
