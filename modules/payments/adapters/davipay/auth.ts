// Fase 5. Autenticación Apify en Node. Transporte inyectado para pruebas sin red ni credenciales reales.
import { Buffer } from 'node:buffer';

type Keys = Readonly<{ publicKey: string; privateKey: string }>;
type Transport = (url: string, options: RequestInit) => Promise<Response>;

// El destino es fijo. Nunca reenviar las llaves a una redirección ni incluir respuestas en errores.
export async function authenticate({ publicKey, privateKey }: Keys, send: Transport): Promise<string> {
  if (!publicKey || !privateKey || /[:\s]/.test(publicKey) || /\s/.test(privateKey)) {
    throw new Error('Revisa la configuración de las dos llaves de DaviPay.');
  }
  const basic = Buffer.from(publicKey + ':' + privateKey).toString('base64');
  let response: Response;
  let body: unknown;
  try {
    response = await send('https://apify.epayco.co/login', {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Basic ' + basic, Accept: 'application/json', 'Content-Type': 'application/json' },
    });
    if (response.ok) body = await response.json();
  } catch {
    throw new Error('No se pudo obtener una respuesta válida de DaviPay.');
  }
  if (!response.ok) throw new Error('Autenticación DaviPay rechazada (HTTP ' + response.status + ').');
  if (!body || typeof body !== 'object' || !('token' in body) ||
      typeof body.token !== 'string' || !/^[A-Za-z0-9._~+/-]+=*$/.test(body.token)) {
    throw new Error('DaviPay no devolvió un token válido.');
  }
  return body.token;
}
