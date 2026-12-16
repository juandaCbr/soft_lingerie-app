<!-- Fases 0 y 1. Guía del repositorio para agentes y punto de entrada a la migración de pagos. -->

# AGENTS.md — Soft Lingerie App

Tienda de lencería de Valledupar, Colombia. Catálogo público, carrito de invitado o autenticado, checkout Wompi en dos pasos, rastreo y panel administrativo. UI y mensajes en español colombiano (`es_CO`). Moneda COP.

## Migración de pagos

Antes de tocar el checkout, consultar [seguimiento y acuerdos](docs/payments/migration-progress.md), [auditoría inicial](docs/payments/README.md) y [arquitectura y contratos](docs/payments/architecture.md). El núcleo de fase 1 está en `modules/payments/core`, aislado del checkout vigente y libre de SDK, credenciales, Next.js y Supabase. Los adaptadores dependerán de `modules/payments/contracts`.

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
| Wompi      | `NEXT_PUBLIC_WOMPI_PUBLIC_KEY`, `NEXT_PUBLIC_WOMPI_API_URL` (producción: `https://api.wompi.co/v1`), `WOMPI_PRIVATE_KEY`, `WOMPI_INTEGRITY_SECRET`, `WOMPI_EVENTS_SECRET` (las tres últimas, solo servidor) |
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
| Checkout              | `app/checkout/page.tsx`, `components/checkout/` (`CheckoutShippingForm`, `CheckoutPaymentStep`, `CheckoutOrderSummary`, `CheckoutPaymentDetailPanels`), `components/BotonWompi.tsx`                    |
| Tipos y configuración | `app/lib/catalog-types.ts`, `components/checkout/checkout-types.ts`, `app/lib/checkout-config.ts`, `app/lib/colombia.ts`                                                                               |
| Pedidos               | `/gracias` confirma el retorno de Wompi cuando aplica y limpia el carrito. `/rastreo` busca por referencia Wompi, guía o email                                                                         |
| Auth                  | `/login`, `/registro`, `/verificar`. El registro crea una fila en `perfiles`. Configurar las URL de retorno local y de producción en Supabase                                                          |
| Admin                 | `/admin` (KPIs y Realtime), `/admin/productos` (listado, duplicado y eliminación), `/admin/productos/nuevo`, `/admin/productos/editar/[id]`, `/admin/pedidos`, `/admin/colores`, `/admin/estadisticas` |
| Paginación de admin   | `components/admin/AdminPaginationBar.tsx`, `app/hooks/useAdminListPagination.ts`                                                                                                                       |
| Infraestructura       | `app/api/` (Route Handlers), `app/lib/` (helpers), `proxy.ts` (sesión y admin), `app/uploads/[[...path]]/` (imágenes locales)                                                                          |

`app/layout.tsx` monta Navbar, Footer y CartProvider, carga el widget Wompi (`checkout.wompi.co/widget.js`, `beforeInteractive`) y define metadata global, Open Graph y `metadataBase`. Home y catálogo usan ISR de 60 s. Tras cambios en admin, llamar a `POST /api/admin/revalidate-display`. El sitemap incluye productos activos (`app/sitemap.ts`), `app/robots.ts` define robots y la home incluye JSON-LD Organization y WebSite. La UI usa fondo `#fdf8f6`, acento `#4a1d44`, Inter y Playfair Display (`--font-playfair`), bordes redondeados, sombras suaves y navbar fijo con compensación `pt-16 md:pt-20`.

## Supabase y acceso

- `app/lib/supabase.ts` usa `createBrowserClient` para los componentes cliente. Solo `proxy.ts` usa `createServerClient` para refrescar la sesión mediante cookies.
- `proxy.ts` protege `/admin` y redirige a `/login` sin sesión o a `/` si el usuario carece de `perfiles.es_admin`. Las APIs de admin validan sesión y perfil. Reservar la service role para Route Handlers o Server Components.
- Catálogo en `productos` (variantes agrupadas por `grupo_id`), `producto_colores`, `producto_tallas`, `colores`, `tallas` y `categorias`. Los pedidos están en `ventas_realizadas`, con `estado_pago`, `referencia_wompi`, `detalle_compra`, datos logísticos y `stock_descontado`. El panel admin y `BotonWompi` escuchan cambios en esa tabla mediante Realtime.
- `context/CartContext.tsx` guarda el carrito invitado en `localStorage` (`soft_cart`) y sincroniza el autenticado con `carrito` en Supabase. `addToCart` consulta stock por talla fresco antes de validar cupo.

## Checkout vigente y Wompi

1. **Envío.** `CheckoutShippingForm` recoge contacto y dirección. `POST /api/checkout/order` valida datos, precios y stock en servidor, crea o actualiza la venta `PENDIENTE` y emite una cookie HttpOnly firmada para autorizar `/api/pagos`. Las escrituras de pedidos pasan por el servidor.
2. **Pago.** `CheckoutPaymentStep` y `BotonWompi` llaman a `POST /api/pagos`. Tarjeta tokeniza en cliente y crea la transacción vía API. Nequi envía push y consulta el estado cada 3 s. PSE usa checkout alojado, igual que Bancolombia si se habilita en UI.
3. **Confirmación.** El webhook valida checksum con `WOMPI_EVENTS_SECRET` y procesa `transaction.updated` con estado `APPROVED`. `/api/wompi/confirm` consulta a Wompi y procesa idempotentemente como respaldo, incluido el retorno del checkout alojado. `BotonWompi` combina Realtime y polling. Un pago exitoso termina en `/gracias?ref=...&city=...` y vacía el carrito.

El envío se cobra online. `CHECKOUT_ENVIO` en `app/lib/checkout-config.ts` define Valledupar a $6.000 COP y el resto a $19.900 COP mediante `getCostoEnvioCheckout` y `esCiudadEnvioLocal`. `detalle_compra` guarda las líneas de producto (ID, nombre, precio, `quantity`, talla, color e imágenes) y una línea de envío con `es_envio: true`, `metodo: "INCLUIDO"` y su precio. El admin sigue interpretando `CONTRAENTREGA` en pedidos históricos mediante `infoEnvio.metodo`.

Tarjeta y Nequi nativos requieren aceptación explícita de ambos contratos con `acceptance_token` y `accept_personal_auth`. PSE recoge las aceptaciones en Wompi. Activar `is_three_ds` requiere implementar los estados y la interfaz del desafío 3DS.

| Ruta Wompi              | Método | Función                                                                         |
| ----------------------- | ------ | ------------------------------------------------------------------------------- |
| `/api/wompi/status`     | POST   | Consultar estado con la llave privada y omitir datos personales de la respuesta |
| `/api/wompi/acceptance` | GET    | Consultar ambos contratos en `/merchants/info` con `x-merchant-public-key`      |
| `/api/wompi/webhook`    | POST   | Recibir y validar eventos                                                       |
| `/api/wompi/confirm`    | POST   | Verificar y confirmar pago aprobado como respaldo                               |

**Despliegue del flujo vigente.** Aplicar `scripts/sql/2026-12-04-stock-venta-atomico.sql` antes de desplegar y `scripts/sql/2026-12-04-checkout-server-only.sql` después para cerrar escrituras directas con RLS. Configurar límites y confiar solo en la IP que indica el proxy según `scripts/nginx-payment-api.conf.example`. Aplicar los SQL y los cambios de producción solo con la aprobación indicada arriba.

## Inventario y post-pago

- Descontar al aprobar una venta, vía webhook, confirmación o admin (`POST /api/admin/venta-marcar-pagada`). Crear un pedido `PENDIENTE` deja el stock intacto.
- Preservar la idempotencia de `procesarPedidoWompiAprobado` en `app/lib/procesar-pedido-wompi-aprobado.ts`. Cambia `PENDIENTE` a `APROBADO`, usa `aplicarDescuentoStockVenta` y notifica al admin (ntfy/Pushover). El RPC `descontar_stock_venta` bloquea la venta, llama a `descontar_stock_pedido` y marca `stock_descontado = true` en la misma transacción. Una línea fallida revierte el descuento completo. Un reintento con flag falsa completa el descuento, y con flag verdadera evita duplicarlo.
- `producto_tallas.stock_talla` es la fuente de verdad. Admin aplica las diferencias por talla con UPDATE, INSERT o DELETE según corresponda y recalcula `productos.stock` con `recalcular_stock_producto` desde la suma de tallas. Evitar DELETE+INSERT masivo y escrituras directas del agregado desde el formulario.
- Eliminar pedidos nunca repone stock. Las ventas `ENTREGADO` quedan como histórico y el panel permite limpiar pendientes mediante `POST /api/admin/venta-eliminar-pendiente`.

## Imágenes y otras rutas de API

- `POST /api/upload` usa sharp en `app/lib/product-image-sharp.ts`. Guarda WebP `thumb` (250 px) y `detail` (700 px, ≤100 KB) en `UPLOAD_DIR/productos/{id}/`. La carpeta es estable por ID y las carpetas históricas `{slug}-{id}` siguen funcionando.
- `productos.imagenes_locales` guarda `{ thumb, detail }[]`. `app/lib/image-helper.ts` resuelve imágenes locales, URLs históricas de Supabase Storage y placeholder. Conservar los patrones remotos de `next.config.ts` para Storage, localhost y `NEXT_PUBLIC_SITE_URL`.
- Subida, limpieza y renombrado (`/api/upload`, `/api/upload-cleanup`, `/api/upload-rename`, todos POST) validan token Bearer y `perfiles.es_admin`. El cliente usa `fetchImagenesAdmin` y `uploadConReintento`. La limpieza solo considera `imagenes_anteriores` y contrasta con `productos.imagenes_locales` antes de borrar. Una lista vacía del formulario jamás autoriza barrer la carpeta.
- En el alta, crear el producto oculto, guardar color y tallas, subir fotos y publicar al persistir sus referencias. Si falla, mantener el borrador recuperable desde edición.
- En producción, `UPLOAD_DIR` es un volumen persistente con ruta absoluta fuera del repo. Resolverlo con `path.resolve`, conservar `/* turbopackIgnore: true */` al construir rutas desde ese directorio y preservar la validación contra path traversal en `GET /uploads/[[...path]]`.
- Otras rutas: `POST /api/admin/producto-delete`, `POST /api/admin/producto-duplicate` y `GET /api/cron/rastreo?key=CRON_SECRET` para rastreo logístico.
