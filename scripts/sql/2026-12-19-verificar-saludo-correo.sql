-- Correos · Diagnóstico posterior del saludo en PostgreSQL/Supabase. Solo lectura y resultados booleanos.
-- Ejecutar después de la migración autorizada. No consultar mensajes ni disparar despachos.
select
  exists (select from pg_trigger t join pg_proc p on p.oid=t.tgfoid
    where t.tgrelid='public.ventas_realizadas'::regclass and t.tgname='eventos_correo_venta'
      and t.tgenabled in ('O','A') and p.oid='public.encolar_eventos_venta()'::regprocedure
      and p.prosrc like '%''cliente''%' and p.prosrc like '%new.nombre_cliente%') as evento_con_saludo,
  exists (select from pg_proc where oid='public.encolar_eventos_venta()'::regprocedure
    and prosrc like '%new.transportadora_id = 0%' and prosrc like '%t.url_rastreo%') as despacho_conservado,
  exists (select from pg_index where indexrelid=to_regclass('public.notificaciones_evento')
    and indisunique and indisvalid) as indice_unico;
