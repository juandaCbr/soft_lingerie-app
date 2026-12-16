// Fase 4. Reproduce un escenario local con el contrato y las decisiones reales del núcleo de pagos.
import type { CurrentAttempt, PaymentAttempt } from '../../../modules/payments/core/attempt';
import { cop } from '../../../modules/payments/core/money';
import { evaluateObservation } from '../../../modules/payments/core/observation';
import { nextCheckoutStep } from '../../../modules/payments/core/outcome';
import { simulator, type Scenario } from './provider';

export async function runScenario(scenario: Scenario) {
  const bank = simulator(scenario);
  const { provider } = bank;
  const attempt: PaymentAttempt = { ...provider.account, orderReference: 'demo-pedido',
    attemptReference: 'demo-intento', amount: cop(75000), method: 'PSE' };
  let current: CurrentAttempt = { ...attempt, status: 'CREATED' };
  let observation = await provider.createPayment(attempt);
  const steps = [];
  for (;;) {
    const decision = evaluateObservation(current, observation);
    if (decision.type === 'ACCEPT') {
      current = { ...current, transactionId: observation.transactionId, status: decision.outcome.status };
    }
    steps.push({
      estadoRecibido: observation.outcome.status, transaccion: observation.transactionId ?? 'sin ID',
      decision: decision.type, estadoConservado: current.status,
      accion: decision.type === 'ACCEPT' ? nextCheckoutStep(decision.outcome).type :
        decision.type === 'REVIEW' ? 'REVISAR' : 'IGNORAR',
    });
    if (!bank.advance()) return steps;
    // Un aviso no confirma la compra. Consultar el mismo intento, sin volver a crearlo.
    const { body, headers } = bank.notification();
    const lookup = await provider.verifyWebhook(body, headers);
    if (!lookup) throw new Error('Aviso de prueba inválido');
    observation = await provider.getPaymentStatus(lookup);
  }
}
