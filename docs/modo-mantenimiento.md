# Modo mantenimiento

## Instalación y uso

1. Ejecutar una vez `scripts/sql/2026-12-15-modo-mantenimiento.sql` en el editor SQL de Supabase. No cambia tablas de ventas, productos ni inventario. Su estado inicial es desactivado; repetir la migración conserva el estado guardado.
2. Desplegar el código con el procedimiento habitual de este proyecto. No hay variables nuevas de entorno.
3. En `/admin`, usar la tarjeta **Modo mantenimiento**. El enlace muestra **Ver mantenimiento** y abre `/mantenimiento` si la pausa está activada; cuando está desactivada, muestra **Ver tienda** y abre `/`. Para revisar el diseño sin activar la pausa, se puede abrir directamente `/mantenimiento?vista=previa`.
4. Activar el interruptor para pausar la tienda. Desactivarlo reabre las ventas sin recompilar ni reiniciar PM2.

La pausa también bloquea el inicio y el catálogo para el administrador autenticado; el panel `/admin` continúa disponible. Las nuevas navegaciones consultan el estado sin caché, igual que pedidos y cobros. Las pestañas abiertas se revisan cada 15 segundos y al recuperar el foco; la consulta pública de estado tiene una caché de hasta 5 segundos.

## Comportamiento

- Redirige inicio, productos, carrito, checkout, tallas y registro a `/mantenimiento` con redirección temporal sin caché compartida.
- Bloquea nuevos pedidos y transacciones en el servidor, incluso si el comprador conserva una pestaña antigua. El bloqueo de compras también aplica al administrador.
- Conserva `/login`, `/admin`, `/rastreo`, `/contacto`, `/gracias`, webhooks y confirmaciones de pagos anteriores. No altera existencias ni vacía el carrito.
- El estado solo se modifica con sesión y perfil admin verificados en el servidor; la tabla no permite acceso de `anon` ni `authenticated`.
- Sin la migración, la tienda continúa abierta y el panel muestra la configuración pendiente. Si la configuración deja de responder por otro error, se detienen nuevos cobros y la navegación pública dirige a la página de ayuda.
- La página usa el número central de `app/lib/contacto.ts` y tres copias ligeras de fotos del catálogo en `public/images/maintenance`. Así no depende de consultas al catálogo ni de que permanezcan sus archivos originales.

## Verificación local

`npm run test:maintenance` comprueba autorización, activación/desactivación, redirecciones y excepciones. `npm run test:payments` incluye el bloqueo de nuevos cobros y la confirmación de pagos ya aprobados durante la pausa.

La prueba SQL se ejecuta con `node --test scripts/maintenance-migration.test.cjs` usando el motor temporal de PostgreSQL descrito en `scripts/stock-migration.test.cjs`. No usa la base de producción.
