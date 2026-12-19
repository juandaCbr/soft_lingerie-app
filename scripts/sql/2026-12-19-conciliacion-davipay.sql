-- Conciliación DaviPay · SC1 y cola instalada. Solo con permiso, respaldo y ventana sin escrituras.
-- No acredita pedidos al instalar. Reservar los IDs históricos incluso después de una sustitución.
begin;
set local lock_timeout='5s';
set local search_path=pg_catalog;
lock table public.transacciones_pago in share row exclusive mode;

create table public.identidades_davipay (
  comercio text not null, externo text not null,
  intento_id bigint not null references public.transacciones_pago(id),
  primary key(comercio,externo)
);
create table public.conciliaciones_davipay (
  intento_id bigint primary key references public.transacciones_pago(id),
  referencia_pago text not null, anterior text not null, definitivo text not null,
  version_previa integer not null, registrado_en timestamptz not null default now(),
  finalizado_en timestamptz, check(anterior<>definitivo)
);
alter table public.identidades_davipay enable row level security;
alter table public.conciliaciones_davipay enable row level security;
revoke all on public.identidades_davipay,public.conciliaciones_davipay from public,anon,authenticated,service_role;
grant select on public.conciliaciones_davipay to service_role;

insert into public.identidades_davipay
select comercio,id_externo,id from public.transacciones_pago
where proveedor='davipay-smart' and ambiente='live' and id_externo is not null;

create function public.reservar_identidad_davipay() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.proveedor='davipay-smart' and new.ambiente='live' and new.id_externo is not null then
    insert into public.identidades_davipay as r values(new.comercio,new.id_externo,new.id)
      on conflict(comercio,externo) do update set intento_id=excluded.intento_id
      where r.intento_id=excluded.intento_id;
    if not found then raise exception 'Identificador reservado por otro intento'; end if;
  end if;
  return new;
end $$;
revoke all on function public.reservar_identidad_davipay() from public,anon,authenticated,service_role;
create trigger reservar_identidad_davipay after insert or update of id_externo on public.transacciones_pago
  for each row execute function public.reservar_identidad_davipay();

-- Solo el operador de servidor tras verificar Apify y confirmar un cobro único.
-- No invocar desde webhooks ni desde el navegador. Versión obligatoria, sin reintento ciego.
create function public.conciliar_davipay(p_id bigint,p_version integer,p_factura text,p_comercio text,
  p_monto numeric,p_ref text,p_anterior text,p_nuevo text) returns integer
language plpgsql security definer set search_path='' as $$
declare
  v public.ventas_realizadas%rowtype;
  t public.transacciones_pago%rowtype;
begin
  select s.* into strict v from public.ventas_realizadas s join public.transacciones_pago i
    on i.referencia_pedido=s.referencia_pedido where i.id=p_id for update of s;
  select * into strict t from public.transacciones_pago where id=p_id for update;
  if (t.version=p_version and t.ambiente='live' and t.metodo='HOSTED' and t.proveedor='davipay-smart'
      and t.comercio=p_comercio and t.referencia_intento=p_factura and t.referencia_pedido=v.referencia_pedido
      and t.estado='PENDING' and t.motivo_pendiente='VERIFICATION_REQUIRED'
      and t.id_externo=p_anterior and p_anterior<>p_nuevo and t.monto_cop=p_monto
      and v.monto_total=p_monto and v.estado_pago='PENDIENTE' and v.stock_descontado is false
      and coalesce(v.estado_logistico,'PREPARANDO')='PREPARANDO' and v.numero_guia is null) is not true
    or exists (select from public.transacciones_pago where referencia_pedido=t.referencia_pedido and id<>t.id)
    then raise exception 'Pedido, versión o intento incompatible'; end if;

  -- No liberar revisiones distintas de la discrepancia exacta que se va a resolver.
  if not exists (select from public.eventos_pago where intento_id=t.id and estado_observado='PENDING'
      and id_externo=p_anterior and revision is null)
    or exists (select from public.eventos_pago where intento_id=t.id and revision is not null
      and (revision='TRANSACTION' and estado_observado='APPROVED' and id_externo=p_nuevo) is not true)
    or (t.en_revision and not exists (select from public.eventos_pago where intento_id=t.id and version=p_version
      and revision='TRANSACTION' and estado_observado='APPROVED' and id_externo=p_nuevo))
    then raise exception 'Historial incompatible'; end if;

  perform 1 from public.verificaciones_davipay where intento_id=t.id order by id for update;
  if (select count(*) from public.verificaciones_davipay where intento_id=t.id)<>2
    or (select count(*) from public.verificaciones_davipay where intento_id=t.id and referencia_pago=p_ref
      and transaccion in (p_anterior,p_nuevo) and estado='revision' and reserva is null and proxima is null)<>2
    or exists (select from public.verificaciones_davipay q join public.transacciones_pago i on i.id=q.intento_id
      where i.id<>t.id and i.comercio=t.comercio and i.ambiente='live'
      and (q.referencia_pago=p_ref or q.transaccion in (p_anterior,p_nuevo)))
    then raise exception 'Avisos incompatibles o activos'; end if;

  insert into public.conciliaciones_davipay(intento_id,referencia_pago,anterior,definitivo,version_previa)
    values(t.id,p_ref,p_anterior,p_nuevo,t.version);
  insert into public.eventos_pago(intento_id,version,estado_observado,id_externo)
    values(t.id,t.version+1,'APPROVED',p_nuevo);
  update public.transacciones_pago set estado='APPROVED',id_externo=p_nuevo,version=t.version+1,
    motivo_pendiente=null,en_revision=false where id=t.id;
  return t.version+1;
end $$;

-- Cerrar la cola solo después de aprobar y descontar. Conservar motivo, consultas y fecha de alerta.
create function public.cerrar_conciliacion_davipay(p_id bigint) returns boolean
language plpgsql security definer set search_path='' as $$
declare c public.conciliaciones_davipay%rowtype; n integer;
begin
  select r.* into strict c from public.conciliaciones_davipay r
    join public.transacciones_pago t on t.id=r.intento_id
    join public.ventas_realizadas v on v.referencia_pedido=t.referencia_pedido
    where r.intento_id=p_id and t.estado='APPROVED' and t.id_externo=r.definitivo and not t.en_revision
      and t.version=r.version_previa+1 and v.estado_pago='APROBADO' and v.stock_descontado is true
    for update of v,t,r;
  if c.finalizado_en is not null then return true; end if;
  update public.verificaciones_davipay set estado='resuelta' where intento_id=p_id
    and referencia_pago=c.referencia_pago and transaccion in (c.anterior,c.definitivo)
    and estado='revision' and reserva is null and proxima is null;
  get diagnostics n=row_count;
  if n<>2 or (select count(*) from public.verificaciones_davipay where intento_id=p_id)<>2
    then raise exception 'Cola modificada, revisar sin repetir el pago'; end if;
  update public.conciliaciones_davipay set finalizado_en=now() where intento_id=p_id;
  return true;
end $$;
revoke all on function public.conciliar_davipay(bigint,integer,text,text,numeric,text,text,text),
  public.cerrar_conciliacion_davipay(bigint) from public,anon,authenticated;
grant execute on function public.conciliar_davipay(bigint,integer,text,text,numeric,text,text,text),
  public.cerrar_conciliacion_davipay(bigint) to service_role;
commit;
