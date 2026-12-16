/**
 * Fase 14.5. Inicio local de tarjeta con sesión firmada, pedido del servidor y creador simulado.
 * Una instancia compartida por escenario. Sin rutas, BD ni HTTP. En producción se requiere
 * iniciar_intento_pago_verificado en lugar del bloqueo en memoria, que no abarca otros procesos.
 */
import 'server-only';
import { randomUUID } from 'node:crypto';
import { validPaymentReference } from '../../../app/lib/payment-security';
import { readSession, sessionFields } from '../../checkout/server/session';
import { assertSimulation } from '../adapters/davipay/policy';
import type { CardSubmission } from '../contracts/card-submission';
import type { PaymentCreator } from '../contracts/provider';
import type { CurrentAttempt, PaymentObservation } from '../core/attempt';
import { cop } from '../core/money';
import { evaluateObservation } from '../core/observation';
import { pendingVerification, type PaymentOutcome } from '../core/outcome';

type Order = Readonly<Record<string, unknown> & { referencia_pedido: string; monto_total: number }>;
type Result = { attemptReference: string; outcome: PaymentOutcome };

function validInput(value: unknown): value is CardSubmission {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const input = value as Partial<CardSubmission>;
  return Object.keys(input).length === 2 && Object.hasOwn(input, 'orderReference') &&
    Object.hasOwn(input, 'token') && validPaymentReference(input.orderReference) &&
    typeof input.token === 'string' && /^sim_[a-zA-Z0-9_-]{1,80}$/.test(input.token);
}

// La respuesta del adaptador nunca se devuelve completa ni acredita una venta.
function normalize(current: CurrentAttempt, observation: PaymentObservation): PaymentOutcome {
  const decision = evaluateObservation(current, observation);
  if (decision.type !== 'ACCEPT' || typeof observation.transactionId !== 'string' ||
      !/^[1-9]\d{0,19}$/.test(observation.transactionId)) return pendingVerification;
  const { outcome } = decision;
  if (outcome.status === 'APPROVED' || outcome.status === 'DECLINED') return { status: outcome.status };
  if (outcome.status === 'PENDING' && outcome.reason === 'PROCESSING') {
    return { status: 'PENDING', reason: 'PROCESSING' };
  }
  return pendingVerification;
}

export function localCardProcessor(
  merchantId: string,
  orders: ReadonlyMap<string, Order>,
  creator: Pick<PaymentCreator<{ token: string }>, 'createPayment'>,
) {
  assertSimulation();
  if (!merchantId.trim() || merchantId.length > 128) throw new Error('Comercio de prueba inválido.');
  const reserved = new Map<string, string>();

  return async function submit(req: Request, input: unknown): Promise<Result> {
    assertSimulation();
    if (!validInput(input)) throw new Error('Solicitud de tarjeta inválida.');
    const { orderReference, token } = input;
    const verify = readSession(req, orderReference);
    const order = orders.get(orderReference);
    if (!order || order.referencia_pedido !== orderReference || order.estado_pago !== 'PENDIENTE' ||
        order.id == null || !sessionFields.split(',').every(field => Object.hasOwn(order, field) &&
          order[field] !== undefined) || !verify?.(order)) throw new Error('Pedido no autorizado.');

    // Lectura, comprobación y reserva síncronas. Incluso tras un error solo se consulta el intento.
    const amount = cop(order.monto_total);
    const existing = reserved.get(orderReference);
    if (existing) return { attemptReference: existing, outcome: pendingVerification };
    const attemptReference = randomUUID();
    const current: CurrentAttempt = { provider: 'davipay', environment: 'test', merchantId,
      method: 'CARD', orderReference, amount, attemptReference, status: 'CREATED' };
    reserved.set(orderReference, attemptReference);
    try {
      const observation = await creator.createPayment(structuredClone(current), { token });
      return { attemptReference, outcome: normalize(current, observation) };
    } catch {
      return { attemptReference, outcome: pendingVerification };
    }
  };
}
