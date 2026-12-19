// Fase 7.4. Contrato de despacho para React y Next.js. No aceptar guías internas como nacionales.
import type { Transportadora } from '@/modules/transportadoras/catalogo';

export type Comercial = Pick<Transportadora,'id' | 'nombre'>;

export function guiaNacional(value: unknown): string | null {
  if (typeof value !== 'string' || /[\p{Cc}\p{Cf}]/u.test(value)) return null;
  const guia = value.trim();
  // Conservar ceros iniciales y separadores de guías alfanuméricas.
  return guia && guia.length <= 100 && !/^DOMICILIO-/i.test(guia) &&
    /^[\p{L}\p{N}][\p{L}\p{N} ._/-]*$/u.test(guia) ? guia : null;
}
