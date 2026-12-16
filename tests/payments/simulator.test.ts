// Fase 4. Verifica decisiones, aislamiento, recuperación y bloqueo del simulador sin red ni base de datos.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cop } from '../../modules/payments/core/money';
import { scenarios, simulator, type Scenario } from './simulator/provider';
import { runScenario } from './simulator/run';

const expected: Record<Scenario, string[]> = {
  aprobado: ['APPROVED/SHOW_RESULT'],
  rechazado: ['DECLINED/SHOW_RESULT'],
  error: ['FAILED/SHOW_RESULT'],
  espera: ['PENDING/WAIT','APPROVED/SHOW_RESULT'],
  abandono: ['PENDING/WAIT','EXPIRED/SHOW_RESULT'],
  cancelado: ['CANCELLED/SHOW_RESULT'],
  'sin-respuesta': ['PENDING/VERIFY','APPROVED/SHOW_RESULT'],
  duplicado: ['APPROVED/SHOW_RESULT','APPROVED/IGNORAR'],
  'doble-cobro': ['APPROVED/SHOW_RESULT','APPROVED/REVISAR'],
  'aviso-tardio': ['APPROVED/SHOW_RESULT','APPROVED/IGNORAR'],
};

for (const name of scenarios) test('simulador · ' + name, async () => {
  const result = await runScenario(name);
  assert.deepEqual(result.map(step => step.estadoConservado + '/' + step.accion), expected[name]);
  if (name === 'sin-respuesta') assert.equal(result[0].transaccion, 'sin ID');
  if (name === 'aviso-tardio') assert.equal(result[1].estadoRecibido, 'PENDING');
});

test('consultas, avisos y creación repetida conservan el mismo intento', async () => {
  const bank = simulator('espera');
  const { provider } = bank;
  const attempt = { ...provider.account, attemptReference:'demo-1', orderReference:'demo-pedido', amount:cop(5000), method:'CARD' } as const;
  await assert.rejects(provider.getPaymentStatus(attempt), /inexistente/);
  await assert.rejects(provider.createPayment({ ...attempt, environment:'live' }), /ficticios/);
  await assert.rejects(provider.createPayment({ ...attempt, orderReference:'SOFT-1' }), /inválido/);
  const first = await provider.createPayment(attempt);
  assert.deepEqual(await provider.createPayment(attempt), first);
  assert.deepEqual(await provider.getPaymentStatus(attempt), first);
  await assert.rejects(provider.createPayment({ ...attempt, amount:cop(1) }), /incompatible/);
  await assert.rejects(provider.getPaymentStatus({ ...attempt, transactionId:'otra' }), /incompatible/);
  const { body, headers } = bank.notification();
  assert.equal(await provider.verifyWebhook(body, new Headers()), null);
  assert.equal(await provider.verifyWebhook(new Uint8Array(), headers), null);
  const other = simulator('espera');
  await other.provider.createPayment(attempt);
  assert.equal(await other.provider.verifyWebhook(body, headers), null);
  assert.equal(bank.advance(), true);
  assert.equal((await provider.getPaymentStatus(attempt)).outcome.status, 'APPROVED');
  assert.equal((await other.provider.getPaymentStatus(attempt)).outcome.status, 'PENDING');
  assert.equal(bank.advance(), false);
});

test('producción bloquea instancias nuevas y existentes', async () => {
  const bank = simulator('aprobado');
  const env: NodeJS.ProcessEnv = process.env;
  const original = env['NODE_ENV'];
  const key: string = 'NODE_ENV';
  try {
    env[key] = 'production';
    assert.throws(() => simulator('aprobado'), /producción/);
    await assert.rejects(bank.provider.getPaymentMethods(), /producción/);
    await assert.rejects(runScenario('aprobado'), /producción/);
  } finally {
    if (original === undefined) delete env[key];
    else env[key] = original;
  }
});
