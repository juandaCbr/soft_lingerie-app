-- Fase 7.2 · Catálogo y conciliación en PostgreSQL. Requiere pendientes y correo instalados.
-- Solo con autorización específica, respaldo y ventana sin escrituras. No repetir.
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

do $$
begin
  if not exists (select from information_schema.columns where table_schema='public'
    and table_name='ventas_realizadas' and column_name='empresa_envio' and column_default is null)
  then raise exception 'Revisar valor predeterminado de empresa_envio'; end if;
end $$;

create table public.transportadoras (
  id integer generated always as identity (start with 1) primary key check (id>=0),
  nombre text not null unique check (nombre=btrim(nombre) and nombre ~ '[^[:space:]]'
    and nombre !~ '[[:cntrl:]]' and length(nombre)<=100),
  url_rastreo text check (length(url_rastreo)<=2048 and
    url_rastreo ~ '^https://([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}(/[[:graph:]]*)?$'
    and strpos(url_rastreo,chr(92))=0),
  activa boolean not null default true,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  check ((id=0 and nombre='Domicilio Local' and activa and url_rastreo is null)
    or (id>0 and lower(nombre) not in ('domicilio local','otro','envia')))
);
create unique index transportadoras_nombre on public.transportadoras(lower(nombre));
alter table public.transportadoras enable row level security;
revoke all on public.transportadoras from public,anon,authenticated,service_role;
revoke all on sequence public.transportadoras_id_seq from public,anon,authenticated,service_role;
grant select, insert(nombre,url_rastreo,activa), update(nombre,url_rastreo,activa)
  on public.transportadoras to service_role;

-- Conservar el nombre que reconoce la web anterior durante la transición.
insert into public.transportadoras(id,nombre) overriding system value values (0,'Domicilio Local');
insert into public.transportadoras(nombre,url_rastreo) values
  ('Interrapidisimo','https://interrapidisimo.com/sigue-tu-envio/'),
  ('Servientrega','https://www.servientrega.com/'),
  ('Envía','https://envia.co/'),
  ('Coordinadora','https://coordinadora.com/rastreo/rastreo-de-guia/');

create function public.cuidar_transportadora() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' then
    if old.id=0 then raise exception 'Domicilio Local es permanente'; end if;
    return old;
  end if;
  if new.id<>old.id or new.creado_en is distinct from old.creado_en then
    raise exception 'Identidad inmutable';
  end if;
  new.actualizado_en := clock_timestamp();
  return new;
end $$;
revoke all on function public.cuidar_transportadora() from public,anon,authenticated;
create trigger cuidar_transportadora before update or delete on public.transportadoras
  for each row execute function public.cuidar_transportadora();

alter table public.ventas_realizadas add column transportadora_id integer
  references public.transportadoras(id) on delete restrict;
create index ventas_transportadora on public.ventas_realizadas(transportadora_id);
-- Modificar exclusivamente las dos listas de exclusión de la versión de pendientes.
do $$
declare
  original text := pg_get_functiondef('public.proteger_pedido_pago()'::regprocedure);
  previo text := $a$'updated_at','archivado_admin_en']$a$;
  nuevo text := $a$'updated_at','archivado_admin_en','transportadora_id']$a$;
begin
  if not exists (select from pg_trigger where tgrelid='public.ventas_realizadas'::regclass
      and tgfoid='public.proteger_pedido_pago()'::regprocedure and tgenabled in ('O','A'))
    or (length(original)-length(replace(original,previo,''))) <> 2*length(previo)
    or strpos(original,nuevo)>0 then
    raise exception 'Versión inesperada de protección de pagos';
  end if;
  execute replace(original,previo,nuevo);
end $$;

-- Solo los despachos confirmados. Los pendientes conservan el texto sin asignar FK.
update public.ventas_realizadas v set transportadora_id=t.id
from public.transportadoras t
where v.estado_logistico in ('ENVIADO','ENTREGADO') and v.estado_pago='APROBADO'
  and t.nombre=case when v.empresa_envio='Envia' then 'Envía' else v.empresa_envio end;

do $$
begin
  if exists (
    select from public.ventas_realizadas v left join public.transportadoras t on t.id=v.transportadora_id
    where (case when v.estado_logistico='PREPARANDO' then
      v.transportadora_id is null and v.numero_guia is null and
      (v.empresa_envio is null or (v.empresa_envio='Interrapidisimo' and v.estado_pago='PENDIENTE'))
    else v.estado_logistico in ('ENVIADO','ENTREGADO') and v.estado_pago='APROBADO'
      and t.id is not null and t.nombre=case when v.empresa_envio='Envia' then 'Envía' else v.empresa_envio end
      and btrim(v.ciudad)<>'' and (lower(btrim(v.ciudad))='valledupar')=(t.id=0)
      and v.numero_guia ~ '[^[:space:]]' and (v.numero_guia ~* '^[[:space:]]*DOMICILIO-')=(t.id=0)
    end) is not true
  ) then raise exception 'Hay pedidos ambiguos o sin conciliar. Repetir diagnóstico'; end if;
end $$;

-- Puente para el panel anterior. No reescribir ventas en actualizaciones ajenas al despacho.
create function public.sincronizar_transportadora() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  elegida public.transportadoras%rowtype;
  por_nombre boolean := new.transportadora_id is null;
begin
  if tg_op='UPDATE' then
    if new.transportadora_id is not distinct from old.transportadora_id
      and new.empresa_envio is not distinct from old.empresa_envio
      and new.numero_guia is not distinct from old.numero_guia
      and new.ciudad is not distinct from old.ciudad
      and (new.estado_logistico is not distinct from old.estado_logistico
        or (old.estado_logistico='ENVIADO' and new.estado_logistico='ENTREGADO')) then
      return new;
    end if;
    por_nombre := por_nombre or (new.transportadora_id is not distinct from old.transportadora_id
      and new.empresa_envio is distinct from old.empresa_envio);
  end if;
  if new.estado_logistico is null or new.estado_logistico not in ('ENVIADO','ENTREGADO') then
    if new.transportadora_id is not null or new.numero_guia is not null or new.empresa_envio is not null then
      raise exception 'Asignación fuera del despacho';
    end if;
    return new;
  end if;
  select * into elegida from public.transportadoras where activa and
    case when por_nombre then nombre=case when new.empresa_envio='Envia' then 'Envía' else new.empresa_envio end
         else id=new.transportadora_id end for share;
  if not found or new.estado_pago is distinct from 'APROBADO'
    or nullif(btrim(new.ciudad),'') is null
    or (lower(btrim(new.ciudad))='valledupar')<>(elegida.id=0)
    or coalesce(new.numero_guia,'') !~ '[^[:space:]]'
    or (new.numero_guia ~* '^[[:space:]]*DOMICILIO-')<>(elegida.id=0) then
    raise exception 'Despacho incompatible con el catálogo';
  end if;
  new.transportadora_id := elegida.id;
  new.empresa_envio := elegida.nombre;
  return new;
end $$;
revoke all on function public.sincronizar_transportadora() from public,anon,authenticated,service_role;
create trigger asignar_transportadora before insert or update of transportadora_id,empresa_envio,
  numero_guia,estado_logistico,ciudad on public.ventas_realizadas
  for each row execute function public.sincronizar_transportadora();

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
