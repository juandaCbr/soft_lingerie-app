-- Fase 7.5 · Diagnóstico posterior en PostgreSQL/Supabase. Solo lectura y resultados booleanos.
-- Ejecutar después de la migración autorizada. No consultar mensajes ni disparar despachos.
select
  exists (select from pg_trigger t join pg_proc p on p.oid=t.tgfoid
    where t.tgrelid='public.ventas_realizadas'::regclass and t.tgname='eventos_correo_venta'
      and t.tgenabled in ('O','A') and p.oid='public.encolar_eventos_venta()'::regprocedure
      and p.prosrc like '%new.transportadora_id = 0%' and p.prosrc like '%t.url_rastreo%') as evento_actualizado,
  exists (select from pg_index where indexrelid=to_regclass('public.notificaciones_evento')
    and indisunique and indisvalid) as indice_unico,
  public.url_rastreo_transportadora(0) is null as local_sin_enlace,
  not exists (select from public.transportadoras t where t.id>0
    and public.url_rastreo_transportadora(t.id) is distinct from t.url_rastreo) as enlaces_coinciden,
  not row_security_active('public.transportadoras') as visibilidad_completa,
  (select bool_and(has_function_privilege(rol,'public.url_rastreo_transportadora(integer)','execute')
    and not has_table_privilege(rol,'public.transportadoras','select'))
    from (values ('anon'),('authenticated')) r(rol)) as acceso_limitado;
