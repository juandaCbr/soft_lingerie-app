/**
 * Fase 1. Valida importes COP del núcleo con node:test.
 * Datos locales para comprobar escalas, fracciones y límites de precisión.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cop, fromCentavos, toCentavos } from '../../modules/payments/core/money';

test('el mismo pedido vale 75.000 pesos o 7.500.000 centavos', () => {
  const total = cop(69_000 + 6_000);
  assert.deepEqual(total, { currency: 'COP', pesos: 75_000 });
  assert.equal(toCentavos(total), 7_500_000);
  assert.deepEqual(fromCentavos(7_500_000), total);
});

test('rechaza montos inválidos sin redondear ni convertir cadenas', () => {
  for (const value of [0, -1, 0.01, 100.25, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => cop(value), RangeError);
  }
  // @ts-expect-error El contrato tampoco admite cantidades textuales en TypeScript.
  assert.throws(() => cop('75000'), RangeError);
  for (const value of [-100, 0, 99, 101, 750_000.1, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => fromCentavos(value), RangeError);
  }
});

test('solo convierte a centavos si puede recuperar los pesos exactamente', () => {
  const limit = Math.floor(Number.MAX_SAFE_INTEGER / 100);
  assert.deepEqual(fromCentavos(toCentavos(cop(limit))), cop(limit));
  assert.throws(() => toCentavos(cop(limit + 1)), RangeError);
});
