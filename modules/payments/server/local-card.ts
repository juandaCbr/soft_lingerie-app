/**
 * Fase 14.6. Inicio simulado con sesión firmada, creador local y reserva en memoria o PostgreSQL.
 * Sin HTTP. Solo una reserva confirmada permite llamar al creador. Nunca reintentar un envío.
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

export interface LocalCardHistory {
  order(reference: string): Promise<Order | null>;
  reserve(current: CurrentAttempt, version: Record<string, unknown>): Promise<string>;
  record(reference: string, outcome: PaymentOutcome, transactionId: string | null): Promise<boolean>;
}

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
  orders: ReadonlyMap<string, Order> | LocalCardHistory,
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
    if (!verify) throw new Error('Pedido no autorizado.');
    const order = 'order' in orders ? await orders.order(orderReference) : orders.get(orderReference);
    if (!order || order.referencia_pedido !== orderReference || order.estado_pago !== 'PENDIENTE' ||
        order.id == null || !sessionFields.split(',').every(field => Object.hasOwn(order, field) &&
          order[field] !== undefined) || !verify?.(order)) throw new Error('Pedido no autorizado.');

    // La rama en memoria conserva la simulación de 14.5 sin esperas entre lectura y reserva.
    const amount = cop(order.monto_total);
    const existing = reserved.get(orderReference);
    if (existing) return { attemptReference: existing, outcome: pendingVerification };
    const attemptReference = randomUUID();
    const current: CurrentAttempt = { provider: 'davipay', environment: 'test', merchantId,
      method: 'CARD', orderReference, amount, attemptReference, status: 'CREATED' };
    if ('reserve' in orders) {
      const version = Object.fromEntries(sessionFields.split(',').map(field => [field, order[field]]));
      const reference = await orders.reserve(current, version);
      if (reference !== attemptReference) return { attemptReference: reference, outcome: pendingVerification };
    } else {
      reserved.set(orderReference, attemptReference);
    }
    let outcome: PaymentOutcome = pendingVerification;
    let external: string | null = null;
    try {
      assertSimulation();
      const observation = await creator.createPayment(structuredClone(current), { token });
      // LEGACY-WOMPI | FASE 14.6 | INICIO · Registrar antes de devolver el resultado.
      // return { attemptReference, outcome: normalize(current, observation) };
      // LEGACY-WOMPI | FASE 14.6 | FIN
      outcome = normalize(current, observation);
      if (outcome !== pendingVerification) external = observation.transactionId ?? null;
    } catch {
      // La pérdida de respuesta también se registra para recuperar por referencia.
      outcome = pendingVerification;
    }
    if ('record' in orders) {
      try {
        if (!await orders.record(attemptReference, outcome, external)) outcome = pendingVerification;
      } catch {
        // La reserva durable permanece consultable incluso si se perdió la escritura del evento.
        outcome = pendingVerification;
      }
    }
    return { attemptReference, outcome };
  };
}
