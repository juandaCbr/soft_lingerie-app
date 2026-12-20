-- Correos · Saludo con el nombre del cliente en los eventos sobre 7.5 en PostgreSQL.
-- Requiere autorización expresa. Conservar el disparador, la cola y los eventos históricos.
begin;
set local lock_timeout='5s';
set local search_path=pg_catalog;
lock table public.ventas_realizadas in share row exclusive mode;

-- Solo sustituir la instantánea base conocida. Ante una versión distinta, abortar.
do $migration$
declare
  original text := replace(pg_get_functiondef('public.encolar_eventos_venta()'::regprocedure), E'\r\n', E'\n');
  anterior text := $old$  base := jsonb_build_object('referencia',referencia);$old$;
  siguiente text := $new$  base := jsonb_strip_nulls(jsonb_build_object('referencia',referencia,'cliente',nullif(btrim(new.nombre_cliente),'')));$new$;
begin
  anterior := replace(anterior, E'\r\n', E'\n');
  siguiente := replace(siguiente, E'\r\n', E'\n');
  if (length(original)-length(replace(original,anterior,''))) <> length(anterior)
    or (select count(*) from pg_trigger where tgrelid='public.ventas_realizadas'::regclass
      and tgenabled in ('O','A') and tgname in ('asignar_transportadora','eventos_correo_venta')) <> 2
    or (select prosrc from pg_proc where oid='public.encolar_eventos_venta()'::regprocedure) not like '%new.transportadora_id = 0%'
  then raise exception 'Revisar versión de correo y disparadores antes de continuar'; end if;
  execute replace(original,anterior,siguiente);
end $migration$;
commit;
