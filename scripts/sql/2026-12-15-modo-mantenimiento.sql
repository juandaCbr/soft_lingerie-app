-- Instalar una sola vez. La tienda permanece ABIERTA al crear la configuración.
-- Solo la API autenticada de administración puede modificar el estado (service role).
begin;
create table if not exists public.configuracion_sitio (
  id smallint primary key default 1 check (id = 1),
  mantenimiento boolean not null default false,
  actualizado_en timestamptz not null default now()
);
insert into public.configuracion_sitio (id, mantenimiento) values (1, false)
  on conflict (id) do nothing;
alter table public.configuracion_sitio enable row level security;
revoke all on table public.configuracion_sitio from public, anon, authenticated;
grant select, update on table public.configuracion_sitio to service_role;
commit;
