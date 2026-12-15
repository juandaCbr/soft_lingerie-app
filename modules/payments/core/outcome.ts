/**
 * Fase 1. Resultados normalizados de un intento y acciones permitidas al checkout.
 * Depende solo del contrato de acciones. El estado del pedido y el stock se gestionan aparte.
 */
import type { PaymentAction } from './action';

export type PaymentOutcome =
  | { readonly status: 'CREATED' }
  | { readonly status: 'PENDING'; readonly reason: 'PROCESSING' | 'VERIFICATION_REQUIRED' }
  | { readonly status: 'ACTION_REQUIRED'; readonly action: PaymentAction }
  | { readonly status: 'APPROVED' | 'DECLINED' | 'FAILED' | 'CANCELLED' | 'EXPIRED' | 'REFUNDED' | 'REVERSED' };

export type PaymentStatus = PaymentOutcome['status'];

// Si se pierde la respuesta, el banco podría haber cobrado. Solo procede consultar el intento.
export const pendingVerification = { status: 'PENDING', reason: 'VERIFICATION_REQUIRED' } as const;

export type CheckoutStep =
  | { readonly type: 'WAIT' | 'VERIFY' | 'SHOW_RESULT' }
  | PaymentAction;

/** Ningún resultado inicia un cobro nuevo. Mostrar un resultado tampoco acredita una venta. */
export function nextCheckoutStep(outcome: PaymentOutcome): CheckoutStep {
  switch (outcome.status) {
    case 'CREATED':
      return { type: 'WAIT' };
    case 'PENDING':
      return { type: outcome.reason === 'VERIFICATION_REQUIRED' ? 'VERIFY' : 'WAIT' };
    case 'ACTION_REQUIRED':
      return outcome.action;
    case 'APPROVED':
    case 'DECLINED':
    case 'FAILED':
    case 'CANCELLED':
    case 'EXPIRED':
    case 'REFUNDED':
    case 'REVERSED':
      return { type: 'SHOW_RESULT' };
  }
}
