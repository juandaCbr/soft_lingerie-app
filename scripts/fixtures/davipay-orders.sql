-- Fase 14.11. Exclusivo del clúster efímero del lanzador, nunca aplicar a Supabase.
-- Usa el historial, la aprobación y el descuento atómico originales con evidencia sintética.
begin;
do $$ begin
  if current_user <> 'soft_owner' or current_database() <> 'postgres' or
     inet_server_addr() <> '127.0.0.1' or not exists (
       select from ventas_realizadas where referencia_pedido='SOFT-1796396400000-local'
     ) then raise exception 'Se requiere el entorno ficticio'; end if;
end $$;
alter table ventas_realizadas add column canal_local text;

create function public.registrar_simulacion(datos jsonb) returns jsonb
language plpgsql security definer set search_path = public,pg_temp as $$
declare
  clave text := (datos->>'id')::uuid::text;
  pedido text := 'LOCAL-' || clave;
  intento text := 'demo-' || clave;
  estado_nuevo text := datos->>'status';
  canal text := datos->>'channel';
  monto integer := (datos->>'total')::integer;
  articulo record;
  envio integer;
  venta ventas_realizadas%rowtype;
  pago transacciones_pago%rowtype;
  actualizado boolean;
begin
  if session_user <> 'service_role' or current_user <> 'soft_owner' or clave is null
    or estado_nuevo is null or estado_nuevo not in ('ACTION_REQUIRED','PENDING','APPROVED','DECLINED','FAILED','CANCELLED')
    then raise exception 'Simulación inválida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(pedido,0));
  select * into venta from ventas_realizadas where referencia_pedido=pedido for update;
  if not found then
    if estado_nuevo <> 'ACTION_REQUIRED' or canal is null or canal not in ('CARD','PSE','NEQUI','DAVIPLATA')
      then raise exception 'Falta inicio válido'; end if;
    select p.nombre,p.precio,t.stock_talla into strict articulo
      from productos p join producto_tallas t on t.producto_id=p.id
      where p.id=1 and t.talla_id=1 for update of p,t;
    if articulo.stock_talla < 1 then return jsonb_build_object('unavailable',true); end if;
    envio := monto - articulo.precio;
    if envio is null or envio not in (6000,19900) then raise exception 'Importe incompatible'; end if;
    insert into ventas_realizadas(referencia_pedido,monto_total,nombre_cliente,ciudad,canal_local,detalle_compra)
    values (pedido,monto,'Prueba local',case when envio=6000 then 'Valledupar' else 'Envío nacional' end,canal,
      jsonb_build_array(jsonb_build_object('id',1,'nombre',articulo.nombre,'talla_id',1,'quantity',1,'precio',articulo.precio),
        jsonb_build_object('es_envio',true,'metodo','INCLUIDO','precio',envio))) returning * into venta;
    -- Igual que en las pruebas de concurrencia, live solo etiqueta el caso sintético para probar
    -- los controles originales. El proveedor nunca es DaviPay ni se invoca transporte externo.
    perform iniciar_intento_pago_verificado(pedido,intento,'simulator','local-only','live',
      case when canal='NEQUI' then 'PSE' else canal end,monto,
      to_jsonb(venta)-array['referencia_pedido','stock_descontado','canal_local']);
  end if;
  select * into strict pago from transacciones_pago where referencia_intento=intento
    and referencia_pedido=pedido and proveedor='simulator' and comercio='local-only' for update;
  if venta.monto_total is distinct from monto or pago.en_revision
     or (canal is not null and canal<>venta.canal_local) then raise exception 'Intento incompatible'; end if;
  if pago.estado <> estado_nuevo then
    if pago.estado not in ('CREATED','ACTION_REQUIRED','PENDING')
      or (pago.estado='PENDING' and estado_nuevo='ACTION_REQUIRED') then raise exception 'Estado obsoleto'; end if;
    perform registrar_evento_pago(intento,pago.version,estado_nuevo,
      case when estado_nuevo <> 'ACTION_REQUIRED' and coalesce(datos->>'reason','') <> 'VERIFICATION_REQUIRED'
        then 'sim-tx-'||clave end,datos->>'reason',null);
  end if;
  if estado_nuevo='APPROVED' then
    perform aprobar_venta_pago(intento);
    -- Ante falta de existencias conservar el pago. Un reintento usa la bandera atómica del pedido.
    begin
      perform descontar_stock_venta(venta.id::text);
    exception when raise_exception then
      if sqlerrm not like 'Stock insuficiente%' and sqlerrm not like 'Talla sin stock%' then raise; end if;
    end;
  end if;
  select stock_descontado into actualizado from ventas_realizadas where id=venta.id;
  return jsonb_build_object('receipt','SL-'||venta.id,'stockApplied',actualizado);
end $$;
revoke all on function public.registrar_simulacion(jsonb) from public,anon,authenticated;
grant execute on function public.registrar_simulacion(jsonb) to service_role;
commit;
