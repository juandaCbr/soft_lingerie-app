-- Fase 7.2 · Verificación posterior en PostgreSQL/Supabase. Ejecutar con visibilidad completa.
-- Solo lectura. Comparar agregados con el corte anterior teniendo en cuenta ventas nuevas.
with resumen as (
  select count(*) as ventas,
    count(*) filter (where v.transportadora_id=0) as locales,
    count(*) filter (where v.transportadora_id>0) as comerciales,
    count(*) filter (where v.transportadora_id is null) as sin_asignar,
    count(*) filter (where (case when v.estado_logistico='PREPARANDO' then
      v.transportadora_id is null and v.numero_guia is null
    else v.estado_logistico in ('ENVIADO','ENTREGADO') and v.estado_pago='APROBADO'
      and t.id is not null and t.nombre=case when v.empresa_envio='Envia' then 'Envía' else v.empresa_envio end
      and btrim(v.ciudad)<>'' and (lower(btrim(v.ciudad))='valledupar')=(t.id=0)
      and v.numero_guia ~ '[^[:space:]]' and (v.numero_guia ~* '^[[:space:]]*DOMICILIO-')=(t.id=0)
    end) is not true) as inconsistencias
  from public.ventas_realizadas v left join public.transportadoras t on t.id=v.transportadora_id
)
select resumen.*,
  not row_security_active('public.ventas_realizadas') and
    not row_security_active('public.transportadoras') as visibilidad_completa,
  (select count(*)=5 and count(*) filter (where id=0 and nombre='Domicilio Local'
    and activa and url_rastreo is null)=1 and count(*) filter (where id>0 and activa
    and nombre in ('Interrapidisimo','Servientrega','Envía','Coordinadora')
    and url_rastreo like 'https://%')=4 from public.transportadoras) as catalogo_inicial,
  exists (select from pg_constraint c join pg_attribute a
    on a.attrelid=c.conrelid and c.conkey=array[a.attnum]
    where c.conrelid='public.ventas_realizadas'::regclass and c.contype='f'
      and c.confrelid='public.transportadoras'::regclass and c.confdeltype='r'
      and c.convalidated and a.attname='transportadora_id' and not a.attnotnull
      and not a.atthasdef) as fk_correcta,
  (select count(*)=5 from pg_trigger where tgenabled in ('O','A') and
    ((tgrelid='public.ventas_realizadas'::regclass and tgname in
      ('asignar_transportadora','proteger_pedido_pago','comprobar_aprobacion_pago','eventos_correo_venta'))
     or (tgrelid='public.transportadoras'::regclass and tgname='cuidar_transportadora'))) as disparadores_activos,
  (select relrowsecurity from pg_class where oid='public.transportadoras'::regclass) as rls_catalogo,
  exists (select from pg_index where indexrelid=to_regclass('public.notificaciones_evento')
    and indisunique and indisvalid) as indice_correo
from resumen;
