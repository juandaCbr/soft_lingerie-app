// Fase 14.1. La política privada exige simulación explícita antes de usar callbacks locales.
import { assertSimulation as assertTest } from './policy';
// Fase 7. DaviPlata simulado en Node. Una instancia por intento, sin red ni persistencia de OTP.
import { randomUUID } from 'node:crypto';
import type { PaymentCreator } from '../../contracts/provider';
import type { PaymentObservation } from '../../core/attempt';
import { cop } from '../../core/money';
import { pendingVerification } from '../../core/outcome';

type Payer = {
  docType: string; document: string; name: string; phone: string; city: string; address: string;
};
type Simulation = {
  merchantId: string;
  create(path: '/payment/process/daviplata', body: {
    docType: string; document: number; name: string; phone: number; city: string; address: string;
    indCountry: 'CO'; currency: 'COP'; invoice: string; value: string; testMode: true;
  }): Promise<unknown>;
  confirm(path: '/payment/confirm/daviplata', body: {
    refPayco: string; idSessionToken: string; otp: string;
  }): Promise<unknown>;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function reference(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value) ? value : undefined;
}

// LEGACY-WOMPI | FASE 14 | INICIO · 14.1. Sustituir el control parcial por la política común, ver policy.test.ts.
// function assertTest() {
//   if (process.env.NODE_ENV === 'production') throw new Error('Simulación DaviPlata bloqueada en producción.');
// }
// LEGACY-WOMPI | FASE 14 | FIN

type Challenge = { id: string; token: string; ref: string; pending: PaymentObservation };

export function daviplataTestCreator(simulation: Simulation): PaymentCreator<Payer> & {
  confirmOtp(id: string, otp: string): Promise<PaymentObservation>;
  dispose(): void;
} {
  let started = false;
  let closed = false;
  let challenge: Challenge | undefined;

  return {
    async getPaymentMethods() { assertTest(); return ['DAVIPLATA']; },
    async createPayment(attempt, payer) {
      assertTest();
      const { provider, environment, merchantId, attemptReference } = attempt;
      if (started || closed || provider !== 'davipay' || environment !== 'test' || attempt.method !== 'DAVIPLATA' ||
          !merchantId.trim() || merchantId !== simulation.merchantId || !attemptReference.trim() ||
          attemptReference.length > 255 || attempt.amount.currency !== 'COP') throw new Error('Intento DaviPlata inválido.');
      const amount = cop(attempt.amount.pesos);
      const { docType, document, name, city, address, phone } = payer;
      // No perder ceros iniciales al convertir al formato numérico documentado.
      if (!/^[A-Z]{1,4}$/.test(docType) || !/^[1-9]\d{0,10}$/.test(document) || !/^3\d{9}$/.test(phone) ||
          [name,city,address].some(s => !s.trim() || s.length > 255)) throw new Error('Datos del pagador inválidos.');

      const base = { provider, environment, merchantId, attemptReference, amount };
      const pending = { ...base, outcome: pendingVerification };
      started = true; // Cerrar la creación antes del primer await, incluso ante una respuesta perdida.
      try {
        const response = record(await simulation.create('/payment/process/daviplata', {
          docType, document: Number(document), name, phone: Number(phone), city, address,
          indCountry: 'CO', currency: 'COP', invoice: attemptReference, value: String(amount.pesos), testMode: true,
        }));
        const tx = record(record(response.data).transaction);
        const ref = reference(tx.refPayco);
        if (closed || response.success !== true || !ref || tx.invoice !== attemptReference || tx.value !== amount.pesos ||
            tx.currency !== 'COP' || tx.franchise !== 'DP' || tx.estatus !== 'Pendiente' ||
            (tx.testMode !== '1' && tx.testMode !== true)) return pending;
        const identified = { ...pending, transactionId: ref };
        const token = tx.idSessionToken;
        if (typeof token !== 'string' || !/^\S{1,20}$/.test(token)) return identified;
        // El identificador público es aleatorio. La sesión de la pasarela nunca sale de esta instancia.
        const id = randomUUID();
        challenge = { id, token, ref, pending: structuredClone(identified) };
        return { ...base, transactionId: ref,
          outcome: { status: 'ACTION_REQUIRED', action: { type: 'AUTHENTICATE', challengeId: id } } };
      } catch {
        return pending;
      }
    },
    async confirmOtp(id, otp) {
      assertTest();
      if (!challenge || challenge.id !== id || typeof otp !== 'string' || !/^\S{1,20}$/.test(otp)) {
        throw new Error('Desafío o código inválido.');
      }
      const { ref, token, pending } = challenge;
      challenge = undefined; // Consumir una sola vez antes de confirmar. No reenviar tras un error.
      try {
        await simulation.confirm('/payment/confirm/daviplata', { refPayco: ref, idSessionToken: token, otp });
      } catch {
        // Una respuesta perdida tampoco autoriza otro cobro.
      }
      // La confirmación OTP no acredita por sí sola importe, moneda y factura. Consultar por referencia.
      return pending;
    },
    dispose() { closed = true; challenge = undefined; },
  };
}
