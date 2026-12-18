// L4. Retirar bloques históricos sin cambiar el flujo activo.
// Fase 14.1. Acceso privado con transporte restringido a autenticación y catálogo. Sin pagos por red.
// Fase 6. Consulta bancos PSE desde el servidor. Solo devuelve códigos y nombres al consumidor.
// Fase 5. Acceso exclusivo del servidor a las llaves de DaviPay. Sin llamadas al importar el módulo.
import 'server-only';
import { readOnlyApify } from './policy';
import { authenticate } from './auth';
import { listPseBanks } from './banks';

export async function getPseBanks() {
  return listPseBanks(await requestDavipayToken(), readOnlyApify);
}

// El token solo se utilizará dentro del adaptador. No devolverlo al navegador ni guardarlo en el historial.
export function requestDavipayToken() {
  return authenticate({
    publicKey: process.env.DAVIPAY_PUBLIC_KEY ?? '',
    privateKey: process.env.DAVIPAY_PRIVATE_KEY ?? '',
  }, readOnlyApify);
}
