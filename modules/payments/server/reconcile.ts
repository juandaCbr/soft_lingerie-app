/**
 * Fase 10. Conciliación local por aviso o recuperación sin navegador.
 * Depende del lector normalizado y del historial inyectado. Nunca crea pagos ni modifica ventas.
 */
import type { PaymentReader, WebhookVerifier } from '../contracts/provider';
import type { CurrentAttempt, PaymentLookup, ProviderAccount } from '../core/attempt';
import { evaluateObservation, type ObservationDecision } from '../core/observation';
import type { PaymentStatus } from '../core/outcome';

type Snapshot = CurrentAttempt & { version: number };
type Event = {
  p_intento: string;
  p_version: number;
  p_estado: PaymentStatus;
  p_externo: string | null;
  p_motivo: 'PROCESSING' | 'VERIFICATION_REQUIRED' | null;
  p_revision: Extract<ObservationDecision, { type: 'REVIEW' }>['reason'] | null;
};

export interface PaymentHistory {
  read(reference: string): Promise<Snapshot | null>;
  // Solo devolver STALE si registrar_evento_pago rechazó explícitamente la versión.
  register(event: Event): Promise<'RECORDED' | 'STALE'>;
}

function sameAccount(a: ProviderAccount, b: ProviderAccount) {
  return a.provider === b.provider && a.environment === b.environment && a.merchantId === b.merchantId;
}

export function testReconciler(reader: PaymentReader, history: PaymentHistory) {
  async function reconcile(reference: string, notice?: PaymentLookup) {
    if (process.env.NODE_ENV === 'production' || reader.account.environment !== 'test' ||
        (notice && (!notice.transactionId || !sameAccount(reader.account, notice)))) return 'INVALID';
    try {
      // Cada conflicto obliga a releer tanto el intento como la evidencia del proveedor.
      for (let pass = 0; pass < 3; pass++) {
        const current = await history.read(reference);
        if (!current) return 'RETRY';
        if (current.attemptReference !== reference || !sameAccount(reader.account, current)) return 'INVALID';
        const transactionId = notice?.transactionId ?? current.transactionId;
        const observed = await reader.getPaymentStatus({
          ...reader.account, attemptReference: reference, transactionId,
        });
        // Una factura manipulada en el aviso no debe poner en revisión un pedido ajeno.
        // El lector debe resolver por la referencia externa firmada, sin copiar la factura de entrada.
        if (notice && (observed.attemptReference !== reference || observed.transactionId !== transactionId ||
            !sameAccount(reader.account, observed))) return 'INVALID';

        const decision = evaluateObservation(current, observed);
        if (decision.type === 'IGNORE') return 'IGNORED';
        const outcome = decision.type === 'ACCEPT' ? decision.outcome : observed.outcome;
        const result = await history.register({
          p_intento: reference, p_version: current.version, p_estado: outcome.status,
          p_externo: observed.transactionId ?? null,
          p_motivo: outcome.status === 'PENDING' ? outcome.reason : null,
          p_revision: decision.type === 'REVIEW' ? decision.reason : null,
        });
        // La RPC puede detectar otro cobro o deduplicar. Su éxito no acredita una venta.
        if (result === 'RECORDED') return result;
      }
    } catch {
      // Incluye respuestas perdidas después de escribir. Reconsultar sin divulgar errores privados.
      return 'RETRY';
    }
    return 'RETRY';
  }

  return {
    recover(reference: string) { return reconcile(reference); },
    async confirm(verifier: WebhookVerifier, body: Uint8Array, headers: Headers) {
      const notice = await verifier.verifyWebhook(body, headers);
      return notice ? reconcile(notice.attemptReference, notice) : 'INVALID';
    },
  };
}
