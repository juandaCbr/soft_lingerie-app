// SC1. Consultar el detalle en Apify con HTTPS de Node. No redirigir el token ni registrar datos del comprador.
import 'server-only';
import { request } from 'node:https';

// Apify requiere un GET con filtro JSON en el cuerpo, que fetch no admite.
export function requestDetail(token:string, referencePayco:number):Promise<unknown> {
  const body = JSON.stringify({filter:{referencePayco}});
  return new Promise((resolve,reject) => {
    const fail = () => reject(new Error('Detalle de pago no disponible'));
    const req = request('https://apify.epayco.co/transaction/detail', {
      method:'GET', signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+token, Accept:'application/json',
        'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}
    }, res => {
      res.on('error',fail);
      if (res.statusCode !== 200) {
        res.destroy();
        fail();
        return;
      }
      const chunks:Buffer[] = [];
      let size = 0;
      res.on('data',(chunk:Buffer) => {
        size += chunk.length;
        if (size > 1024*1024) {
          res.destroy();
          fail();
          return;
        }
        chunks.push(chunk);
      });
      res.on('end',() => {
        if (!res.complete) return fail();
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { fail(); }
      });
    });
    req.on('error',fail);
    req.end(body);
  });
}
