<!-- Reglas de desarrollo tras fase 7 y conciliación. Next.js, Supabase y PM2. Proteger historial y producción. -->
# AGENTS.md — Soft Lingerie

## Alcance y autorizaciones

- Empieza con `git status -sb`. Respeta cambios ajenos y alcance. Consulta decisiones clave y datos faltantes. Lee solo las secciones pertinentes del [manual](README.md).
- Exige permiso expreso por acción para commit, push, merge, cambio de fase, Supabase, SQL, despliegue o intervención en producción. Publica solo lo solicitado. No repitas piloto, apertura ni migraciones instaladas.
- Confirma entorno antes de desarrollo o compilación. Verifica correcciones con [pruebas locales](README.md#pruebas-locales). Resume resultados y pendientes.
- Nunca publiques `.env`, credenciales, tarjetas, códigos, tokens, avisos crudos, URL de confirmación ni respuestas completas del proveedor.
- No modifiques ni sustituyas `~/htdocs/deploy.sh` sin autorización expresa específica. Conserva un único respaldo `soft-lingerie.com.old`. Prohibidos los respaldos acumulativos. Tras cada [despliegue](README.md#despliegue) verifica estado y directorio real de los tres procesos PM2 antes de darlo por cerrado.

## Desarrollo

- Abre archivos nuevos o modificados con cabecera en español sobre propósito, responsabilidad, dependencias, fase y precauciones. Comenta decisiones importantes. Tipado estricto, contratos pequeños, módulos independientes, SOLID y DRY sin abstracciones prematuras.
- Usa `@/`, Server Components e interactividad con `"use client"`. Conserva español colombiano, COP, Inter, Playfair Display, `#fdf8f6`, `#4a1d44` y `pt-16 md:pt-20`.
- Cliente en `app/lib/supabase.ts`. `proxy.ts` renueva cookies y protege `/admin`. Cada API administrativa valida sesión y `perfiles.es_admin`. Service role solo en servidor.
- Agrupa por `productos.grupo_id`. Inicio y catálogo con ISR de 60 s. Tras editar llama a `POST /api/admin/revalidate-display`. Reutiliza `AdminPaginationBar` y `useAdminListPagination`.
- `context/CartContext.tsx` usa `soft_cart` local para invitados y `carrito` en Supabase para autenticados. Consulta stock fresco por talla al añadir.

## Pagos e inventario

Lee requisitos SQL al inicio del manual, [pagos](README.md#pagos-davipay), [pedidos](README.md#pedidos-e-inventario) y [despachos](README.md#transportadoras-y-rastreo).

- Recalcula en servidor con `app/lib/checkout-config.ts`. Conserva `referencia_pedido` y `referencia_wompi`. Si reaparece Wompi, conserva archivos y delimita `LEGACY-WOMPI` con fase, motivo y reemplazo. Acuerda su retirada.
- Factura única por intento. Respeta versión de `registrar_evento_pago`, relee cambios y deriva conflictos a revisión. Nunca acredites por navegador, captura o aviso aislado. Sin cambio automático de ID ni nuevo cobro en revisión. Sigue la [conciliación individual](README.md#conciliación-individual-davipay) con permiso por pedido.
- Preserva idempotencia de `modules/checkout/server/approval.ts`. Solo la primera aprobación notifica vía `app/lib/notificaciones-venta.ts`. Conserva historial y aprobaciones tardías en Realtime.
- Usa `/api/admin/venta-marcar-pagada` y `/api/admin/venta-eliminar-pendiente`. Eliminar nunca repone stock. Aplica diferencias en `producto_tallas.stock_talla` y llama a `recalcular_stock_producto`. Sin reemplazos masivos ni escritura directa del agregado.

## Transportadoras y rastreo

Respeta el [catálogo](README.md#transportadoras-y-rastreo). Comprueba nulidad de la FK, nunca uses `0` por defecto. Deriva el nombre del catálogo. Sin API de eliminación, integración externa ni scraping. Valida con `modules/transportadoras/catalogo.ts` en servidor y renderizado, guía nacional con `despacho.ts`. Solo despacha por `/api/admin/despachos`. Usa `DOMICILIO_LOCAL_ID`. Nunca expongas la guía interna.

## Correos de pedidos

Sigue [cola y límites](README.md#correos-de-pedidos). Sin retroactivos, reencolado de despachos ni SMTP en rutas de pago, panel de pedidos o disparador. Separa avisos internos. En `modules/notifications/` valida cuota antes de reservar y bloqueo al finalizar. Para el saludo no uses `field` ni consultes clientes. Ejecuta `assertAdminSession` antes del cliente privilegiado. Oculta destinatarios, datos de pedido y errores crudos en listados y registros.

Usa SMTP simulado. Cada prueba real exige permiso expreso, modo de prueba, destino fijo en servidor y datos ficticios. Respeta [PM2 por usuario](README.md#operación-en-cloudpanel). Sin instalación global, cambios de systemd, reinicios ni intervención en otros proyectos sin permiso expreso.

## Imágenes

Crea oculto, guarda color y tallas, sube fotos y publica tras persistir referencias. Conserva borradores. Reutiliza `fetchImagenesAdmin` y `uploadConReintento`. Valida Bearer y admin en subida, limpieza y renombrado. Limpia solo `imagenes_anteriores` contrastadas con `productos.imagenes_locales`. Lista vacía nunca autoriza borrar carpetas.

Usa `app/lib/product-image-sharp.ts` e `image-helper.ts`. Conserva Storage histórico, placeholder, carpetas por ID y `{slug}-{id}` y patrones de `next.config.ts`. En `app/uploads/[[...path]]/` protege contra traversal y mantén `path.resolve` y `/* turbopackIgnore: true */` para `UPLOAD_DIR`.
