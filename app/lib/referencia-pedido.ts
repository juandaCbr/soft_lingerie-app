// Tras fase 7. Numeración visible de pedidos en Supabase. Conservar referencias de pago e historial.
// Fase 7.5. Referencias de ventas y FK para rastreo en Supabase. Preservar el historial sin añadir datos de contacto.
// Los pedidos antiguos pueden incluir al final el ID de la transacción o una nota administrativa.
type Referencias = { numero_pedido?: number | null; referencia_pedido?: string | null; referencia_wompi?: string | null };

export function referenciaPedido(venta: Referencias): string {
  return venta.numero_pedido?.toString() || venta.referencia_pedido?.trim() || venta.referencia_wompi?.trim().split(/\s+/)[0] || '';
}

// Misma proyección en búsquedas por pedido, correo y guía. No incluir datos de contacto.
export const camposRastreo = 'id,numero_pedido,referencia_pedido,referencia_wompi,ciudad,estado_pago,estado_logistico,transportadora_id,empresa_envio,numero_guia,detalle_compra';
