-- Fase 7.1 · Distribución histórica en PostgreSQL/Supabase. Solo lectura y conteos agregados.
-- 2. Solo si existen las columnas históricas y filtro_actual=f para ventas.
-- Lista cerrada para impedir que texto libre o guías aparezcan en resultados.
with datos as (
  select estado_logistico, estado_pago, empresa_envio as original,
    translate(lower(regexp_replace(empresa_envio,'[[:space:]]','','g')),'íÍ','ii') as clave,
    case when ciudad is null or btrim(ciudad)='' then 'sin ciudad'
         when lower(btrim(ciudad))='valledupar' then 'local' else 'otra' end as zona,
    case when numero_guia is null then 'nula'
         when numero_guia ~ '^[[:space:]]*$' then 'vacía'
         when numero_guia ~* '^[[:space:]]*DOMICILIO-' then 'interna'
         else 'presente' end as guia
  from public.ventas_realizadas
), grupos as (
  select estado_logistico, estado_pago, zona, guia,
    case when original is null then 'NULL' when clave='' then 'vacía'
         when clave in ('interrapidisimo','servientrega','envia','coordinadora','domiciliolocal','otro')
           then clave else 'desconocida' end as grupo,
    case when original in ('Interrapidisimo','Servientrega','Envía','Envia','Coordinadora',
        'Domicilio Local','Otro') then original
         when clave<>'' then 'revisar' end as variante, original
  from datos
)
select grupo,variante,estado_logistico,estado_pago,zona,guia,count(*) as ventas,
  count(distinct original) as grafias_en_grupo, sum(count(*)) over () as total_general
from grupos group by 1,2,3,4,5,6 order by 1,2,3,4,5,6;
