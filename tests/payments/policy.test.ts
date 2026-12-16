// Fase 14.1. Política privada de Apify con node:test y fetch simulado. Sin red ni credenciales reales.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSimulation, readOnlyApify } from '../../modules/payments/adapters/davipay/policy';
import { authenticate } from '../../modules/payments/adapters/davipay/auth';
import { listPseBanks } from '../../modules/payments/adapters/davipay/banks';
import { enableLocalSimulation } from './simulation-mode';

enableLocalSimulation();

test('solo se admite simulation explícito en desarrollo o prueba', () => {
  try {
    delete process.env.DAVIPAY_PAYMENT_MODE;
    assert.throws(assertSimulation);
    for (const mode of ['disabled', '', ' simulation', 'live', 'test', 'true', 'SIMULATION']) {
      process.env.DAVIPAY_PAYMENT_MODE = mode;
      assert.throws(assertSimulation);
    }
    process.env.DAVIPAY_PAYMENT_MODE = 'simulation';
    for (const node of ['production', 'staging', '']) {
      Reflect.set(process.env, 'NODE_ENV', node);
      assert.throws(assertSimulation);
    }
    Reflect.set(process.env, 'NODE_ENV', 'development');
    assert.doesNotThrow(assertSimulation);
    process.env.NEXT_PHASE = 'phase-production-build';
    assert.throws(assertSimulation);
  } finally {
    Reflect.set(process.env, 'NODE_ENV', 'test');
    delete process.env.NEXT_PHASE;
    process.env.DAVIPAY_PAYMENT_MODE = 'simulation';
  }
});

test('bloquea todo pago y destinos no autorizados antes de fetch incluso con testMode', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const post = { method: 'POST', redirect: 'error', cache: 'no-store' } as const;
  const base = 'https://apify.epayco.co';
  for (const path of ['/payment/process', '/payment/process/pse', '/payment/process/daviplata',
    '/payment/confirm/daviplata', '/payment/pse/banks', '/login?extra=1']) {
    await assert.rejects(readOnlyApify(base + path, post));
    await assert.rejects(readOnlyApify(base + path, { ...post, body: '{"testMode":true}' }));
  }
  await assert.rejects(readOnlyApify('https://otro.invalid/login', post));
  await assert.rejects(readOnlyApify(base + '/login', { ...post, redirect: 'follow' }));
  await assert.rejects(readOnlyApify(base + '/login', { ...post, body: '{}' }));
  await assert.rejects(readOnlyApify(base + '/login', { ...post, cache: 'default' }));
  assert.equal(network.mock.callCount(), 0);
});

test('las consultas existentes funcionan con pagos desactivados', async t => {
  delete process.env.DAVIPAY_PAYMENT_MODE;
  const network = t.mock.method(globalThis, 'fetch', async (url: string) =>
    Response.json(url.endsWith('/login') ? { token: 'demo' } :
      { success: true, data: [{ bankCode: '123', bankName: 'Prueba' }] }));
  const token = await authenticate({ publicKey: 'demo', privateKey: 'demo' }, readOnlyApify);
  assert.deepEqual(await listPseBanks(token, readOnlyApify), [{ code: '123', name: 'Prueba' }]);
  assert.equal(network.mock.callCount(), 2);
});
