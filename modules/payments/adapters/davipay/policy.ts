/**
 * Fase 14.1. Política del servidor para simulaciones y consultas de Apify.
 * Usa el entorno privado de Node y fetch. Las llaves compartidas no acreditan el modo Explorar.
 */
export function assertSimulation() {
  const { NODE_ENV, NEXT_PHASE, DAVIPAY_PAYMENT_MODE } = process.env;
  // Revalidar en cada operación, incluso en instancias creadas antes de cambiar la configuración.
  if (typeof window !== 'undefined' || NODE_ENV === 'production' || NEXT_PHASE === 'phase-production-build') {
    throw new Error('Simulación DaviPay bloqueada en producción o navegador.');
  }
  if ((NODE_ENV !== 'development' && NODE_ENV !== 'test') || DAVIPAY_PAYMENT_MODE !== 'simulation') {
    throw new Error('Simulación DaviPay deshabilitada.');
  }
}

// Única salida HTTP del adaptador de servidor. Ni siquiera en simulación se admiten operaciones de pago.
export const readOnlyApify: typeof fetch = async (url, options) => {
  const login = url === 'https://apify.epayco.co/login' && options?.method === 'POST';
  const banks = url === 'https://apify.epayco.co/payment/pse/banks' && options?.method === 'GET';
  if (typeof window !== 'undefined' || (!login && !banks) || options?.body != null ||
      options?.redirect !== 'error' || options.cache !== 'no-store') {
    throw new Error('Operación de Apify no permitida.');
  }
  return fetch(url, options);
};
