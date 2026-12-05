import type { SupabaseClient } from "@supabase/supabase-js";

export function normalizarDetalleCompra(raw: unknown): Record<string, unknown>[] {
  let detalle: unknown = raw;
  if (typeof detalle === "string") {
    try {
      detalle = JSON.parse(detalle);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(detalle)) return [];
  return detalle.filter((x): x is Record<string, unknown> => x != null && typeof x === "object");
}

/**Resultado por línea tras descontar stock vía RPC Postgres. */
export type ResultadoDescuento = {
  producto_id: number | null;
  talla_id: number | null;
  descontado: number;
  exito: boolean;
};

/** Bloquea la venta y confirma descuento + flag dentro de una sola transacción. */
export async function aplicarDescuentoStockVenta(supabaseAdmin: SupabaseClient, ventaId: string): Promise<void> {
  const { error } = await supabaseAdmin.rpc('descontar_stock_venta', { p_venta_id: String(ventaId) });
  if (error) throw new Error(`RPC descontar_stock_venta: ${error.message}`);
}

/**
 * Descuenta el stock de las líneas de un pedido (no líneas de envío).
 *
 * REGLA DE NEGOCIO: el stock SOLO se descuenta al pasar una venta a APROBADO.
 * No se devuelve stock al eliminar pedidos (pendientes o entregados).
 *
 * IMPLEMENTACIÓN: invoca el RPC histórico `descontar_stock_pedido(JSONB)`.
 * Su `exito` refleja solo el UPDATE del stock general; no comprueba si el UPDATE
 * de talla afectó filas. No debe usarse directamente para confirmar una venta.
 *
 * Para líneas sin `talla_id`, descuenta solo `productos.stock`.
 * Para líneas con `talla_id`: descuenta `productos.stock` y `producto_tallas.stock_talla`
 * (si la fila de talla existe; si el admin la eliminó, solo descuenta el agregado).
 *
 * Este helper de bajo nivel NO garantiza idempotencia entre intentos de una venta.
 * Los flujos de pago deben usar aplicarDescuentoStockVenta: el RPC envolvente
 * serializa por venta, valida ambos stocks bajo bloqueo y confirma descuento +
 * flag dentro de la misma transacción.
 */
export async function aplicarDescuentoStockDesdeDetalle(
  supabaseAdmin: SupabaseClient,
  detalleRaw: unknown,
): Promise<{ todoOk: boolean; resultados: ResultadoDescuento[] }> {
  const detalle = normalizarDetalleCompra(detalleRaw);

  if (detalle.length === 0) {
    return { todoOk: true, resultados: [] };
  }

  const { data, error } = await supabaseAdmin.rpc("descontar_stock_pedido", {
    p_detalle: detalle,
  });

  if (error) {
    throw new Error(`RPC descontar_stock_pedido: ${error.message}`);
  }

  const resultados: ResultadoDescuento[] = Array.isArray(data) ? (data as ResultadoDescuento[]) : [];

  const todoOk = resultados.every((r) => r.exito === true);

  return { todoOk, resultados };
}
