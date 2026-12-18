// SC1. Informar fallos de persistencia de la cola sin registrar el aviso ni la respuesta de Supabase.
// SC1. Diagnóstico seguro del webhook para PM2. Solo códigos internos y estados HTTP, sin cuerpos ni claves.
type Reason =
  | 'auth' | 'transport' | 'timeout' | 'http' | 'size' | 'json' | 'detail' | 'log'
  | 'reference' | 'summary' | 'evidence' | 'amount' | 'notice' | 'attempt_read'
  | 'attempt_missing' | 'attempt_review' | 'attempt_mismatch' | 'conflict' | 'version'
  | 'event_write' | 'approval' | 'notification' | 'stock' | 'config' | 'queue' | 'unexpected';

export class VerificationError extends Error {
  constructor(readonly reason:Reason, readonly temporary=false, readonly http?:number) {
    super(reason);
  }
}

export function reportVerification(error:unknown, retry=false) {
  const issue = error instanceof VerificationError ? error : new VerificationError('unexpected');
  console.warn('[davipay:confirmation]',retry ? 'retry' : '503',issue.reason,issue.http ?? '-');
}
