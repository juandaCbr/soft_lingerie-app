-- Fase 13. Vincula el inicio al pedido autorizado por el servidor mientras mantiene el bloqueo de venta.
-- Requiere historial de fase 2 y la proyección sessionFields de fase 3. Solo ensayado localmente.
begin;

-- El servidor debe pasar la lectura que verificó con readSession, nunca una versión enviada por el comprador.
-- No almacenar ni devolver el contenido de la proyección. Ambos procedimientos requieren el mismo propietario.
create function public.iniciar_intento_pago_verificado(
  p_pedido text, p_intento text, p_proveedor text, p_comercio text, p_ambiente text,
  p_metodo text, p_monto numeric, p_version_pedido jsonb
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  actual jsonb;
begin
  -- FOR UPDATE relee la fila ya confirmada si otra transacción la estaba actualizando.
  select to_jsonb(proyeccion) into actual from (
    select id, estado_pago, monto_total, email_cliente, nombre_cliente, telefono_cliente,
      documento_cliente, direccion_envio, ciudad, detalle_compra
    from public.ventas_realizadas where referencia_pedido = p_pedido for update
  ) as proyeccion;
  -- Igualdad completa, incluida la cantidad y el orden de líneas. No usar contención parcial de JSON.
  if actual is null or actual is distinct from p_version_pedido then
    raise exception 'Pedido modificado o versión no disponible';
  end if;

  -- Reutilizar los controles de importe, estado e idempotencia sin soltar el bloqueo.
  return public.iniciar_intento_pago(p_pedido,p_intento,p_proveedor,p_comercio,p_ambiente,p_metodo,p_monto);
end $$;

revoke execute on function public.iniciar_intento_pago(text,text,text,text,text,text,numeric)
  from public, anon, authenticated, service_role;
revoke execute on function public.iniciar_intento_pago_verificado(text,text,text,text,text,text,numeric,jsonb)
  from public, anon, authenticated;
grant execute on function public.iniciar_intento_pago_verificado(text,text,text,text,text,text,numeric,jsonb)
  to service_role;
commit;
