/**
 * Fase 1. Verifica las decisiones del núcleo sin SDK, red ni persistencia.
 * Las identidades de cuenta y las transacciones de estos escenarios son ficticias.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { PaymentAttempt, PaymentObservation } from '../../modules/payments/core/attempt';
import { cop } from '../../modules/payments/core/money';
import { evaluateObservation } from '../../modules/payments/core/observation';
import { nextCheckoutStep, pendingVerification, type PaymentOutcome } from '../../modules/payments/core/outcome';

const attempt: PaymentAttempt = {
  provider: 'ejemplo', environment: 'test', merchantId: 'tienda',
  orderReference: 'pedido-1', attemptReference: 'intento-1', method: 'PSE', amount: cop(75_000),
};
const pending = { ...attempt, status: 'PENDING' } as const;
const approved = { ...attempt, status: 'APPROVED', transactionId: 'tx-1' } as const;
const response: PaymentObservation = {
  ...attempt, transactionId: 'tx-1', outcome: { status: 'APPROVED' },
};

test('un resultado incierto exige verificación y no genera otro cobro', () => {
  assert.equal(nextCheckoutStep(pendingVerification).type, 'VERIFY');
  assert.equal(nextCheckoutStep({ status: 'PENDING', reason: 'PROCESSING' }).type, 'WAIT');
  assert.equal(nextCheckoutStep({ status: 'CREATED' }).type, 'WAIT');
  for (const transactionId of [undefined, '', '  ']) {
    assert.deepEqual(evaluateObservation(pending, { ...response, transactionId }),
      { type: 'ACCEPT', outcome: pendingVerification });
  }
});

test('autenticación y QR solicitan intervención sin mostrar un pago confirmado', () => {
  for (const action of [
    { type: 'AUTHENTICATE', challengeId: 'desafio' }, { type: 'SHOW_QR', qrId: 'qr-1' },
  ] as const) {
    assert.deepEqual(nextCheckoutStep({ status: 'ACTION_REQUIRED', action }), action);
  }
});

test('los resultados finales se presentan sin iniciar nuevos intentos', () => {
  for (const status of ['APPROVED', 'DECLINED', 'FAILED', 'CANCELLED', 'EXPIRED', 'REFUNDED', 'REVERSED'] as const) {
    assert.equal(nextCheckoutStep({ status }).type, 'SHOW_RESULT');
  }
});

test('un cobro coincidente puede resolverse una vez y no retrocede por eventos tardíos', () => {
  assert.deepEqual(evaluateObservation(pending, response), { type: 'ACCEPT', outcome: response.outcome });
  const late: PaymentOutcome[] = [response.outcome, pendingVerification, { status: 'CREATED' },
    { status: 'ACTION_REQUIRED', action: { type: 'AUTHENTICATE', challengeId: 'anterior' } }];
  for (const outcome of late) {
    assert.deepEqual(evaluateObservation(approved, { ...response, outcome }), { type: 'IGNORE' });
  }
});

test('separa cuentas, ambientes, referencias e importes aun cuando coincida el resto', () => {
  for (const mismatch of [
    { provider: 'otro' }, { merchantId: 'otro' }, { environment: 'live' as const },
    { attemptReference: 'intento-2' }, { amount: cop(7_500_000) }, { amount: cop(74_999) },
  ]) {
    assert.equal(evaluateObservation(pending, { ...response, ...mismatch }).type, 'REVIEW');
  }
});

test('otro ID externo sobre el mismo intento no equivale a un webhook duplicado', () => {
  assert.deepEqual(evaluateObservation(approved, { ...response, transactionId: 'tx-2' }),
    { type: 'REVIEW', reason: 'TRANSACTION' });
});

test('resultados incompatibles requieren revisión sin sobreescribir el estado anterior', () => {
  for (const status of ['DECLINED', 'FAILED', 'EXPIRED', 'CANCELLED', 'REFUNDED', 'REVERSED'] as const) {
    assert.equal(evaluateObservation({ ...approved, status }, response).type, 'REVIEW');
    assert.equal(evaluateObservation(approved, { ...response, outcome: { status } }).type, 'REVIEW');
  }
});
