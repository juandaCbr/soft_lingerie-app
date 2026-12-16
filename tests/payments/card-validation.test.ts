// Fase 14.4. Prueba cardIssue con node:test, fechas locales fijas y números sintéticos. Sin SDK.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardIssue } from '../../modules/payments/adapters/davipay/card-validation';

test('Vigencia hasta el último día del mes y cambio de año', () => {
  const validate = (date: Date) => cardIssue('4242424242424242','12','2026','123',date);
  assert.equal(validate(new Date(2026,11,31,23,59)), undefined);
  assert.equal(validate(new Date(2027,0,1))?.field, 'exp_month');
});

test('Luhn con longitud impar y código de cuatro dígitos', () => {
  assert.equal(cardIssue('378282246310005','01','2099','1234'), undefined);
  assert.equal(cardIssue('378282246310004','01','2099','1234')?.field, 'number');
  for (const code of ['12','12345','abcd']) {
    assert.equal(cardIssue('378282246310005','01','2099',code)?.field, 'cvc');
  }
});
