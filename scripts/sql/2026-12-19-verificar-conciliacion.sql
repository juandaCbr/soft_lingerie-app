-- Conciliación DaviPay · Diagnóstico SC1 de solo lectura, antes o después del procedimiento.
-- Sustituir NULL por el ID interno autorizado. No exportar identificadores ni datos del cliente.
with caso as (select null::bigint as intento),
datos as (
  select t.*, v.id as venta, v.estado_pago, v.stock_descontado, v.monto_total
  from caso join public.transacciones_pago t on t.id=caso.intento
  join public.ventas_realizadas v using (referencia_pedido)
  where t.ambiente='live' and t.proveedor='davipay-smart' and t.metodo='HOSTED'
)
select d.estado as intento,d.version,d.en_revision,d.estado_pago,d.stock_descontado,
  d.monto_cop=d.monto_total as importe_coincide,
  (select count(*) from public.transacciones_pago t where t.referencia_pedido=d.referencia_pedido) as intentos,
  (select count(distinct e.id_externo) from public.eventos_pago e where e.intento_id=d.id) as ids_en_historial,
  (select count(*) from public.notificaciones_cola n where n.venta_id=d.venta and n.tipo_id=1) as correos_compra,
  (select max(n.estado::text) from public.notificaciones_cola n where n.venta_id=d.venta and n.tipo_id=1) as estado_correo,
  q.*
from datos d cross join lateral (
  select count(*) as avisos, count(distinct referencia_pago) as referencias,
    count(distinct transaccion) as transacciones,
    count(*) filter (where estado='revision' and reserva is null and proxima is null) as revisiones_estables,
    count(*) filter (where estado='resuelta') as resueltas,
    count(*) filter (where transaccion=d.id_externo) as coincidencias
  from public.verificaciones_davipay where intento_id=d.id
) q;
