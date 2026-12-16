-- Fase 13. Reversión local antes de usar el motor. Requiere historial sin intentos ni referencias.
-- No ejecutar con consumidores activos. Restaurar el permiso anterior elimina el control de versión.
begin;
lock table public.ventas_realizadas, public.transacciones_pago, public.eventos_pago in access exclusive mode;
do $$
begin
  if exists (select from public.ventas_realizadas where referencia_pedido is not null)
     or exists (select from public.transacciones_pago) or exists (select from public.eventos_pago) then
    raise exception 'Reversión bloqueada para preservar referencias e historial';
  end if;
end $$;
drop function public.iniciar_intento_pago_verificado(text,text,text,text,text,text,numeric,jsonb);
grant execute on function public.iniciar_intento_pago(text,text,text,text,text,text,numeric) to service_role;
commit;
