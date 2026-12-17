// SC1. Clasificar fallos HTTPS de Apify para limitar reintentos a consultas recuperables.
// SC1. Consultar el detalle en Apify con HTTPS de Node. No redirigir el token ni registrar datos del comprador.
import 'server-only';
import { request } from 'node:https';
import { VerificationError } from './verification-error';

// Apify requiere un GET con filtro JSON en el cuerpo, que fetch no admite.
export function requestDetail(token:string, referencePayco:number):Promise<unknown> {
  const body = JSON.stringify({filter:{referencePayco}});
  return new Promise((resolve,reject) => {
    const signal = AbortSignal.timeout(4000);
    const fail = () => reject(new VerificationError(signal.aborted ? 'timeout' : 'transport',true));
    const req = request('https://apify.epayco.co/transaction/detail', {
      method:'GET', signal,
      headers:{Authorization:'Bearer '+token, Accept:'application/json',
        'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}
    }, res => {
      res.on('error',fail);
      if (res.statusCode !== 200) {
        const code = res.statusCode ?? 0;
        reject(new VerificationError('http',code===408 || code===429 || code>=500,code));
        res.destroy();
        return;
      }
      const chunks:Buffer[] = [];
      let size = 0;
      res.on('data',(chunk:Buffer) => {
        size += chunk.length;
        if (size > 1024*1024) {
          reject(new VerificationError('size'));
          res.destroy();
          return;
        }
        chunks.push(chunk);
      });
      res.on('end',() => {
        if (!res.complete) return fail();
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(new VerificationError('json',true)); }
      });
    });
    req.on('error',fail);
    req.end(body);
  });
}
