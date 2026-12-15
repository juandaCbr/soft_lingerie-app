/**
 * Fase 1. Importes de cobro en pesos colombianos enteros, sin dependencias externas.
 * Las conversiones pertenecen al límite del adaptador. Nunca redondear una discrepancia.
 */
declare const wholePesos: unique symbol;
export type CopAmount = Readonly<{
  currency: 'COP';
  pesos: number & { readonly [wholePesos]: true };
}>;

export function cop(pesos: number): CopAmount {
  if (!Number.isSafeInteger(pesos) || pesos <= 0) {
    throw new RangeError('El cobro debe ser un número entero positivo de pesos COP');
  }
  return { currency: 'COP', pesos: pesos as CopAmount['pesos'] };
}

export function fromCentavos(centavos: number): CopAmount {
  if (!Number.isSafeInteger(centavos) || centavos % 100 !== 0) {
    throw new RangeError('Los centavos deben equivaler a pesos enteros sin pérdida de precisión');
  }
  return cop(centavos / 100);
}

export function toCentavos(amount: CopAmount): number {
  const centavos = amount.pesos * 100;
  if (!Number.isSafeInteger(centavos)) {
    throw new RangeError('El importe excede la precisión admitida en centavos');
  }
  return centavos;
}
