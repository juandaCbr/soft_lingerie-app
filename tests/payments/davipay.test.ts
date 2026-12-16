// Fase 5. Diagnóstico local de autenticación con respuestas simuladas. Sin lectura de .env ni red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticate } from '../../modules/payments/adapters/davipay/auth';

const keys = { publicKey: 'demo-publica', privateKey: 'demo-privada' };

test('DaviPay simulado · login Basic por HTTPS sin redirecciones, caché ni cuerpo', async () => {
  let calls = 0;
  const token = await authenticate(keys, async (url, options) => {
    calls++;
    assert.equal(url, 'https://apify.epayco.co/login');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.ok(options.signal);
    assert.equal(options.body, undefined);
    const auth = new Headers(options.headers).get('authorization');
    assert.equal(auth, 'Basic ' + Buffer.from('demo-publica:demo-privada').toString('base64'));
    return Response.json({ token: 'token.de.prueba' });
  });
  assert.equal(token, 'token.de.prueba');
  assert.equal(calls, 1);
});

test('configuración incompleta o ambigua falla antes del login', async () => {
  let calls = 0;
  for (const change of [{ publicKey: '' },{ privateKey: '' },{ publicKey: 'a:b' },{ privateKey: ' a' }]) {
    await assert.rejects(authenticate({ ...keys, ...change }, async () => {
      calls++;
      return Response.json({});
    }), /configuración/);
  }
  assert.equal(calls, 0);
});

for (const status of [302,401,403,429,500]) {
  test('HTTP ' + status + ' no expone el cuerpo ni repite el login', async () => {
    let calls = 0;
    await assert.rejects(authenticate(keys, async () => {
      calls++;
      return new Response(keys.privateKey, { status });
    }), { message: 'Autenticación DaviPay rechazada (HTTP ' + status + ').' });
    assert.equal(calls, 1);
  });
}

test('rechaza respuestas sin token utilizable', async () => {
  for (const token of [null, 1, '', 'a b', 'a\nb', undefined]) {
    await assert.rejects(authenticate(keys, async () => Response.json({ token })), /token válido/);
  }
});

test('oculta errores del transporte y de lectura de JSON', async () => {
  const safe = { message: 'No se pudo obtener una respuesta válida de DaviPay.' };
  await assert.rejects(authenticate(keys, async () => { throw new Error(keys.privateKey); }), safe);
  await assert.rejects(authenticate(keys, async () => new Response(keys.privateKey)), safe);
});
