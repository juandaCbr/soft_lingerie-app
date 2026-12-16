// Fase 4. Pasarela ficticia en memoria para Node. Nunca importar en la tienda ni enviar datos reales.
import { randomUUID } from 'node:crypto';
import type { PaymentProvider } from '../../../modules/payments/contracts/provider';
import type { PaymentAttempt, PaymentLookup, PaymentObservation } from '../../../modules/payments/core/attempt';
import { cop } from '../../../modules/payments/core/money';
import { pendingVerification, type PaymentOutcome } from '../../../modules/payments/core/outcome';

export const scenarios = ['aprobado','rechazado','error','espera','abandono','cancelado','sin-respuesta',
  'duplicado','doble-cobro','aviso-tardio'] as const;
export type Scenario = typeof scenarios[number];
const account = Object.freeze({ provider: 'simulator', merchantId: 'demo', environment: 'test' } as const);
const methods = ['PSE','CARD','DAVIPLATA'] as const;
const waiting = { status: 'PENDING', reason: 'PROCESSING' } as const;
const approved = { status: 'APPROVED' } as const;

// Cada paso se avanza de forma explícita. Consultar varias veces no cambia el resultado.
function timeline(scenario: Scenario): PaymentOutcome[] {
  switch (scenario) {
    case 'rechazado': return [{ status: 'DECLINED' }];
    case 'error': return [{ status: 'FAILED' }];
    case 'espera': return [waiting, approved];
    case 'abandono': return [waiting, { status: 'EXPIRED' }];
    case 'cancelado': return [{ status: 'CANCELLED' }];
    case 'sin-respuesta': return [pendingVerification, approved];
    case 'duplicado':
    case 'doble-cobro': return [approved, approved];
    case 'aviso-tardio': return [approved, waiting];
    case 'aprobado': return [approved];
  }
}

function assertLocal() {
  if (process.env.NODE_ENV === 'production' || process.env.NEXT_PHASE === 'phase-production-build') {
    throw new Error('Simulador bloqueado en producción');
  }
}

// Una instancia representa un intento. El identificador de aviso solo funciona en esa instancia.
export function simulator(scenario: Scenario) {
  assertLocal();
  if (!scenarios.includes(scenario)) throw new Error('Escenario desconocido');
  const steps = timeline(scenario);
  const notice = randomUUID();
  let current: PaymentAttempt | undefined;
  let index = 0;

  function validate(key: PaymentLookup) {
    assertLocal();
    if (key.environment !== account.environment || key.provider !== account.provider ||
        key.merchantId !== account.merchantId || !/^demo-[a-z0-9-]+$/.test(key.attemptReference)) {
      throw new Error('Solo se admiten intentos ficticios');
    }
  }

  function observe(): PaymentObservation {
    if (!current) throw new Error('Intento inexistente');
    const lost = scenario === 'sin-respuesta' && index === 0;
    return { ...account, attemptReference: current.attemptReference, amount: current.amount,
      transactionId: lost ? undefined : scenario === 'doble-cobro' && index > 0 ? 'demo-tx-2' : 'demo-tx-1',
      outcome: structuredClone(steps[index]) };
  }

  const provider: PaymentProvider<void> = {
    account,
    async getPaymentMethods() { assertLocal(); return [...methods]; },
    async createPayment(attempt) {
      validate(attempt);
      if (!attempt.orderReference.startsWith('demo-') || !methods.some(m => m === attempt.method) ||
          attempt.amount.currency !== 'COP') throw new Error('Pedido de prueba inválido');
      if (current && (attempt.attemptReference !== current.attemptReference ||
          attempt.orderReference !== current.orderReference || attempt.method !== current.method ||
          attempt.amount.pesos !== current.amount.pesos)) throw new Error('Intento incompatible');
      current ??= { ...account, orderReference: attempt.orderReference, attemptReference: attempt.attemptReference,
        method: attempt.method, amount: cop(attempt.amount.pesos) };
      return structuredClone(observe());
    },
    async getPaymentStatus(key) {
      validate(key);
      const result = observe();
      if (result.attemptReference !== key.attemptReference ||
          (key.transactionId !== undefined && key.transactionId !== result.transactionId)) throw new Error('Consulta incompatible');
      return structuredClone(result);
    },
    async verifyWebhook(body, headers) {
      assertLocal();
      if (!current || headers.get('x-demo-notice') !== notice ||
          new TextDecoder().decode(body) !== current.attemptReference) return null;
      return { ...account, attemptReference: current.attemptReference };
    },
  };
  return {
    provider,
    advance() {
      assertLocal();
      if (!current || index + 1 >= steps.length) return false;
      index++;
      return true;
    },
    notification() {
      assertLocal();
      if (!current) throw new Error('Intento inexistente');
      return { body: new TextEncoder().encode(current.attemptReference), headers: new Headers({ 'x-demo-notice': notice }) };
    },
  };
}
