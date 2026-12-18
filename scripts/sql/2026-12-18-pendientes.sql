-- Posmigración DaviPay. Limpieza administrativa en PostgreSQL con service_role.
-- Aplicar antes del despliegue, previa autorización. Preservar intentos, estados e inventario.
begin;
alter table public.ventas_realizadas add column if not exists archivado_admin_en timestamptz;

-- Mantener las validaciones de SC1 y excluir solo la nueva fecha de la comparación de datos comerciales.
create or replace function public.proteger_pedido_pago() returns trigger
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
    if (to_jsonb(new) - array['estado_logistico','numero_guia','empresa_envio','stock_descontado','estado_pago','updated_at','archivado_admin_en'])
       is distinct from
       (to_jsonb(old) - array['estado_logistico','numero_guia','empresa_envio','stock_descontado','estado_pago','updated_at','archivado_admin_en']) then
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

create or replace function public.limpiar_pedido_pendiente(p_id public.ventas_realizadas.id%type)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  pedido public.ventas_realizadas%rowtype;
begin
  -- Serializar con la aprobación y con la FK que protege cada nuevo intento.
  select * into pedido from public.ventas_realizadas where id = p_id for update;
  if not found or pedido.estado_pago is distinct from 'PENDIENTE'
     or pedido.archivado_admin_en is not null or pedido.stock_descontado is true then
    return 'conflicto';
  end if;

  if exists (select from public.transacciones_pago where referencia_pedido = pedido.referencia_pedido) then
    update public.ventas_realizadas set archivado_admin_en = now() where id = p_id;
    return 'archivado';
  end if;
  delete from public.ventas_realizadas where id = p_id;
  return 'eliminado';
end;
$$;
revoke all on function public.limpiar_pedido_pendiente(public.ventas_realizadas.id%type)
  from public, anon, authenticated;
grant execute on function public.limpiar_pedido_pendiente(public.ventas_realizadas.id%type) to service_role;
commit;
