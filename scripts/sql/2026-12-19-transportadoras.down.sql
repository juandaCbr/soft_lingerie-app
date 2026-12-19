-- Fase 7.2 · Reversión exclusiva de esta versión en PostgreSQL. Requiere permiso y respaldo.
-- Retirar primero consumidores nuevos y pausar despachos. Conservar texto, guías y ausencia de default.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '45s';
set local search_path = pg_catalog, public;
set local row_security = off;

-- Ventana breve y exclusiva. Ante contención abortar y reprogramar.
lock table public.ventas_realizadas in access exclusive mode;
lock table public.productos, public.producto_tallas, public.notificaciones_cola in share mode;

-- Comparación exacta dentro de la transacción, sin exportar filas.
create temporary table antes_envios on commit drop as
  select 'venta' origen, to_jsonb(v) - 'transportadora_id' fila from public.ventas_realizadas v
  union all select 'producto', jsonb_build_array(id,stock) from public.productos
  union all select 'talla', jsonb_build_array(producto_id,talla_id,stock_talla) from public.producto_tallas
  union all select 'cola', to_jsonb(c) from public.notificaciones_cola c;

lock table public.transportadoras in access exclusive mode;
do $$
begin
  if (select count(*) from public.transportadoras)<>5 or exists (
    select from public.transportadoras t where not activa or actualizado_en<>creado_en or not exists (
      select from (values ('Domicilio Local',null),
  ('Interrapidisimo','https://interrapidisimo.com/sigue-tu-envio/'),
  ('Servientrega','https://www.servientrega.com/'),
  ('Envía','https://envia.co/'),
  ('Coordinadora','https://coordinadora.com/rastreo/rastreo-de-guia/')) s(nombre,url)
      where t.nombre=s.nombre and t.url_rastreo is not distinct from s.url))
    or exists (select from public.ventas_realizadas v join public.transportadoras t
      on v.transportadora_id=t.id where t.nombre is distinct from
      case when v.empresa_envio='Envia' then 'Envía' else v.empresa_envio end)
    or exists (select from pg_proc where pronamespace='public'::regnamespace
      and proname='encolar_eventos_venta' and prosrc ~* 'transportadora_id|public[.]transportadoras')
  then raise exception 'Cambios posteriores a 7.2. Revisar reversión antes de continuar'; end if;
end $$;
drop trigger asignar_transportadora on public.ventas_realizadas;
drop function public.sincronizar_transportadora();
-- Modificar exclusivamente las dos listas de exclusión de la versión de pendientes.
do $$
declare
  original text := pg_get_functiondef('public.proteger_pedido_pago()'::regprocedure);
  nuevo text := $a$'updated_at','archivado_admin_en']$a$;
  previo text := $a$'updated_at','archivado_admin_en','transportadora_id']$a$;
begin
  if not exists (select from pg_trigger where tgrelid='public.ventas_realizadas'::regclass
      and tgfoid='public.proteger_pedido_pago()'::regprocedure and tgenabled in ('O','A'))
    or (length(original)-length(replace(original,previo,''))) <> 2*length(previo)
    or strpos(original,nuevo)>0 then
    raise exception 'Versión inesperada de protección de pagos';
  end if;
  execute replace(original,previo,nuevo);
end $$;

alter table public.ventas_realizadas drop column transportadora_id;
drop table public.transportadoras;
drop function public.cuidar_transportadora();
create temporary view control_envios as
  select 'venta' origen, to_jsonb(v) - 'transportadora_id' fila from public.ventas_realizadas v
  union all select 'producto', jsonb_build_array(id,stock) from public.productos
  union all select 'talla', jsonb_build_array(producto_id,talla_id,stock_talla) from public.producto_tallas
  union all select 'cola', to_jsonb(c) from public.notificaciones_cola c;
do $$
begin
  if exists ((table pg_temp.antes_envios except all table pg_temp.control_envios)
    union all (table pg_temp.control_envios except all table pg_temp.antes_envios)) then
    raise exception 'Cambió el historial, el inventario o la cola';
  end if;
end $$;
drop view pg_temp.control_envios;
commit;
