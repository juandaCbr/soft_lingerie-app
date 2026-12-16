-- Fase 2. Reversión exclusiva para una instalación sin uso. Requiere el esquema de historial.
-- Ante cualquier referencia nueva o intento, preservar los datos y detener la reversión.
begin;
lock table public.ventas_realizadas, public.transacciones_pago, public.eventos_pago in access exclusive mode;
do $$
begin
  if exists (select from public.ventas_realizadas where referencia_pedido is not null)
     or exists (select from public.transacciones_pago) or exists (select from public.eventos_pago) then
    raise exception 'Reversión bloqueada para preservar referencias e historial';
  end if;
end $$;
drop trigger proteger_pedido_pago on public.ventas_realizadas;
drop function public.proteger_pedido_pago();
drop function public.iniciar_intento_pago(text,text,text,text,text,text,numeric);
drop function public.registrar_evento_pago(text,integer,text,text,text,text);
drop table public.eventos_pago;
drop table public.transacciones_pago;
drop domain public.estado_intento_pago;
alter table public.ventas_realizadas drop column referencia_pedido;
commit;
