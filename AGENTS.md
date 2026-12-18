<!-- Posmigración. Reglas para trabajar en Soft Lingerie con Next.js, Supabase y DaviPay. Proteger datos históricos y respetar autorizaciones. -->
# AGENTS.md — Soft Lingerie

Consulta solo las secciones necesarias del [manual técnico](README.md). Para pagos revisa [el flujo](README.md#pagos-davipay), [las reglas de pedidos](README.md#pedidos-e-inventario) y los requisitos SQL al inicio del manual.

## Alcance y autorizaciones

- Empieza con `git status -sb`. Respeta los cambios de otros agentes. Limita cada tarea a los archivos y la fase autorizados. Consulta decisiones clave y datos faltantes.
- **Haz commit y push únicamente cuando el propietario indique expresamente cada acción.** Si autoriza publicar, incluye solo los cambios solicitados. Pide autorización para merge, avanzar de fase, modificar Supabase, aplicar SQL, desplegar o intervenir en producción.
- Verifica cada corrección con las [pruebas pertinentes](README.md#pruebas-locales). Resume resultados y pendientes con salidas breves. No repitas el piloto, la apertura ni los SQL instalados.
- Nunca subas `.env` ni expongas credenciales, datos de tarjeta, códigos, tokens, avisos crudos, URL de confirmación o respuestas completas del proveedor. Confirma el entorno antes de ejecutar desarrollo o compilación.

## Desarrollo

- Abre cada archivo nuevo o modificado con una cabecera en español que indique propósito, responsabilidad, dependencias, fase y precauciones. Comenta las decisiones importantes. Usa tipado estricto, contratos pequeños y módulos independientes. Aplica SOLID y DRY sin abstracciones prematuras.
- Usa `@/` para la raíz. Prefiere Server Components y reserva `"use client"` para interactividad. Mantén español colombiano, COP, Inter, Playfair Display, fondo `#fdf8f6`, acento `#4a1d44` y compensación del navbar fijo `pt-16 md:pt-20`.
- Conserva el rastreo histórico. Si reaparece código Wompi durante una transición, conserva los archivos y marca el código sustituido entre inicio y fin `LEGACY-WOMPI` con fase, motivo y reemplazo. Acuerda su retirada con el propietario.

## Acceso, catálogo y carrito

- Usa `app/lib/supabase.ts` en cliente y `proxy.ts` para renovar cookies y proteger `/admin`. Cada API administrativa debe verificar sesión y `perfiles.es_admin`. Reserva la service role para servidor.
- El catálogo agrupa variantes por `productos.grupo_id`. Home y catálogo usan ISR de 60 segundos. Tras cambios administrativos llama a `POST /api/admin/revalidate-display`. Reutiliza `AdminPaginationBar` y `useAdminListPagination`.
- `context/CartContext.tsx` usa `soft_cart` en localStorage para invitados y `carrito` en Supabase para usuarios autenticados. Consulta stock fresco por talla antes de añadir unidades.

## Pagos e inventario

- Recalcula precios, envío y disponibilidad en servidor. Usa `app/lib/checkout-config.ts`. No acredites pagos con datos del navegador. Conserva `referencia_pedido` y `referencia_wompi` y evita reutilizar facturas entre intentos.
- Respeta la versión de `registrar_evento_pago`. Ante cambios vuelve a leer y deriva conflictos a revisión. Preserva la idempotencia de `approveOrder` en `modules/checkout/server/approval.ts`. Solo la primera aprobación notifica mediante `app/lib/notificaciones-venta.ts`.
- `descontar_stock_venta` bloquea la venta, llama a `descontar_stock_pedido` y marca `stock_descontado` en la misma transacción. Una línea fallida revierte todo el descuento. Reintentar con la marca activa nunca debe duplicarlo.
- `producto_tallas.stock_talla` es la fuente de verdad. Aplica diferencias por talla y ejecuta `recalcular_stock_producto`. Evita reemplazos masivos y escrituras directas del agregado desde el formulario.
- Usa `/api/admin/venta-marcar-pagada` y `/api/admin/venta-eliminar-pendiente`. Conserva el historial de intentos y la visibilidad de aprobaciones tardías en Realtime. Eliminar pedidos nunca repone stock.

## Imágenes

- En el alta crea el producto oculto, guarda color y tallas, sube las fotos y publica al persistir sus referencias. Conserva el borrador si falla. Reutiliza `fetchImagenesAdmin` y `uploadConReintento`.
- Valida Bearer y perfil administrativo en subida, limpieza y renombrado. Limita la limpieza a `imagenes_anteriores` contrastadas con `productos.imagenes_locales`. Una lista vacía nunca autoriza borrar una carpeta.
- Usa `app/lib/product-image-sharp.ts` para WebP y `app/lib/image-helper.ts` para archivos locales, Storage histórico y placeholder. Conserva carpetas por ID y antiguas `{slug}-{id}`, así como los patrones remotos en `next.config.ts`.
- Resuelve `UPLOAD_DIR` con `path.resolve`. Conserva `/* turbopackIgnore: true */` y la protección contra traversal en `app/uploads/[[...path]]/`.
