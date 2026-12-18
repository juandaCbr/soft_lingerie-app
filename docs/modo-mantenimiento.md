<!-- L5. Pausar ventas desde el panel con Supabase. Mantener disponibles las confirmaciones en curso. -->
# Modo mantenimiento

En `/admin`, usa **Modo mantenimiento** para pausar o reabrir la tienda con autorización. El cambio no requiere compilar ni reiniciar PM2. Para ver el diseño sin cerrar la tienda, abre `/mantenimiento?vista=previa`.

## Qué ocurre al pausar

- La navegación pública redirige a `/mantenimiento`. Esto incluye el carrito, el rastreo y `/gracias`. La página ofrece atención por WhatsApp según `app/lib/contacto.ts`.
- El servidor bloquea nuevos pedidos y sesiones de pago, incluso desde pestañas abiertas. El carrito y las existencias se conservan.
- Siguen disponibles el acceso administrativo, las imágenes y las [confirmaciones de pagos anteriores](payments/cola-davipay.md). Mantén ambos procesos PM2 activos.

## Cómo comprobar el cambio

Abre la tienda en una ventana privada. Con la pausa activa, `/checkout` debe redirigir a mantenimiento. Al reabrir, comprueba inicio, carrito y checkout sin generar un pago. Las pestañas abiertas consultan el estado cada 15 segundos y al recuperar el foco. La caché de `/api/site-status` dura hasta 5 segundos.

Si el panel muestra que falta configuración, revisa la fila de `configuracion_sitio` antes de dar la pausa por activa. La instalación de producción ya se realizó. No repitas la migración.

Para probar localmente usa `npm run test:maintenance` y `npm run test:payments`. La prueba `node --test scripts/maintenance-migration.test.cjs` requiere PGlite temporal.
