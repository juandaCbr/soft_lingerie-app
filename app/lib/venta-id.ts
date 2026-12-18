// Posmigración DaviPay. Normalizar IDs del panel para Supabase sin perder precisión ni convertir objetos.
export function normalizarVentaId(id: unknown): string {
  if (typeof id === "string") return id.trim();
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? String(id) : "";
}
