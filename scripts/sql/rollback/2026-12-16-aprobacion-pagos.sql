-- Fase 3. Desinstalar antes de revertir fase 2, únicamente si no hay referencias del nuevo motor.
begin;
lock table public.ventas_realizadas in access exclusive mode;
do $$
begin
  if exists (select from public.ventas_realizadas where referencia_pedido is not null) then
    raise exception 'Hay pedidos del nuevo motor. Conservar la protección de pagos';
  end if;
end $$;
drop trigger comprobar_aprobacion_pago on public.ventas_realizadas;
drop function public.validar_aprobacion_pago();
drop function public.aprobar_venta_pago(text);
commit;
