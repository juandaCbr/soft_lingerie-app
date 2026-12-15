/**
 * Fase 1. Contrasta una observación normalizada con el intento conocido por la tienda.
 * Función pura para respuestas del servidor. No autentica webhooks ni escribe en la base.
 */
import type { CurrentAttempt, PaymentObservation } from './attempt';
import { pendingVerification, type PaymentOutcome } from './outcome';

export type ObservationDecision =
  | { readonly type: 'ACCEPT'; readonly outcome: PaymentOutcome }
  | { readonly type: 'IGNORE' }
  | { readonly type: 'REVIEW'; readonly reason: 'ACCOUNT' | 'REFERENCE' | 'AMOUNT' | 'TRANSACTION' | 'CONFLICT' };

/**
 * Una discrepancia exige conciliación. No sustituir el estado actual por un error
 * ni tratar un segundo cobro distinto como una entrega duplicada del mismo evento.
 */
export function evaluateObservation(current: CurrentAttempt, incoming: PaymentObservation): ObservationDecision {
  if (!current.provider.trim() || !current.merchantId.trim() ||
      current.provider !== incoming.provider || current.merchantId !== incoming.merchantId ||
      current.environment !== incoming.environment) {
    return { type: 'REVIEW', reason: 'ACCOUNT' };
  }
  if (!current.attemptReference.trim() || current.attemptReference !== incoming.attemptReference) {
    return { type: 'REVIEW', reason: 'REFERENCE' };
  }
  if (current.amount.currency !== incoming.amount.currency || current.amount.pesos !== incoming.amount.pesos) {
    return { type: 'REVIEW', reason: 'AMOUNT' };
  }
  if (current.transactionId && current.transactionId !== incoming.transactionId) {
    return { type: 'REVIEW', reason: 'TRANSACTION' };
  }

  const next = incoming.outcome.status;
  if (current.status === 'APPROVED' || current.status === 'REFUNDED' || current.status === 'REVERSED') {
    if (next === current.status || next === 'CREATED' || next === 'PENDING' || next === 'ACTION_REQUIRED') {
      return { type: 'IGNORE' };
    }
    // Una reversión o devolución requiere un flujo propio, sin cambiar inventario aquí.
    return { type: 'REVIEW', reason: 'CONFLICT' };
  }
  if (current.status !== 'CREATED' && current.status !== 'PENDING' && current.status !== 'ACTION_REQUIRED') {
    return next === current.status ? { type: 'IGNORE' } : { type: 'REVIEW', reason: 'CONFLICT' };
  }
  if (next === 'CREATED') return { type: 'IGNORE' };
  if (next === 'REFUNDED' || next === 'REVERSED') return { type: 'REVIEW', reason: 'CONFLICT' };
  if (next === 'APPROVED' && !incoming.transactionId?.trim()) {
    return { type: 'ACCEPT', outcome: pendingVerification };
  }
  return { type: 'ACCEPT', outcome: incoming.outcome };
}
