// SC1. Vista administrativa con configuración privada de prueba. Nunca habilitar en live.
// Smart Checkout SC1. Configuración privada y explícita para el checkout alojado.
// No reutilizar las credenciales de Wompi ni activar pagos con la configuración de simulación.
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

export function smartPreviewEnabled(): boolean {
  return process.env.DAVIPAY_ADMIN_PREVIEW === 'true' && smartConfig()?.test === true;
}
