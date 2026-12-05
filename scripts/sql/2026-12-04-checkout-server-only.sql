-- Aplicar DESPUÉS de desplegar /api/checkout/order y verificar un pedido de prueba.
-- Requiere RLS activo y políticas existentes que permitan al admin leer/actualizar.
-- Las políticas RESTRICTIVE se combinan con AND: una política permisiva antigua
-- no puede volver a habilitar INSERT/UPDATE anónimos. Service role conserva acceso.
-- No borra pedidos ni modifica inventario.
begin;

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.ventas_realizadas'::regclass) then
    raise exception 'ventas_realizadas tiene RLS desactivado: revisar políticas SELECT del admin antes de habilitarlo';
  end if;
end $$;

drop policy if exists checkout_insert_solo_servidor on public.ventas_realizadas;
create policy checkout_insert_solo_servidor on public.ventas_realizadas
  as restrictive for insert to anon, authenticated with check (false);

drop policy if exists checkout_update_solo_admin on public.ventas_realizadas;
create policy checkout_update_solo_admin on public.ventas_realizadas
  as restrictive for update to anon, authenticated
  using (exists (select 1 from public.perfiles where id = auth.uid() and es_admin = true))
  with check (exists (select 1 from public.perfiles where id = auth.uid() and es_admin = true));

drop policy if exists checkout_delete_solo_admin on public.ventas_realizadas;
create policy checkout_delete_solo_admin on public.ventas_realizadas
  as restrictive for delete to anon, authenticated
  using (exists (select 1 from public.perfiles where id = auth.uid() and es_admin = true));

commit;
-- Reversión: DROP POLICY únicamente de las tres políticas anteriores.
