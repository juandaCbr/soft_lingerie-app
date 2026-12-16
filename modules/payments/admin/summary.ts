/**
 * Fase 12. Prioriza alertas administrativas con estados del núcleo, sin acceso a datos personales.
 * La vista no autoriza escrituras. Un historial desconocido nunca equivale a uno vacío.
 */
import type { PaymentStatus } from '../core/outcome';

type AttemptSummary = Readonly<{ status: PaymentStatus; review: boolean }>;

export function paymentSummary(paid: boolean, stockApplied: boolean, attempts: readonly AttemptSummary[] | null) {
  if (!attempts) return 'UNKNOWN';
  // Un intento anterior en conflicto conserva prioridad sobre la última aprobación.
  const approved = attempts.filter(a => a.status === 'APPROVED').length;
  if (attempts.some(a => a.review) || approved > 1) return 'REVIEW';
  if (paid && !stockApplied) return 'STOCK';
  if (paid) return 'PAID';
  if (!attempts.length) return 'MANUAL';
  if (approved) return 'UNAPPLIED';
  if (attempts.some(a => ['CREATED', 'PENDING', 'ACTION_REQUIRED'].includes(a.status))) return 'OPEN';
  return 'CLOSED';
}
