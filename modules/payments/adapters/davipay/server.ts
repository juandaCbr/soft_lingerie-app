// Fase 5. Acceso exclusivo del servidor a las llaves de DaviPay. Sin llamadas al importar el módulo.
import 'server-only';
import { authenticate } from './auth';

// El token solo se utilizará dentro del adaptador. No devolverlo al navegador ni guardarlo en el historial.
export function requestDavipayToken() {
  return authenticate({
    publicKey: process.env.DAVIPAY_PUBLIC_KEY ?? '',
    privateKey: process.env.DAVIPAY_PRIVATE_KEY ?? '',
  }, fetch);
}
