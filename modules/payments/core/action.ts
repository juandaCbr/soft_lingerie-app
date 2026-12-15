/**
 * Fase 1. Acciones que el checkout puede presentar cuando el pago requiere intervención.
 * Solo usa URL de la plataforma web. Los adaptadores conservan los datos privados de sus SDK.
 */
declare const trustedRedirect: unique symbol;
export type RedirectUrl = string & { readonly [trustedRedirect]: true };

export type PaymentAction =
  | { readonly type: 'REDIRECT'; readonly url: RedirectUrl }
  | { readonly type: 'AUTHENTICATE'; readonly challengeId: string }
  | { readonly type: 'SHOW_QR'; readonly qrId: string };

/**
 * El adaptador proporciona orígenes exactos de confianza desde su configuración.
 * Comparar el origen completo evita aceptar subdominios o puertos ajenos al proveedor.
 */
export function redirectAction(destination: string, allowedOrigins: readonly string[]): PaymentAction {
  let url: URL;
  try {
    url = new URL(destination);
  } catch {
    // El error nativo puede incluir una URL con datos de sesión.
    throw new Error('Destino de pago inválido');
  }
  if (url.protocol !== 'https:' || url.username || url.password || !allowedOrigins.includes(url.origin)) {
    throw new Error('Destino de pago no autorizado');
  }
  return { type: 'REDIRECT', url: url.href as RedirectUrl };
}
