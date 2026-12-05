-- Definición original compartida por el usuario: fixture de regresión local.
-- Conserva intencionalmente el defecto de validación de talla. No es una migración.
CREATE OR REPLACE FUNCTION public.descontar_stock_pedido(p_detalle jsonb)
 RETURNS TABLE(producto_id integer, talla_id integer, descontado integer, exito boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  linea JSONB;
  v_pid INT;
  v_tid INT;
  v_qty INT;
  v_exito BOOLEAN;
BEGIN
  FOR linea IN SELECT * FROM jsonb_array_elements(COALESCE(p_detalle, '[]'::jsonb)) LOOP
    IF COALESCE((linea->>'es_envio')::BOOLEAN, FALSE) THEN
      CONTINUE;
    END IF;

    v_pid := NULLIF(linea->>'id', '')::INT;
    v_qty := COALESCE(NULLIF(linea->>'quantity', '')::INT, 0);

    v_tid := NULLIF(linea->>'talla_id', '')::INT;
    IF v_tid IS NULL AND (linea->'talla'->>'id') IS NOT NULL THEN
      v_tid := (linea->'talla'->>'id')::INT;
    END IF;

    CONTINUE WHEN v_pid IS NULL OR v_qty <= 0;

    v_exito := FALSE;

    UPDATE productos
       SET stock = productos.stock - v_qty
     WHERE productos.id = v_pid
       AND productos.stock >= v_qty
    RETURNING id INTO v_pid;

    IF v_pid IS NOT NULL THEN
      v_exito := TRUE;

      IF v_tid IS NOT NULL THEN
        UPDATE producto_tallas
           SET stock_talla = producto_tallas.stock_talla - v_qty
         WHERE producto_tallas.producto_id = v_pid
           AND producto_tallas.talla_id = v_tid
           AND producto_tallas.stock_talla >= v_qty;
      END IF;
    END IF;

    producto_id := v_pid;
    talla_id   := v_tid;
    descontado := v_qty;
    exito      := v_exito;
    RETURN NEXT;
  END LOOP;
END;
$function$

