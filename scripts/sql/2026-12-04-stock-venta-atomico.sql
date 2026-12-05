-- Aplicar ANTES de desplegar el flujo de pagos actualizado.
-- Envuelve el RPC existente: un bloqueo por venta, descuento y flag en la misma
-- transacción. Si una línea falla se revierte TODO el descuento de este intento.
-- No descuenta pedidos existentes al instalarse; solo cuando se invoca el RPC.
begin;

create or replace function public.descontar_stock_venta(p_venta_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  venta public.ventas_realizadas%rowtype;
  resultados jsonb;
  detalle jsonb;
  linea record;
  stock_actual integer;
begin
  select * into venta from public.ventas_realizadas
    where id::text = p_venta_id for update;
  if not found or venta.estado_pago <> 'APROBADO' then
    raise exception 'El pedido no existe o no está aprobado';
  end if;
  if venta.stock_descontado is true then
    return jsonb_build_object('duplicado', true, 'resultados', '[]'::jsonb);
  end if;

  detalle := venta.detalle_compra::jsonb;
  if jsonb_typeof(detalle) = 'string' then
    detalle := (detalle #>> '{}')::jsonb;
  end if;
  if jsonb_typeof(detalle) is distinct from 'array' then
    raise exception 'Detalle de compra inválido';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(detalle) d
    where not coalesce((d->>'es_envio')::boolean, false)
  ) or exists (
    select 1 from jsonb_array_elements(detalle) d
    where not coalesce((d->>'es_envio')::boolean, false) and (
      coalesce(nullif(d->>'id', '')::integer, 0) <= 0 or
      coalesce(nullif(d->>'quantity', '')::integer, 0) <= 0
    )
  ) then
    raise exception 'El pedido no contiene artículos válidos';
  end if;

  -- El RPC histórico marca exito=true aunque el UPDATE de la talla no afecte
  -- filas. Validar y bloquear AMBOS stocks antes de llamarlo evita esa falsa
  -- aprobación. Agrupar cantidades evita saltarse el control con líneas repetidas.
  for linea in
    select (d->>'id')::integer as pid, sum((d->>'quantity')::integer) as qty
    from jsonb_array_elements(detalle) d
    where not coalesce((d->>'es_envio')::boolean, false)
    group by (d->>'id')::integer order by (d->>'id')::integer
  loop
    select p.stock into stock_actual from public.productos p
      where p.id = linea.pid for update;
    if not found or stock_actual is null or stock_actual < linea.qty then
      raise exception 'Stock insuficiente para producto %', linea.pid;
    end if;
  end loop;

  for linea in
    select (d->>'id')::integer as pid,
      coalesce(nullif(d->>'talla_id', ''), d->'talla'->>'id')::integer as tid,
      sum((d->>'quantity')::integer) as qty
    from jsonb_array_elements(detalle) d
    where not coalesce((d->>'es_envio')::boolean, false)
      and coalesce(nullif(d->>'talla_id', ''), d->'talla'->>'id') is not null
    group by (d->>'id')::integer,
      coalesce(nullif(d->>'talla_id', ''), d->'talla'->>'id')::integer
    order by pid, tid
  loop
    select t.stock_talla into stock_actual from public.producto_tallas t
      where t.producto_id = linea.pid and t.talla_id = linea.tid for update;
    if not found or stock_actual is null or stock_actual < linea.qty then
      raise exception 'Talla sin stock o eliminada: producto %, talla %', linea.pid, linea.tid;
    end if;
  end loop;

  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into resultados
    from public.descontar_stock_pedido(detalle) r;
  if jsonb_array_length(resultados) = 0 or exists (
    select 1 from jsonb_array_elements(resultados) r
    where (r->>'exito')::boolean is distinct from true
  ) then
    raise exception 'No se pudo descontar todo el pedido; descuento revertido';
  end if;
  update public.ventas_realizadas set stock_descontado = true where id = venta.id;
  return jsonb_build_object('duplicado', false, 'resultados', resultados);
end;
$$;

revoke all on function public.descontar_stock_venta(text) from public, anon, authenticated;
grant execute on function public.descontar_stock_venta(text) to service_role;
-- El descuento base tampoco debe poder ejecutarse desde un navegador.
revoke all on function public.descontar_stock_pedido(jsonb) from public, anon, authenticated;
grant execute on function public.descontar_stock_pedido(jsonb) to service_role;

commit;
