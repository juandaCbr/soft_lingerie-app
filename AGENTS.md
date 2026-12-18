<!-- L4. Guía del repositorio para DaviPay y Supabase. Conservar datos históricos y los acuerdos de autorización. -->

# AGENTS.md — Soft Lingerie App

Tienda de lencería de Valledupar, Colombia. Catálogo público, carrito de invitado o autenticado, checkout DaviPay en dos pasos, rastreo y panel administrativo. UI y mensajes en español colombiano (`es_CO`). Moneda COP.

## Migración de pagos

Para retomar pagos leer [estado y acuerdos](docs/payments/migration-progress.md). Consultar los demás documentos enlazados solo si la tarea lo requiere. Mostrar salidas mínimas.

- Ejecutar solo la fase autorizada. Consultar decisiones clave y datos faltantes. Completar las pruebas y esperar aprobación expresa para avanzar, crear commits, subir cambios, aplicar migraciones o intervenir en producción.
- Abrir cada archivo nuevo o modificado con una cabecera en español que indique propósito, responsabilidad, dependencias, fase y precauciones relevantes. Comentar las decisiones importantes.
- Priorizar módulos independientes, contratos pequeños, tipado estricto y reutilización. Aplicar SOLID y DRY sin introducir abstracciones prematuras.
- Conservar los archivos durante la transición. Comentar el código sustituido entre marcas de inicio y fin `LEGACY-WOMPI`, con fase, motivo y reemplazo. Revisar cada retirada con el usuario en la limpieza final.

## Stack y puesta en marcha

Node.js 20+, Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 y Supabase (PostgreSQL, Auth, Realtime y compatibilidad con Storage). Estado con React Context y SWR donde aplique. Imágenes con sharp y `next/image`. UI con `lucide-react` y `react-hot-toast`. Analytics opcional con `NEXT_PUBLIC_GA_ID`.

Copiar `.env_example` a `.env` y configurar las variables correspondientes. Nunca commitear `.env`.

| Área       | Variables                                                                                                                                                                                                   |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supabase   | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (solo servidor)                                                                                                    |
| DaviPay | `PAYMENT_PROVIDER`, `DAVIPAY_PAYMENT_MODE`, `DAVIPAY_PUBLIC_KEY`, `DAVIPAY_PRIVATE_KEY`, `DAVIPAY_CUSTOMER_ID`, `DAVIPAY_P_KEY`, `CHECKOUT_SESSION_SECRET` (solo servidor) |
| App        | `NEXT_PUBLIC_SITE_URL`, `UPLOAD_DIR`                                                                                                                                                                        |
| Opcionales | `PUSHOVER_*`, `NTFY_*`, `NEXT_PUBLIC_GA_ID`, `CRON_SECRET`                                                                                                                                                  |

```bash
npm run dev             # http://localhost:3000
npm run build           # Build de producción
npm run start           # Servir el build
npm run lint            # ESLint
npm run migrate:images  # Migración histórica de Storage a disco (utils/migrate-images.ts)
```

## Mapa del repositorio

El alias `@/` apunta a la raíz. Preferir Server Components y usar `"use client"` cuando haya interactividad.

| Área                  | Puntos de entrada                                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tienda                | `app/page.tsx` (home), `app/productos/CatalogoClient.tsx` (filtros), `app/productos/[id]/ProductClient.tsx` (variantes, tallas y stock), `/carrito`, `/contacto`                                       |
| Home y UI común       | `app/HomeClient.tsx`, `components/home/`, `components/ProductoCard.tsx`, `components/SizeGuideModal.tsx`                                                                                               |
| Checkout | `app/checkout/page.tsx`, `components/checkout/` (CheckoutShippingForm, CheckoutOrderSummary, SmartCheckout) |
| Tipos y configuración | `app/lib/catalog-types.ts`, `components/checkout/checkout-types.ts`, `app/lib/checkout-config.ts`, `app/lib/colombia.ts`                                                                               |
| Pedidos | `/gracias` verifica el pago antes de vaciar el carrito. `/rastreo` admite referencia actual o histórica, guía y correo. |
| Auth                  | `/login`, `/registro`, `/verificar`. El registro crea una fila en `perfiles`. Configurar las URL de retorno local y de producción en Supabase                                                          |
| Admin                 | `/admin` (KPIs y Realtime), `/admin/productos` (listado, duplicado y eliminación), `/admin/productos/nuevo`, `/admin/productos/editar/[id]`, `/admin/pedidos`, `/admin/colores`, `/admin/estadisticas` |
| Paginación de admin   | `components/admin/AdminPaginationBar.tsx`, `app/hooks/useAdminListPagination.ts`                                                                                                                       |
| Infraestructura       | `app/api/` (Route Handlers), `app/lib/` (helpers), `proxy.ts` (sesión y admin), `app/uploads/[[...path]]/` (imágenes locales)                                                                          |

`app/layout.tsx` monta Navbar, Footer y CartProvider y define metadata global, Open Graph y `metadataBase`. Home y catálogo usan ISR de 60 s. Tras cambios en admin, llamar a `POST /api/admin/revalidate-display`. El sitemap incluye productos activos (`app/sitemap.ts`), `app/robots.ts` define robots y la home incluye JSON-LD Organization y WebSite. La UI usa fondo `#fdf8f6`, acento `#4a1d44`, Inter y Playfair Display (`--font-playfair`), bordes redondeados, sombras suaves y navbar fijo con compensación `pt-16 md:pt-20`. SmartCheckout carga el SDK alojado con afterInteractive.

## Supabase y acceso

- `app/lib/supabase.ts` usa `createBrowserClient` para los componentes cliente. Solo `proxy.ts` usa `createServerClient` para refrescar la sesión mediante cookies.
- `proxy.ts` protege `/admin` y redirige a `/login` sin sesión o a `/` si el usuario carece de `perfiles.es_admin`. Las APIs de admin validan sesión y perfil. Reservar la service role para Route Handlers o Server Components.
- Catálogo en `productos` (variantes agrupadas por `grupo_id`), `producto_colores`, `producto_tallas`, `colores`, `tallas` y `categorias`. Los pedidos están en `ventas_realizadas`, con `estado_pago`, `referencia_pedido`, `referencia_wompi` (histórica), `detalle_compra`, datos logísticos y `stock_descontado`. El panel admin escucha cambios en esa tabla mediante Realtime.
- `context/CartContext.tsx` guarda el carrito invitado en `localStorage` (`soft_cart`) y sincroniza el autenticado con `carrito` en Supabase. `addToCart` consulta stock por talla fresco antes de validar cupo.

## Checkout DaviPay

1. El servidor valida contacto, productos, precios y stock en `POST /api/checkout/order`. Persiste la venta pendiente y firma la sesión HttpOnly.
2. `POST /api/davipay/session` verifica la sesión y reserva una factura mediante la RPC antes de abrir Smart Checkout.
3. `/api/davipay/confirmation` verifica la firma y encola el aviso. El lector PM2 consulta Apify. El retorno usa `POST /api/davipay/status` como respaldo. No acreditar pagos por datos del navegador.

El envío se cobra online. `CHECKOUT_ENVIO` en `app/lib/checkout-config.ts` define Valledupar a $6.000 COP y el resto a $19.900 COP mediante `getCostoEnvioCheckout` y `esCiudadEnvioLocal`. `detalle_compra` guarda las líneas de producto (ID, nombre, precio, `quantity`, talla, color e imágenes) y una línea de envío con `es_envio: true`, `metodo: "INCLUIDO"` y su precio. El admin sigue interpretando `CONTRAENTREGA` en pedidos históricos mediante `infoEnvio.metodo`.

**Despliegue.** Usar el archivo externo `~/htdocs/deploy.sh` desde main con autorización. No repetir los SQL de instalación ni el piloto. Ver [pagos](docs/payments/README.md) y [límites de nginx](scripts/nginx-payment-api.conf.example).

## Inventario y post-pago

- Descontar al aprobar una venta, vía webhook, confirmación o admin (`POST /api/admin/venta-marcar-pagada`). Crear un pedido `PENDIENTE` deja el stock intacto.
- Preservar la idempotencia de `approveOrder` en `modules/checkout/server/approval.ts`. Solo la primera aprobación notifica mediante `app/lib/notificaciones-venta.ts`. El RPC `descontar_stock_venta` bloquea la venta, llama a `descontar_stock_pedido` y marca `stock_descontado = true` en la misma transacción. Una línea fallida revierte el descuento completo. Un reintento con flag falsa completa el descuento, y con flag verdadera evita duplicarlo.
- `producto_tallas.stock_talla` es la fuente de verdad. Admin aplica las diferencias por talla con UPDATE, INSERT o DELETE según corresponda y recalcula `productos.stock` con `recalcular_stock_producto` desde la suma de tallas. Evitar DELETE+INSERT masivo y escrituras directas del agregado desde el formulario.
- Eliminar pedidos nunca repone stock. Las ventas `ENTREGADO` quedan como histórico y el panel permite limpiar pendientes mediante `POST /api/admin/venta-eliminar-pendiente`.

## Imágenes y otras rutas de API

- `POST /api/upload` usa sharp en `app/lib/product-image-sharp.ts`. Guarda WebP `thumb` (250 px) y `detail` (700 px, ≤100 KB) en `UPLOAD_DIR/productos/{id}/`. La carpeta es estable por ID y las carpetas históricas `{slug}-{id}` siguen funcionando.
- `productos.imagenes_locales` guarda `{ thumb, detail }[]`. `app/lib/image-helper.ts` resuelve imágenes locales, URLs históricas de Supabase Storage y placeholder. Conservar los patrones remotos de `next.config.ts` para Storage, localhost y `NEXT_PUBLIC_SITE_URL`.
- Subida, limpieza y renombrado (`/api/upload`, `/api/upload-cleanup`, `/api/upload-rename`, todos POST) validan token Bearer y `perfiles.es_admin`. El cliente usa `fetchImagenesAdmin` y `uploadConReintento`. La limpieza solo considera `imagenes_anteriores` y contrasta con `productos.imagenes_locales` antes de borrar. Una lista vacía del formulario jamás autoriza barrer la carpeta.
- En el alta, crear el producto oculto, guardar color y tallas, subir fotos y publicar al persistir sus referencias. Si falla, mantener el borrador recuperable desde edición.
- En producción, `UPLOAD_DIR` es un volumen persistente con ruta absoluta fuera del repo. Resolverlo con `path.resolve`, conservar `/* turbopackIgnore: true */` al construir rutas desde ese directorio y preservar la validación contra path traversal en `GET /uploads/[[...path]]`.
- Otras rutas: `POST /api/admin/producto-delete`, `POST /api/admin/producto-duplicate` y `GET /api/cron/rastreo?key=CRON_SECRET` para rastreo logístico.
