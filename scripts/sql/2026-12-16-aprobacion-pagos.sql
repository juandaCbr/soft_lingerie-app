-- Fase 3. Aprobación del nuevo motor tras el historial de fase 2. Solo servidor.
-- No modifica el flujo de ventas históricas ni descuenta inventario directamente.
begin;

-- Incluso tras un rechazo, un intento impide la aprobación manual. La venta ya está
-- bloqueada por el UPDATE. iniciar_intento_pago toma ese mismo bloqueo antes de insertar.
create function public.validar_aprobacion_pago() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.referencia_pedido is null or new.estado_pago is distinct from 'APROBADO'
     or old.estado_pago is not distinct from new.estado_pago then return new; end if;
  -- La RPC de aprobación se ejecuta como su propietario. El administrador usa service_role.
  if current_user in ('anon','authenticated') then raise exception 'Aprobación reservada al servidor'; end if;
  if current_user = 'service_role' and exists
      (select from public.transacciones_pago where referencia_pedido = old.referencia_pedido) then
    raise exception 'No se permite aprobación manual con historial de pagos';
  end if;
  return new;
end $$;
create trigger comprobar_aprobacion_pago before update of estado_pago on public.ventas_realizadas
  for each row execute function public.validar_aprobacion_pago();

-- No se recibe un estado ni un monto del navegador. El adaptador deberá haber verificado
-- la evidencia, que solo el servidor puede registrar en el historial.
create function public.aprobar_venta_pago(p_intento text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  venta public.ventas_realizadas%rowtype;
  primera boolean;
begin
  select v.* into strict venta from public.ventas_realizadas v
    join public.transacciones_pago t on t.referencia_pedido = v.referencia_pedido
    where t.referencia_intento = p_intento for update of v;
  if venta.estado_pago is null or venta.estado_pago not in ('PENDIENTE','APROBADO')
     or not exists (select from public.transacciones_pago where referencia_intento = p_intento
       and estado = 'APPROVED' and ambiente = 'live' and monto_cop = venta.monto_total and id_externo is not null)
     or exists (select from public.transacciones_pago where referencia_pedido = venta.referencia_pedido and en_revision)
    then raise exception 'Intento no apto para aprobación'; end if;

  primera := venta.estado_pago = 'PENDIENTE';
  if primera then
    update public.ventas_realizadas set estado_pago = 'APROBADO' where id = venta.id;
  end if;
  -- La aprobación queda confirmada aunque falle después el RPC de existencias.
  return jsonb_build_object('ventaId',venta.id::text,'primera',primera,'descontado',venta.stock_descontado is true);
end $$;
revoke execute on function public.validar_aprobacion_pago(), public.aprobar_venta_pago(text) from public, anon, authenticated;
grant execute on function public.aprobar_venta_pago(text) to service_role;
commit;
