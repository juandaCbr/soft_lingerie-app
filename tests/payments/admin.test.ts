// Fase 12. Prueba las prioridades del panel con node:test y datos sintéticos, sin escritura de ventas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentSummary } from '../../modules/payments/admin/summary';

const approved = { status: 'APPROVED', review: false } as const;
const declined = { status: 'DECLINED', review: false } as const;

test('el historial desconocido o con rechazos no habilita aprobación manual', () => {
  assert.equal(paymentSummary(false, false, null), 'UNKNOWN');
  assert.equal(paymentSummary(false, false, [declined]), 'CLOSED');
  assert.equal(paymentSummary(false, false, []), 'MANUAL');
});

test('un conflicto histórico o dos aprobaciones exigen revisión del pedido completo', () => {
  assert.equal(paymentSummary(true, true, [{ ...declined, review: true }, approved]), 'REVIEW');
  assert.equal(paymentSummary(false, false, [approved, approved]), 'REVIEW');
});

test('distingue pago abierto, aprobación del intento, venta y descuento de inventario', () => {
  assert.equal(paymentSummary(false, false, [{ status: 'PENDING', review: false }]), 'OPEN');
  assert.equal(paymentSummary(false, false, [approved]), 'UNAPPLIED');
  assert.equal(paymentSummary(true, false, [approved]), 'STOCK');
  assert.equal(paymentSummary(true, true, [approved]), 'PAID');
});
