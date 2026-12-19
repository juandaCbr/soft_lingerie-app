-- Conciliación DaviPay · Reversión de SC1 solo con permiso. No deshacer ventas ni borrar evidencia.
-- Sin uso se retiran las estructuras. Con uso se bloquean nuevas conciliaciones y se mantienen reservas y cierre.
begin;
set local lock_timeout='5s';
set local search_path=pg_catalog;
lock table public.transacciones_pago,public.conciliaciones_davipay in access exclusive mode;
revoke execute on function public.conciliar_davipay(bigint,integer,text,text,numeric,text,text,text) from service_role;
do $$
begin
  if exists (select from public.conciliaciones_davipay) then
    raise notice 'Conciliación deshabilitada. Se conservan el historial, la unicidad y el cierre.';
  else
    drop function public.conciliar_davipay(bigint,integer,text,text,numeric,text,text,text);
    drop function public.cerrar_conciliacion_davipay(bigint);
    drop trigger reservar_identidad_davipay on public.transacciones_pago;
    drop function public.reservar_identidad_davipay();
    drop table public.conciliaciones_davipay,public.identidades_davipay;
  end if;
end $$;
commit;
