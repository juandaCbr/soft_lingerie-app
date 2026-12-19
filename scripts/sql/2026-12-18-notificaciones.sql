-- Fase 1. Cola de correo para el servidor en PostgreSQL con ventas UUID y roles Supabase.
-- Instalación única. Sin eventos ni envíos. Guardar solo datos mínimos y errores catalogados.
begin;

create type public.notificacion_estado as enum
  ('PENDIENTE','PROCESANDO','ENVIADO','REINTENTO','FALLIDO','CANCELADO','REVISION');

create table public.notificacion_tipos (
  id smallint primary key,
  codigo text unique not null,
  nombre text not null,
  descripcion text not null,
  asunto text not null check (asunto !~ '[[:cntrl:]]'),
  plantilla text not null,
  activo boolean not null default true,
  prioridad smallint not null check (prioridad > 0),
  max_intentos smallint not null default 5 check (max_intentos between 1 and 5),
  creado_en timestamptz not null default now()
);

insert into public.notificacion_tipos (id,codigo,nombre,descripcion,asunto,plantilla,prioridad) values
  (1,'COMPRA_CONFIRMADA','Compra confirmada','Primera aprobación','Confirmamos tu pedido','compra_v1',1),
  (2,'DESPACHO_NACIONAL','Despacho nacional','Envío con guía','Tu pedido está en camino','despacho_nacional_v1',2),
  (3,'DESPACHO_LOCAL','Despacho local','Domicilio en Valledupar','Tu pedido está en camino','despacho_local_v1',2),
  (4,'PEDIDO_ENTREGADO','Entrega','Entrega confirmada','Gracias por tu compra','entrega_v1',3);

create table public.notificaciones_cola (
  id bigint generated always as identity primary key,
  venta_id uuid references public.ventas_realizadas(id) on delete set null,
  tipo_id smallint not null references public.notificacion_tipos(id),
  destinatario text not null check (btrim(destinatario) <> '' and destinatario !~ '[[:cntrl:]]'),
  datos jsonb not null check (jsonb_typeof(datos) = 'object'),
  estado public.notificacion_estado not null default 'PENDIENTE',
  intentos smallint not null default 0 check (intentos >= 0),
  proximo_intento timestamptz not null default now(),
  bloqueo_id uuid,
  bloqueado_hasta timestamptz,
  ultimo_error text,
  mensaje_id text,
  creado_en timestamptz not null default now(),
  enviado_en timestamptz,
  check ((estado = 'PROCESANDO') = (bloqueo_id is not null)),
  check ((estado = 'PROCESANDO') = (bloqueado_hasta is not null)),
  check ((estado = 'ENVIADO') = (enviado_en is not null))
);

-- Los identificadores de las semillas son estables. Ambos despachos comparten evento.
create unique index notificaciones_evento on public.notificaciones_cola
  (venta_id, (case when tipo_id = 3 then 2 else tipo_id end));
create index notificaciones_pendientes on public.notificaciones_cola(proximo_intento)
  where estado in ('PENDIENTE','REINTENTO');
create index notificaciones_bloqueos on public.notificaciones_cola(bloqueado_hasta)
  where estado = 'PROCESANDO';
create index notificaciones_consumo on public.notificaciones_cola(enviado_en)
  where enviado_en is not null;

alter table public.notificacion_tipos enable row level security;
alter table public.notificaciones_cola enable row level security;
revoke all on public.notificacion_tipos, public.notificaciones_cola from public, anon, authenticated, service_role;
grant select on public.notificacion_tipos, public.notificaciones_cola to service_role;

create function public.encolar_notificacion(p_venta uuid, p_codigo text, p_destinatario text, p_datos jsonb)
returns bigint language sql security definer set search_path = pg_catalog as $$
  insert into public.notificaciones_cola(venta_id,tipo_id,destinatario,datos)
  select p_venta,id,p_destinatario,p_datos from public.notificacion_tipos
  where codigo = p_codigo and activo and p_venta is not null
  on conflict do nothing returning id;
$$;

-- El worker comprueba la cuota antes de cada reserva. Una reserva por llamada.
create function public.reservar_notificacion()
returns setof public.notificaciones_cola language plpgsql security definer set search_path = pg_catalog as $$
begin
  -- Al vencer no sabemos si SMTP aceptó el mensaje. Nunca reenviarlo automáticamente.
  update public.notificaciones_cola set estado='REVISION', ultimo_error='BLOQUEO_VENCIDO',
    bloqueo_id=null, bloqueado_hasta=null
  where estado='PROCESANDO' and bloqueado_hasta <= statement_timestamp();

  update public.notificaciones_cola set estado='CANCELADO', ultimo_error='VENTA_ELIMINADA'
  where venta_id is null and estado in ('PENDIENTE','REINTENTO');

  return query
  with candidato as (
    select c.id from public.notificaciones_cola c
    join public.notificacion_tipos t on t.id=c.tipo_id
    where c.estado in ('PENDIENTE','REINTENTO') and c.venta_id is not null
      and c.proximo_intento <= statement_timestamp() and t.activo
      and not exists (
        select 1 from public.notificaciones_cola anterior
        where anterior.venta_id=c.venta_id and anterior.id<c.id
          and anterior.estado not in ('ENVIADO','CANCELADO','FALLIDO')
      )
    order by t.prioridad,c.proximo_intento,c.id
    limit 1 for update of c skip locked
  )
  update public.notificaciones_cola c set estado='PROCESANDO', bloqueo_id=gen_random_uuid(),
    bloqueado_hasta=clock_timestamp()+interval '2 minutes', intentos=intentos+1
  from candidato where c.id=candidato.id returning c.*;
end;
$$;

create function public.finalizar_notificacion(p_id bigint, p_bloqueo uuid, p_resultado text, p_mensaje text default null)
returns boolean language plpgsql security definer set search_path = pg_catalog as $$
begin
  if p_resultado is null or p_resultado not in ('ENVIADO','TEMPORAL','PERMANENTE','INCIERTO') then
    raise exception 'Resultado de correo inválido';
  end if;
  update public.notificaciones_cola c set
    estado = (case
      when p_resultado='ENVIADO' then 'ENVIADO'
      when p_resultado='INCIERTO' then 'REVISION'
      when p_resultado='TEMPORAL' and c.intentos<t.max_intentos then 'REINTENTO'
      else 'FALLIDO' end)::public.notificacion_estado,
    proximo_intento = case when p_resultado='TEMPORAL' and c.intentos<t.max_intentos
      then clock_timestamp() + (array[1,5,15,60])[c.intentos]*interval '1 minute'
      else c.proximo_intento end,
    ultimo_error = case when p_resultado<>'ENVIADO' then p_resultado end,
    mensaje_id = case when p_resultado='ENVIADO' then p_mensaje end,
    enviado_en = case when p_resultado='ENVIADO' then clock_timestamp() end,
    bloqueo_id=null, bloqueado_hasta=null
  from public.notificacion_tipos t
  where c.id=p_id and c.tipo_id=t.id and c.estado='PROCESANDO'
    and c.bloqueo_id=p_bloqueo and c.bloqueado_hasta>clock_timestamp();
  return found;
end;
$$;

revoke all on function public.encolar_notificacion(uuid,text,text,jsonb), public.reservar_notificacion(),
  public.finalizar_notificacion(bigint,uuid,text,text) from public, anon, authenticated;
grant execute on function public.encolar_notificacion(uuid,text,text,jsonb), public.reservar_notificacion(),
  public.finalizar_notificacion(bigint,uuid,text,text) to service_role;
commit;
