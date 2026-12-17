// SC1. HOSTED identifica el checkout alojado sin atribuirle una tarjeta. Depende del historial SQL.
/**
 * Fase 1. Identidad, importe y resultado de un intento, independientes del adaptador y de la base.
 * Solo utiliza tipos del núcleo. Los datos transitorios del formulario no pertenecen al historial.
 */
import type { CopAmount } from './money';
import type { PaymentOutcome, PaymentStatus } from './outcome';

// Estos códigos describen capacidades. No habilitan métodos en un comercio.
export type PaymentMethod = 'CARD' | 'PSE' | 'DAVIPLATA' | 'BRE_B' | 'HOSTED';

export type ProviderAccount = Readonly<{
  provider: string;
  merchantId: string;
  environment: 'test' | 'live';
}>;

// Para consultar un intento antiguo se usa su cuenta original, incluso si cambia la pasarela.
export type AttemptKey = ProviderAccount & Readonly<{
  attemptReference: string;
}>;

export type PaymentAttempt = AttemptKey & Readonly<{
  orderReference: string;
  method: PaymentMethod;
  amount: CopAmount;
}>;

// Al perderse la respuesta inicial puede faltar el ID externo. La referencia local se conserva.
export type PaymentLookup = AttemptKey & Readonly<{ transactionId?: string }>;

export type CurrentAttempt = PaymentAttempt & PaymentLookup & Readonly<{ status: PaymentStatus }>;

export type PaymentObservation = PaymentLookup & Readonly<{
  amount: CopAmount;
  outcome: PaymentOutcome;
}>;
