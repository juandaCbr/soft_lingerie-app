-- SC1. Cola de verificación para Smart Checkout sobre el historial SC1 de Supabase.
-- Instalar una vez antes de activar el proceso PM2. Solo servidor. No guardar el aviso crudo.
begin;
set local lock_timeout = '5s';

create table public.verificaciones_davipay (
  id uuid primary key default gen_random_uuid(),
  intento_id bigint not null references public.transacciones_pago(id),
  referencia_pago text not null check (referencia_pago ~ '^[1-9][0-9]{0,15}$'),
  transaccion text not null check (transaccion ~ '^[A-Za-z0-9_-]{1,128}$'),
  estado text not null default 'pendiente' check (estado in ('pendiente','resuelta','revision')),
  inicio timestamptz not null default now(),
  proxima timestamptz default now() + interval '10 seconds',
  reserva uuid,
  vence timestamptz,
  consultas smallint not null default 0 check (consultas between 0 and 4),
  motivo text check (motivo ~ '^[a-z_]{1,32}$'),
  avisada timestamptz,
  unique (intento_id, referencia_pago, transaccion)
);
alter table public.verificaciones_davipay enable row level security;
revoke all on public.verificaciones_davipay from public, anon, authenticated, service_role;
grant select on public.verificaciones_davipay to service_role;
create index verificaciones_davipay_turno on public.verificaciones_davipay(proxima)
  where proxima is not null;

-- La firma no incluye la factura. Validar la asociación local antes de encolar
-- y contrastarla otra vez contra el detalle independiente antes de afectar una venta.
create function public.encolar_davipay(p_factura text,p_ref text,p_tx text,p_monto numeric,
  p_comercio text,p_ambiente text) returns boolean language plpgsql security definer set search_path='' as $$
declare intento bigint;
begin
  select id into intento from public.transacciones_pago
    where referencia_intento=p_factura and proveedor='davipay-smart' and metodo='HOSTED'
      and comercio=p_comercio and ambiente=p_ambiente and monto_cop=p_monto;
  if intento is null then return false; end if;
  -- Un duplicado no aplaza el trabajo ni invalida una reserva. Un aviso tardío
  -- permite volver a consultar un caso que quedó sin resolver tras los cuatro turnos.
  insert into public.verificaciones_davipay as q (intento_id,referencia_pago,transaccion)
    values(intento,p_ref,p_tx)
    on conflict (intento_id,referencia_pago,transaccion) do update
      set estado='pendiente',inicio=now(),proxima=now()+interval '10 seconds',
          consultas=0,motivo=null,avisada=null,reserva=null,vence=null
      where q.estado='revision';
  return true;
end $$;

-- La reserva expira tras una caída. El contador solo avanza al concluir la consulta.
create function public.reservar_davipay(p_comercio text,p_ambiente text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare trabajo jsonb;
begin
  with elegido as (
    select q.id,t.referencia_intento,t.monto_cop
    from public.verificaciones_davipay q join public.transacciones_pago t on t.id=q.intento_id
    where t.comercio=p_comercio and t.ambiente=p_ambiente and t.proveedor='davipay-smart'
      and q.proxima<=now() and (q.vence is null or q.vence<=now())
    order by q.proxima,q.id limit 1 for update of q skip locked
  )
  update public.verificaciones_davipay q
    set reserva=gen_random_uuid(),vence=now()+interval '90 seconds'
    from elegido e where q.id=e.id
    returning jsonb_build_object('id',q.id,'lease',q.reserva,'alert',q.estado='revision',
      'invoice',e.referencia_intento,'paymentRef',q.referencia_pago,'tx',q.transaccion,
      'amount',e.monto_cop,'reason',q.motivo) into trabajo;
  return trabajo;
end $$;

-- Una reserva antigua nunca puede cerrar trabajo retomado por otro proceso.
-- La revisión vive en la cola. No bloquear una aprobación posterior con en_revision.
create function public.finalizar_davipay(p_id uuid,p_reserva uuid,p_resultado text,p_motivo text)
returns text language plpgsql security definer set search_path='' as $$
declare q public.verificaciones_davipay%rowtype;
begin
  select * into q from public.verificaciones_davipay
    where id=p_id and reserva=p_reserva and vence>now() for update;
  if not found then return 'caducada'; end if;
  if q.estado='revision' and p_resultado in ('avisada','sin_aviso') then
    if p_resultado='avisada' then
      q.avisada:=now(); q.proxima:=null;
    else
      q.proxima:=now()+interval '5 minutes';
    end if;
  elsif q.estado='pendiente' and p_resultado in ('resuelta','reintentar') then
    q.consultas:=q.consultas+1;
    q.motivo:=p_motivo;
    if p_resultado='resuelta' then
      q.estado:='resuelta'; q.proxima:=null;
    elsif q.consultas>=4 then
      q.estado:='revision'; q.proxima:=now();
    else
      q.proxima:=greatest(now()+interval '1 second',
        q.inicio + make_interval(secs => (array[30,60,120])[q.consultas]));
    end if;
  else
    raise exception 'Resultado de verificación incompatible';
  end if;
  update public.verificaciones_davipay set estado=q.estado,consultas=q.consultas,
    proxima=q.proxima,motivo=q.motivo,avisada=q.avisada,reserva=null,vence=null where id=q.id;
  return q.estado;
end $$;

revoke execute on function public.encolar_davipay(text,text,text,numeric,text,text),
  public.reservar_davipay(text,text),public.finalizar_davipay(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.encolar_davipay(text,text,text,numeric,text,text),
  public.reservar_davipay(text,text),public.finalizar_davipay(uuid,uuid,text,text) to service_role;
notify pgrst, 'reload schema';
commit;
