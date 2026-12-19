-- Fase 7.5 · Integración de rastreo y correo sobre 7.2 en PostgreSQL.
-- Requiere autorización expresa. Conservar el disparador, la cola y los eventos históricos.
begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog;
lock table public.ventas_realizadas in share row exclusive mode;

-- Solo sustituir la rama conocida de despacho. Ante una versión distinta, abortar.
do $migration$
declare
  original text := replace(pg_get_functiondef('public.encolar_eventos_venta()'::regprocedure), E'\r\n', E'\n');
  anterior text := $old$      if empresa = 'Domicilio Local' and lower(btrim(new.ciudad)) = 'valledupar' then
        -- El panel crea una guía interna ficticia para el domicilio. Nunca exponerla.
        perform public.encolar_notificacion(new.id,'DESPACHO_LOCAL',correo,base);
      elsif empresa <> 'Domicilio Local' and guia is not null then
        perform public.encolar_notificacion(new.id,'DESPACHO_NACIONAL',correo,
          base || jsonb_build_object('transportadora',empresa,'guia',guia));
      end if;$old$;
  siguiente text := $new$      if new.transportadora_id = 0 and lower(btrim(new.ciudad)) = 'valledupar' then
        perform public.encolar_notificacion(new.id,'DESPACHO_LOCAL',correo,base);
      elsif new.transportadora_id > 0 and empresa is not null and guia is not null
            and guia !~* '^DOMICILIO-' then
        -- El disparador de 7.2 ya validó y bloqueó esta empresa y sincronizó el nombre.
        perform public.encolar_notificacion(new.id,'DESPACHO_NACIONAL',correo,
          base || jsonb_strip_nulls(jsonb_build_object('transportadora',empresa,'guia',guia,
            'url_rastreo',(select t.url_rastreo from public.transportadoras t where t.id=new.transportadora_id))));
      end if;$new$;
begin
  anterior := replace(anterior, E'\r\n', E'\n');
  siguiente := replace(siguiente, E'\r\n', E'\n');
  if (length(original)-length(replace(original,anterior,''))) <> length(anterior)
    or (select count(*) from pg_trigger where tgrelid='public.ventas_realizadas'::regclass
      and tgenabled in ('O','A') and tgname in ('asignar_transportadora','eventos_correo_venta')) <> 2
    or not exists (select from pg_index where indexrelid=to_regclass('public.notificaciones_evento')
                    and indisunique and indisvalid)
  then raise exception 'Revisar versión de correo, disparadores e índice antes de continuar'; end if;
  execute replace(original,anterior,siguiente);
end $migration$;

-- La web puede consultar solo la URL, incluso después de desactivar la empresa.
create function public.url_rastreo_transportadora(p_id integer)
returns text language sql stable strict security definer set search_path = pg_catalog as $$
  select t.url_rastreo from public.transportadoras t where t.id=p_id and t.id>0
$$;
revoke all on function public.url_rastreo_transportadora(integer) from public, anon, authenticated, service_role;
grant execute on function public.url_rastreo_transportadora(integer) to anon, authenticated;
commit;
