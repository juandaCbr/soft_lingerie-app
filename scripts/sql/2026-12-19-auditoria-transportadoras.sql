-- Fase 7.1 · Diagnóstico para el propietario en PostgreSQL/Supabase.
-- Ejecutar el archivo completo con visibilidad completa. Sin escrituras.
-- Compartir solo resultados agregados y metadatos. Nunca exportar filas de ventas.

-- 1. Esquema, accesos y dependencias. Una sección ausente requiere revisión.
with tablas as (
  select oid, relname, relrowsecurity, relforcerowsecurity
  from pg_class where relnamespace = 'public'::regnamespace
    and relname in ('ventas_realizadas','transportadoras','notificaciones_cola')
), informe(seccion, detalle) as (
  select 'tabla', format('%s RLS=%s forzada=%s filtro_actual=%s',relname,
    relrowsecurity,relforcerowsecurity,row_security_active(oid)) from tablas
  union all
  select 'columna', format('%s.%s %s nullable=%s identidad=%s predeterminado=%s',table_name,
    column_name,data_type,is_nullable,is_identity,
    case when column_default is null then 'ausente'
         when column_name='empresa_envio' and column_default in
           ('''Interrapidisimo''::text','''Interrapidisimo''::character varying','''Interrapidisimo''')
           then 'Interrapidisimo'
         else 'otro o expresión' end)
  from information_schema.columns where table_schema='public' and
    (table_name='transportadoras' or (table_name='ventas_realizadas' and column_name in
    ('empresa_envio','numero_guia','ciudad','estado_logistico','estado_pago','transportadora_id')))
  union all
  select 'restricción', format('%s %s tipo=%s validada=%s',relname,conname,contype,convalidated)
  from pg_constraint join tablas on conrelid=tablas.oid where relname <> 'notificaciones_cola'
  union all
  select 'política', format('%s %s %s %s %s',tablename,policyname,cmd,roles,permissive)
  from pg_policies where schemaname='public' and tablename in (select relname from tablas)
  union all
  select 'privilegios', format('%s %s lectura=%s actualización=%s',relname,rolname,
    has_table_privilege(r.oid,t.oid,'SELECT'),has_table_privilege(r.oid,t.oid,'UPDATE'))
  from tablas t cross join pg_roles r where rolname in ('anon','authenticated','service_role')
  union all
  select 'disparador', format('%s %s activo=%s función=%s',relname,tgname,tgenabled,tgfoid::regprocedure)
  from pg_trigger join tablas on tgrelid=tablas.oid where not tgisinternal
  union all
  select 'función', format('%s definer=%s menciona_fk=%s compara_fila=%s',
    oid::regprocedure,prosecdef,prosrc ilike '%transportadora_id%',prosrc ilike '%to_jsonb(new)%')
  from pg_proc where pronamespace='public'::regnamespace and
    (proname in ('proteger_pedido_pago','encolar_eventos_venta')
     or prosrc ~* 'empresa_envio|numero_guia|transportadora_id')
  union all
  select 'vista', viewname from pg_views where schemaname='public'
    and definition ~* 'empresa_envio|numero_guia|transportadora_id'
  union all
  select 'unicidad despacho', format('%s único=%s válido=%s',indexrelid::regclass,indisunique,indisvalid)
  from pg_index where indexrelid=to_regclass('public.notificaciones_evento')
)
select * from informe order by 1,2;
