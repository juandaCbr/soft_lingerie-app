// Fase 14.1. La política privada exige simulación explícita antes de usar callbacks locales.
import { assertSimulation as assertTest } from './policy';
/**
 * Fase 8. Simula tokenización y desafío 3DS con Node y los contratos del motor.
 * Una instancia por intento. Sin tarjeta, SDK, credenciales, persistencia ni transporte HTTP.
 */
import { randomUUID } from 'node:crypto';
import type { PaymentCreator } from '../../contracts/provider';
import type { PaymentObservation } from '../../core/attempt';
import { cop } from '../../core/money';
import { pendingVerification } from '../../core/outcome';

// Contrato interno de pruebas. No presupone cómo recibe Apify un token de ePayco.js.
type Simulation = {
  merchantId: string;
  process(request: {
    token: string; invoice: string; value: number; currency: 'COP'; testMode: true;
  }): Promise<unknown>;
  validate3ds(data: {
    franquicia: string; '3DS': string; ref_payco: string; cc_network_response: string;
  }): Promise<unknown>;
};

// LEGACY-WOMPI | FASE 14 | INICIO · 14.1. Sustituir el control parcial por la política común, ver policy.test.ts.
// function assertTest() {
//   if (process.env.NODE_ENV === 'production') throw new Error('Simulación de tarjeta bloqueada en producción.');
// }
// LEGACY-WOMPI | FASE 14 | FIN

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

// Solo se admiten marcadores sintéticos. La guía no especifica el esquema privado del SDK.
function marker(value: unknown): value is string {
  return typeof value === 'string' && /^sim_[a-zA-Z0-9_-]{1,80}$/.test(value);
}

type Challenge = {
  id: string;
  data: Parameters<Simulation['validate3ds']>[0];
  pending: PaymentObservation;
};

export function cardTestCreator(simulation: Simulation): PaymentCreator<{ token: string }> & {
  tokenize(result: 'success' | 'error'): string;
  authenticate(id: string): Promise<PaymentObservation>;
  dispose(): void;
} {
  let token: string | undefined;
  let started = false;
  let closed = false;
  let challenge: Challenge | undefined;

  return {
    async getPaymentMethods() { assertTest(); return ['CARD']; },
    tokenize(result) {
      assertTest();
      // Una nueva tokenización invalida la anterior, incluso si falla antes de crear el pago.
      token = undefined;
      if (closed || started || result !== 'success') throw new Error('No se pudo tokenizar la tarjeta de prueba.');
      token = 'sim_' + randomUUID();
      return token;
    },
    async createPayment(attempt, input) {
      assertTest();
      const { provider, environment, merchantId, attemptReference } = attempt;
      if (closed || started || !token || token !== input.token || provider !== 'davipay' ||
          environment !== 'test' || attempt.method !== 'CARD' || !merchantId.trim() ||
          merchantId !== simulation.merchantId || !attemptReference.trim() ||
          attemptReference.length > 255 || attempt.amount.currency !== 'COP') {
        throw new Error('Intento de tarjeta inválido.');
      }
      const amount = cop(attempt.amount.pesos);
      const base = { provider, environment, merchantId, attemptReference, amount };
      const pending = { ...base, outcome: pendingVerification };
      const request = { token, invoice: attemptReference, value: amount.pesos, currency: 'COP', testMode: true } as const;
      started = true;
      token = undefined; // Consumir antes del primer await, incluso si se pierde la respuesta.
      try {
        const response = record(await simulation.process(request));
        const tx = record(record(record(response.data).transaction).data);
        const ref = tx.ref_payco;
        // La evidencia de prueba usa campos normalizados junto a los cuatro campos de la guía 3DS.
        if (closed || response.success !== true || tx.invoice !== attemptReference || tx.testMode !== true ||
            tx.value !== amount.pesos || tx.currency !== 'COP' ||
            typeof ref !== 'string' || !/^[1-9]\d{0,19}$/.test(ref)) return pending;
        const identified = { ...pending, transactionId: ref };
        const { franquicia, '3DS': payload, cc_network_response: network } = tx;
        if (!marker(payload) || !marker(network) || typeof franquicia !== 'string' ||
            !/^[A-Z]{1,20}$/.test(franquicia)) return identified;

        const id = randomUUID();
        challenge = { id, pending: structuredClone(identified),
          data: { franquicia, '3DS': payload, ref_payco: ref, cc_network_response: network } };
        return { ...base, transactionId: ref,
          outcome: { status: 'ACTION_REQUIRED', action: { type: 'AUTHENTICATE', challengeId: id } } };
      } catch {
        return pending;
      }
    },
    async authenticate(id) {
      assertTest();
      if (!challenge || challenge.id !== id) throw new Error('Desafío de tarjeta inválido.');
      const { data, pending } = challenge;
      challenge = undefined;
      try {
        await simulation.validate3ds(data);
      } catch {
        // Abandono o error del SDK. No exponer su mensaje ni repetir la operación.
      }
      // También un mensaje de éxito exige consultar la misma transacción en el servidor.
      return pending;
    },
    dispose() { closed = true; token = undefined; challenge = undefined; },
  };
}
