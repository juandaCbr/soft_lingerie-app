-- Fase 2. Persistencia de intentos y eventos en PostgreSQL para el servidor.
-- Requiere ventas_realizadas y roles de Supabase. Sin cobros, stock ni reconstrucción histórica.
begin;

-- NULL conserva pedidos anteriores y permite seguir insertando desde el checkout vigente.
alter table public.ventas_realizadas add column referencia_pedido text
  check (length(btrim(referencia_pedido)) > 0 and length(referencia_pedido) <= 128);
create unique index ventas_referencia_pedido on public.ventas_realizadas(referencia_pedido);

create domain public.estado_intento_pago as text check (value in
  ('CREATED','ACTION_REQUIRED','PENDING','APPROVED','DECLINED','FAILED','CANCELLED','EXPIRED','REFUNDED','REVERSED'));

create table public.transacciones_pago (
  id bigint generated always as identity primary key,
  referencia_pedido text not null references public.ventas_realizadas(referencia_pedido) on delete restrict,
  referencia_intento text not null unique check (length(btrim(referencia_intento)) > 0 and length(referencia_intento) <= 128),
  proveedor text not null check (length(btrim(proveedor)) > 0 and length(proveedor) <= 64),
  comercio text not null check (length(btrim(comercio)) > 0 and length(comercio) <= 128),
  ambiente text not null check (ambiente in ('test','live')),
  metodo text not null check (metodo in ('CARD','PSE','DAVIPLATA','BRE_B')),
  -- numeric sin escala fija evita que PostgreSQL redondee fracciones antes del CHECK.
  monto_cop numeric not null check (monto_cop between 1 and 9007199254740991 and monto_cop = trunc(monto_cop)),
  id_externo text check (length(btrim(id_externo)) > 0 and length(id_externo) <= 128),
  estado public.estado_intento_pago not null default 'CREATED',
  motivo_pendiente text check (motivo_pendiente in ('PROCESSING','VERIFICATION_REQUIRED')),
  en_revision boolean not null default false,
  version integer not null default 1,
  creado_en timestamptz not null default clock_timestamp(),
  check ((estado = 'PENDING') = (motivo_pendiente is not null)),
  check (estado <> 'APPROVED' or id_externo is not null)
);
create index pagos_por_pedido on public.transacciones_pago(referencia_pedido);
create unique index pagos_id_externo on public.transacciones_pago(proveedor, comercio, ambiente, id_externo)
  where id_externo is not null;
-- Segunda barrera si dos solicitudes intentan crear cobros al mismo tiempo.
create unique index pagos_activo on public.transacciones_pago(referencia_pedido)
  where estado in ('CREATED','PENDING','ACTION_REQUIRED');
create unique index pagos_aprobado on public.transacciones_pago(referencia_pedido) where estado = 'APPROVED';

-- Solo datos normalizados. Sin campos libres para respuestas, tokens ni datos de contacto.
create table public.eventos_pago (
  intento_id bigint not null references public.transacciones_pago(id) on delete restrict,
  version integer not null,
  registrado_en timestamptz not null default clock_timestamp(),
  estado_observado public.estado_intento_pago not null,
  id_externo text check (length(btrim(id_externo)) > 0 and length(id_externo) <= 128),
  motivo_pendiente text check (motivo_pendiente in ('PROCESSING','VERIFICATION_REQUIRED')),
  revision text check (revision in ('ACCOUNT','REFERENCE','AMOUNT','TRANSACTION','CONFLICT','DUPLICATE')),
  primary key (intento_id, version)
);
alter table public.transacciones_pago enable row level security;
alter table public.eventos_pago enable row level security;
revoke all on public.transacciones_pago, public.eventos_pago from public, anon, authenticated, service_role;
grant select on public.transacciones_pago, public.eventos_pago to service_role;

-- Mantener disponibles el seguimiento logístico y el descuento de stock del pedido aprobado.
create function public.proteger_pedido_pago() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.referencia_pedido is null then return new; end if;
  if new.referencia_pedido is distinct from old.referencia_pedido then
    raise exception 'La referencia del pedido es permanente';
  end if;
  if old.stock_descontado is true and new.stock_descontado is not true then
    raise exception 'No se puede reabrir un descuento de inventario';
  end if;
  if exists (select from public.transacciones_pago where referencia_pedido = old.referencia_pedido
             and (en_revision or estado in ('CREATED','PENDING','ACTION_REQUIRED','APPROVED'))) then
    if (to_jsonb(new) - array['estado_logistico','numero_guia','empresa_envio','stock_descontado','estado_pago','updated_at'])
       is distinct from
       (to_jsonb(old) - array['estado_logistico','numero_guia','empresa_envio','stock_descontado','estado_pago','updated_at']) then
      raise exception 'Pedido protegido por un pago';
    end if;
    if (new.estado_pago is distinct from old.estado_pago or new.stock_descontado is distinct from old.stock_descontado)
       and not (new.estado_pago is not distinct from 'APROBADO' and exists (
         select from public.transacciones_pago where referencia_pedido = old.referencia_pedido
           and estado = 'APPROVED' and ambiente = 'live'
       ) and not exists (select from public.transacciones_pago where referencia_pedido = old.referencia_pedido and en_revision))
    then raise exception 'Pago sin confirmar o en revisión'; end if;
  end if;
  return new;
end $$;
create trigger proteger_pedido_pago before update on public.ventas_realizadas
  for each row execute function public.proteger_pedido_pago();

-- El servidor inicia el cobro externo solo después de crear el intento con éxito.
create function public.iniciar_intento_pago(p_pedido text, p_intento text, p_proveedor text,
  p_comercio text, p_ambiente text, p_metodo text, p_monto numeric)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  nuevo_id bigint;
begin
  perform 1 from public.ventas_realizadas where referencia_pedido = p_pedido
    and estado_pago = 'PENDIENTE' and monto_total = p_monto for update;
  if not found then raise exception 'Pedido o importe no disponible'; end if;
  if exists (select from public.transacciones_pago where referencia_pedido = p_pedido
      and (en_revision or ambiente <> p_ambiente or estado not in ('DECLINED','FAILED','CANCELLED','EXPIRED'))) then
    raise exception 'Pedido no admite otro intento';
  end if;
  insert into public.transacciones_pago(referencia_pedido, referencia_intento, proveedor, comercio, ambiente, metodo, monto_cop)
    values (p_pedido, p_intento, p_proveedor, p_comercio, p_ambiente, p_metodo, p_monto) returning id into nuevo_id;
  insert into public.eventos_pago(intento_id, version, estado_observado) values (nuevo_id, 1, 'CREATED');
  return nuevo_id;
end $$;

-- El servidor contrasta primero la evidencia con evaluateObservation. Si la versión cambió,
-- debe releer y volver a evaluar la observación, nunca repetir la solicitud de cobro.
create function public.registrar_evento_pago(p_intento text, p_version integer, p_estado text,
  p_externo text, p_motivo text, p_revision text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  t public.transacciones_pago%rowtype;
  conflicto text := p_revision;
  externo text;
begin
  select * into strict t from public.transacciones_pago where referencia_intento = p_intento;
  -- Mismo orden de bloqueo en todas las escrituras, incluso para avisos de intentos anteriores.
  perform 1 from public.ventas_realizadas where referencia_pedido = t.referencia_pedido for update;
  select * into strict t from public.transacciones_pago where referencia_intento = p_intento for update;
  if p_version is distinct from t.version then raise exception 'Versión desactualizada'; end if;
  externo := coalesce(p_externo,t.id_externo);
  if p_estado = 'APPROVED' and p_externo is null and conflicto is null then
    raise exception 'Aprobación sin ID externo';
  end if;
  if p_estado = 'APPROVED' and p_externo is not null and exists (select from public.transacciones_pago
      where referencia_pedido = t.referencia_pedido and estado = 'APPROVED'
        and (proveedor, comercio, ambiente, id_externo) is distinct from
            (t.proveedor, t.comercio, t.ambiente, p_externo)) then
    conflicto := 'DUPLICATE';
  elsif p_externo is not null and exists (select from public.transacciones_pago
      where proveedor = t.proveedor and comercio = t.comercio and ambiente = t.ambiente
        and id_externo = p_externo and id <> t.id) then
    conflicto := coalesce(conflicto,'TRANSACTION');
  elsif t.id_externo is not null and t.id_externo is distinct from p_externo then
    conflicto := coalesce(conflicto,'TRANSACTION');
  elsif (t.estado not in ('CREATED','PENDING','ACTION_REQUIRED') and t.estado <> p_estado)
        or p_estado in ('CREATED','REFUNDED','REVERSED') then
    conflicto := coalesce(conflicto,'CONFLICT');
  end if;

  -- Las consultas repetidas sin novedades no aumentan el historial.
  if conflicto is null and t.estado = p_estado and t.id_externo is not distinct from externo
      and t.motivo_pendiente is not distinct from p_motivo then return t.version; end if;
  if conflicto is not null and exists (select from public.eventos_pago where intento_id = t.id
      and revision = conflicto and estado_observado = p_estado and id_externo is not distinct from p_externo)
    then return t.version; end if;

  insert into public.eventos_pago(intento_id, version, estado_observado, id_externo, motivo_pendiente, revision)
    values (t.id, t.version + 1, p_estado, p_externo, p_motivo, conflicto);
  if conflicto is null then
    update public.transacciones_pago set estado = p_estado, id_externo = externo,
      motivo_pendiente = p_motivo, version = version + 1 where id = t.id;
  else
    -- Preservar el resultado original y guardar por separado la evidencia del otro cobro.
    update public.transacciones_pago set en_revision = true, version = version + 1 where id = t.id;
  end if;
  return t.version + 1;
end $$;

revoke execute on function public.proteger_pedido_pago(),
  public.iniciar_intento_pago(text,text,text,text,text,text,numeric),
  public.registrar_evento_pago(text,integer,text,text,text,text) from public, anon, authenticated;
grant execute on function public.iniciar_intento_pago(text,text,text,text,text,text,numeric),
  public.registrar_evento_pago(text,integer,text,text,text,text) to service_role;
commit;
