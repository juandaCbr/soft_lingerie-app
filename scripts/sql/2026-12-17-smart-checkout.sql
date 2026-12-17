-- SC1. Ampliar el historial de fase 2 para checkout alojado y conservar las referencias históricas.
-- Requiere el inicio verificado de fase 13. Revisar en réplica antes de aplicar. No ejecutar en producción sin autorización.
begin;
alter table public.transacciones_pago drop constraint transacciones_pago_metodo_check;
alter table public.transacciones_pago add constraint transacciones_pago_metodo_check
  check (metodo in ('CARD','PSE','DAVIPLATA','BRE_B','HOSTED'));
alter table public.ventas_realizadas alter column referencia_wompi drop not null;
commit;
