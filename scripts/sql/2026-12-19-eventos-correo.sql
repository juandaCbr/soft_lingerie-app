-- Fase 4. Encolar transiciones de ventas UUID en la misma transacción, sin SMTP ni carga histórica.
-- Requiere la cola de fase 1 y las protecciones de aprobación y RLS de SC1. Solo preparar en local.
begin;

create function public.encolar_eventos_venta()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare
  correo text := btrim(new.email_cliente);
  referencia text := coalesce(nullif(btrim(new.referencia_pedido),''), nullif(btrim(new.referencia_wompi),''));
  base jsonb;
  detalle jsonb;
  productos jsonb;
  envio jsonb;
  empresa text := nullif(btrim(new.empresa_envio),'');
  guia text := nullif(btrim(new.numero_guia),'');
begin
  -- Los registros históricos sin contacto utilizable no deben impedir una operación de la tienda.
  if referencia is null or correo is null or correo !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or correo ~ '[[:cntrl:]]' then
    return new;
  end if;
  base := jsonb_build_object('referencia',referencia);

  -- La aprobación de servidor también cubre pedidos archivados. No depender del descuento posterior.
  if old.estado_pago = 'PENDIENTE' and new.estado_pago = 'APROBADO' then
    detalle := to_jsonb(new.detalle_compra);
    if jsonb_typeof(detalle) = 'array' then
      -- Tomar la instantánea del checkout. No consultar precios actuales ni duplicar fotos o datos de pago.
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'nombre', linea->>'nombre',
          'talla', coalesce(nullif(linea#>>'{talla,nombre}',''),'Única'),
          'color', coalesce(nullif(linea#>>'{color,nombre}',''),nullif(linea->>'color_nombre',''),'Sin especificar'),
          'cantidad', linea->'quantity', 'precio_unitario', linea->'precio',
          'thumb', case when linea#>>'{imagenes_locales,0,thumb}' like '/uploads/productos/%'
                        then linea#>>'{imagenes_locales,0,thumb}' end
        )) order by posicion) filter (where linea->>'es_envio' is distinct from 'true'),
        (jsonb_agg(linea->'precio') filter (where linea->>'es_envio' = 'true'
           and linea->>'metodo' = 'INCLUIDO'))->0
      into productos, envio
      from jsonb_array_elements(detalle) with ordinality as items(linea,posicion);

      if productos is not null then
        perform public.encolar_notificacion(new.id,'COMPRA_CONFIRMADA',correo,
          base || jsonb_build_object('productos',productos,'envio',coalesce(envio,'0'::jsonb),
            'total',new.monto_total,'direccion',concat_ws(', ',new.direccion_envio,new.ciudad)));
      end if;
    end if;
  end if;

  if new.estado_logistico is distinct from old.estado_logistico then
    if new.estado_logistico = 'ENVIADO' then
      if empresa = 'Domicilio Local' and lower(btrim(new.ciudad)) = 'valledupar' then
        -- El panel crea una guía interna ficticia para el domicilio. Nunca exponerla.
        perform public.encolar_notificacion(new.id,'DESPACHO_LOCAL',correo,base);
      elsif empresa <> 'Domicilio Local' and guia is not null then
        perform public.encolar_notificacion(new.id,'DESPACHO_NACIONAL',correo,
          base || jsonb_build_object('transportadora',empresa,'guia',guia));
      end if;
    elsif new.estado_logistico = 'ENTREGADO' then
      perform public.encolar_notificacion(new.id,'PEDIDO_ENTREGADO',correo,base);
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.encolar_eventos_venta() from public, anon, authenticated, service_role;

-- Solo UPDATE. La unicidad de la cola protege también ante retrocesos y cambios de modalidad.
create trigger eventos_correo_venta
after update of estado_pago, estado_logistico on public.ventas_realizadas
for each row when (
  new.estado_pago = 'APROBADO' and (
    (old.estado_pago = 'PENDIENTE' and current_user not in ('anon','authenticated'))
    or (old.estado_pago = 'APROBADO' and old.estado_logistico is distinct from new.estado_logistico)
  )
) execute function public.encolar_eventos_venta();

commit;
