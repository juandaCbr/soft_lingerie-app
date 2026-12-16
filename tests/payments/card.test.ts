// Fase 14.1. Activar solo simulaciones locales en el proceso de pruebas, sin leer .env.
import { enableLocalSimulation } from './simulation-mode';
enableLocalSimulation();
// Fase 8. Pruebas con node:test y el adaptador local. Solo marcadores ficticios, sin SDK ni red.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cardTestCreator } from '../../modules/payments/adapters/davipay/card';
import { cop } from '../../modules/payments/core/money';
import { pendingVerification } from '../../modules/payments/core/outcome';

const attempt = { provider: 'davipay', environment: 'test', merchantId: 'demo', method: 'CARD',
  orderReference: 'pedido', attemptReference: 'intento', amount: cop(75000) } as const;
const data = { franquicia: 'VISA', '3DS': 'sim_privado', ref_payco: '123', cc_network_response: 'sim_red' };
const tx = { ...data, invoice: 'intento', currency: 'COP', value: 75000, testMode: true };

function fixture(change = {}, failure = '') {
  const requests: unknown[] = [];
  const challenges: unknown[] = [];
  const card = cardTestCreator({
    merchantId: 'demo',
    async process(request) {
      requests.push(request);
      if (failure === 'process') throw new Error(request.token);
      return { success: true, data: { transaction: { data: { ...tx, ...change } } } };
    },
    async validate3ds(payload) {
      challenges.push(payload);
      if (failure === 'sdk') throw new Error(payload['3DS']);
      return { success: true, status: 'APPROVED', ref_payco: '999' };
    },
  });
  const input = { token: card.tokenize('success') };
  const start = () => card.createPayment(attempt, input);
  async function challenge() {
    const result = await start();
    assert.doesNotMatch(JSON.stringify(result), /sim_/);
    assert.equal(result.outcome.status, 'ACTION_REQUIRED');
    assert.equal(result.outcome.action.type, 'AUTHENTICATE');
    return result.outcome.action.challengeId;
  }
  return { card, input, requests, challenges, start, challenge };
}

test('una tokenización fallida invalida el token anterior y permite corregir antes de enviar', async () => {
  const { card, requests, start } = fixture();
  assert.throws(() => card.tokenize('error'));
  await assert.rejects(start());
  await assert.rejects(card.createPayment(attempt, fixture().input));
  assert.equal(requests.length, 0);
  await card.createPayment(attempt, { token: card.tokenize('success') });
  assert.equal(requests.length, 1);
});

test('solo envía el token propio y los datos validados del intento en pesos', async () => {
  const { card, input, requests, challenges, challenge } = fixture();
  assert.deepEqual(await card.getPaymentMethods(), ['CARD']);
  const id = await challenge();
  assert.deepEqual(requests, [{ ...input, value: 75000, currency: 'COP', invoice: 'intento', testMode: true }]);
  await assert.rejects(card.authenticate('otro'));
  const result = await card.authenticate(id);
  assert.deepEqual(challenges, [data]);
  assert.equal(result.transactionId, '123');
  assert.deepEqual(result.outcome, pendingVerification);
  assert.doesNotMatch(JSON.stringify(result), /sim_/);
});

test('bloquea envíos simultáneos en creación y autenticación', async () => {
  const { card, start, challenge, requests, challenges } = fixture();
  const first = challenge();
  await assert.rejects(start());
  const id = await first;
  const confirmation = card.authenticate(id);
  await assert.rejects(card.authenticate(id));
  await confirmation;
  assert.throws(() => card.tokenize('success'));
  assert.equal(requests.length, 1);
  assert.equal(challenges.length, 1);
});

test('una respuesta perdida no expone el token ni permite reenviar', async () => {
  const { start, requests } = fixture({}, 'process');
  const result = await start();
  assert.deepEqual(result.outcome, pendingVerification);
  assert.equal(result.transactionId, undefined);
  assert.doesNotMatch(JSON.stringify(result), /sim_/);
  await assert.rejects(start());
  assert.equal(requests.length, 1);
});

test('si falla el desafío se verifica la misma referencia sin repetir el SDK', async () => {
  const { card, challenge } = fixture({}, 'sdk');
  const id = await challenge();
  const result = await card.authenticate(id);
  assert.deepEqual(result.outcome, pendingVerification);
  assert.equal(result.transactionId, '123');
  await assert.rejects(card.authenticate(id));
});

test('sin 3DS o con desafío incompleto no se presume aprobación', async () => {
  for (const change of [{ '3DS': undefined, status: 'APPROVED' }, { '3DS': {} },
    { cc_network_response: null }, { franquicia: '' }]) {
    const result = await fixture(change).start();
    assert.equal(result.transactionId, '123');
    assert.deepEqual(result.outcome, pendingVerification);
  }
});

test('descarta la referencia si la evidencia no corresponde al intento', async () => {
  for (const change of [{ invoice: 'otro' }, { value: 7500000 }, { currency: 'USD' },
    { testMode: false }, { ref_payco: 'sim_privado' }]) {
    const result = await fixture(change).start();
    assert.equal(result.transactionId, undefined);
    assert.deepEqual(result.outcome, pendingVerification);
  }
});

test('cerrar la instancia invalida el desafío y descarta respuestas tardías', async () => {
  const { card, challenge, challenges } = fixture();
  const id = await challenge();
  card.dispose();
  await assert.rejects(card.authenticate(id));
  assert.equal(challenges.length, 0);
  const other = fixture();
  const late = other.start();
  other.card.dispose();
  assert.deepEqual((await late).outcome, pendingVerification);
});

test('bloquea cuenta, método, proveedor y ambiente ajenos', async () => {
  const { card, input, requests } = fixture();
  for (const change of [{ merchantId: 'otro' }, { environment: 'live' }, { provider: 'otro' },
    { method: 'PSE' }, { attemptReference: '' }] as const) {
    await assert.rejects(card.createPayment({ ...attempt, ...change }, input));
  }
  assert.equal(requests.length, 0);
});

test('deshabilitar el modo después de tokenizar impide iniciar la tarjeta', async () => {
  const { card, requests, start } = fixture();
  try {
    delete process.env.DAVIPAY_PAYMENT_MODE;
    assert.throws(() => card.tokenize('success'), /deshabilitada/);
    await assert.rejects(start(), /deshabilitada/);
    assert.equal(requests.length, 0);
  } finally {
    process.env.DAVIPAY_PAYMENT_MODE = 'simulation';
  }
});

test('en producción no tokeniza, crea ni abre desafíos', async () => {
  const { card, challenge, start } = fixture();
  const id = await challenge();
  const previous = process.env.NODE_ENV;
  try {
    Reflect.set(process.env, 'NODE_ENV', 'production');
    assert.throws(() => card.tokenize('success'), /producción/);
    await assert.rejects(card.getPaymentMethods(), /producción/);
    await assert.rejects(start(), /producción/);
    await assert.rejects(card.authenticate(id), /producción/);
  } finally {
    if (previous === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV');
    else Reflect.set(process.env, 'NODE_ENV', previous);
  }
});
