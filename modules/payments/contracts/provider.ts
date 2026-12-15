/**
 * Fase 1. Contratos del servidor para crear y consultar pagos y verificar notificaciones.
 * Solo importan tipos del núcleo. Cada adaptador valida y traduce sus propias respuestas.
 * Los secretos de autenticación y los datos sin tokenizar de la tarjeta quedan fuera.
 */
import type {
  PaymentAttempt, PaymentLookup, PaymentMethod, PaymentObservation, ProviderAccount,
} from '../core/attempt';

export interface PaymentReader {
  readonly account: ProviderAccount;
  getPaymentStatus(key: PaymentLookup): Promise<PaymentObservation>;
}

// La referencia de intento permanece estable al recuperar la misma operación.
// TInput contiene los campos transitorios específicos, nunca forma parte del historial.
export interface PaymentCreator<TInput> {
  getPaymentMethods(): Promise<readonly PaymentMethod[]>;
  createPayment(attempt: PaymentAttempt, input: TInput): Promise<PaymentObservation>;
}

export interface WebhookVerifier {
  // Conservar el cuerpo original para firmas. Un evento válido solo identifica qué consultar.
  verifyWebhook(body: Uint8Array, headers: Headers): Promise<PaymentLookup | null>;
}

export type PaymentProvider<TInput> = PaymentCreator<TInput> & PaymentReader & WebhookVerifier;
