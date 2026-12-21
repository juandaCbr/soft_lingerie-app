-- Tras fase 7. PostgreSQL y cola de correo con saludo. Solo para ventas nuevas.
-- Aplicar una vez antes de actualizar la aplicación, con autorización específica.
begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog;

-- Sin DEFAULT volátil al agregar la columna, para no numerar las filas existentes.
alter table public.ventas_realizadas add column numero_pedido bigint unique;
create sequence public.numero_pedido_seq as bigint start with 10001
  maxvalue 9007199254740991 owned by public.ventas_realizadas.numero_pedido;
revoke all on sequence public.numero_pedido_seq from public, anon, authenticated;

-- La base asigna el número incluso ante un valor explícito. Las ediciones y
-- los reintentos conservan el original, incluido NULL en ventas históricas.
create function public.numerar_pedido() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    new.numero_pedido := nextval('public.numero_pedido_seq'::regclass);
  elsif new.numero_pedido is distinct from old.numero_pedido then
    raise exception 'El número de pedido es inmutable';
  end if;
  return new;
end $$;
revoke all on function public.numerar_pedido() from public, anon, authenticated;
create trigger numerar_pedido before insert or update of numero_pedido
  on public.ventas_realizadas for each row execute function public.numerar_pedido();

-- Mantener el enlace de rastreo por referencia y agregar el número a la instantánea.
do $migration$
declare
  original text := pg_get_functiondef('public.encolar_eventos_venta()'::regprocedure);
  anterior text := $old$jsonb_strip_nulls(jsonb_build_object('referencia',referencia,'cliente',nullif(btrim(new.nombre_cliente),'')))$old$;
  siguiente text := $new$jsonb_strip_nulls(jsonb_build_object('referencia',referencia,'cliente',nullif(btrim(new.nombre_cliente),''),'numero_pedido',new.numero_pedido))$new$;
begin
  if length(original)-length(replace(original,anterior,'')) <> length(anterior) then
    raise exception 'Revisar versión de la cola de correo antes de numerar pedidos';
  end if;
  execute replace(original,anterior,siguiente);
end $migration$;
commit;
