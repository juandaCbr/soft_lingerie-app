-- Fase 5. Administración privada sobre la cola de fase 1. Preparar localmente, sin activar SMTP.
begin;

-- Solo una reactivación manual por evento. Conservar intentos y bloquear entregas inciertas.
alter table public.notificaciones_cola add column reactivado_en timestamptz;
grant update (activo, asunto, prioridad, max_intentos) on public.notificacion_tipos to service_role;

create function public.reintentar_correo(p_id bigint)
returns boolean language plpgsql security definer set search_path = pg_catalog as $$
begin
  update public.notificaciones_cola c
  set estado='REINTENTO', proximo_intento=now(), reactivado_en=now()
  where c.id=p_id and c.estado='FALLIDO' and c.venta_id is not null
    and c.reactivado_en is null and c.enviado_en is null
    and exists (select from public.notificacion_tipos t where t.id=c.tipo_id and t.activo)
    and not exists (select from public.notificaciones_cola posterior
      where posterior.venta_id=c.venta_id and posterior.id>c.id
        and posterior.estado in ('ENVIADO','PROCESANDO','REVISION'));
  return found;
end;
$$;

-- Las pruebas no tocan pedidos. Registrar únicamente la hora, incluso si SMTP queda incierto.
create table public.notificaciones_pruebas (reservada_en timestamptz primary key default clock_timestamp());
alter table public.notificaciones_pruebas enable row level security;
revoke all on public.notificaciones_pruebas from public, anon, authenticated, service_role;

create function public.consumo_correo()
returns integer language sql stable security definer set search_path = pg_catalog as $$
  select ((select count(*) from public.notificaciones_cola where enviado_en >= now()-interval '24 hours')
    + (select count(*) from public.notificaciones_pruebas where reservada_en >= now()-interval '24 hours'))::integer;
$$;

create function public.reservar_prueba_correo(p_limite integer)
returns boolean language plpgsql security definer set search_path = pg_catalog as $$
begin
  -- Serializar clics de administradores distintos. En modo prueba el worker está detenido.
  perform pg_advisory_xact_lock(5192417);
  if p_limite is null or p_limite not between 1 and 80 or public.consumo_correo() >= p_limite
     or exists (select from public.notificaciones_pruebas where reservada_en >= now()-interval '1 minute')
    then return false;
  end if;
  insert into public.notificaciones_pruebas default values;
  return true;
end;
$$;

revoke all on function public.reintentar_correo(bigint), public.consumo_correo(),
  public.reservar_prueba_correo(integer) from public, anon, authenticated;
grant execute on function public.reintentar_correo(bigint), public.consumo_correo(),
  public.reservar_prueba_correo(integer) to service_role;
commit;
