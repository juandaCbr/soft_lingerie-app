<!-- Posmigración. Guía de desarrollo y operación con Next.js, Supabase, DaviPay y PM2. Mantener secretos y respaldos fuera de Git. -->
# Soft Lingerie

Tienda de lencería de Valledupar, Colombia. Catálogo, carrito de invitados y usuarios, checkout, rastreo y administración. Interfaz en español colombiano y precios en COP.

[Desarrollo](#desarrollo-local) · [Pagos](#pagos-davipay) · [Pedidos](#pedidos-e-inventario) · [Imágenes](#imágenes) · [Mantenimiento](#mantenimiento) · [Despliegue](#despliegue) · [Diagnóstico](#diagnóstico-de-pagos) · [Pruebas](#pruebas-locales)

**Estado del proyecto.** La migración a DaviPay y la limpieza de Wompi están integradas en `main`. Conserva `referencia_wompi` para pedidos históricos. No repitas el piloto, la apertura ni las migraciones instaladas. Confirma la versión del VPS por separado.

**Antes de desplegar la gestión de pendientes**, verifica en Supabase que existan `ventas_realizadas.archivado_admin_en` y `limpiar_pedido_pendiente`. El listado y la limpieza dependen del [SQL de archivado](scripts/sql/2026-12-18-pendientes.sql). Si falta, solicita autorización para aplicarlo antes de desplegar.

## Desarrollo local

Usa Node.js 22 y npm. La aplicación usa Next.js 16 con App Router, React 19, TypeScript, Tailwind CSS 4 y Supabase para PostgreSQL, Auth y Realtime. Consulta [AGENTS.md](AGENTS.md) para las reglas de desarrollo y autorización.

1. Ejecuta `npm ci`. Si no existe `.env`, copia [la plantilla](.env_example) con `Copy-Item .env_example .env` en PowerShell o `cp .env_example .env` en Linux.
2. Configura un proyecto de desarrollo y las URL de retorno de Supabase Auth. Tanto `npm run dev` como `npm run build` pueden consultar la base configurada aunque los pagos estén bloqueados.
3. Ejecuta `npm run dev` y abre [localhost:3000](http://localhost:3000). Para servir una compilación local usa `npm run build` y `npm run start`.

| Variables | Uso |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Acceso del navegador sujeto a las políticas de Supabase. |
| `SUPABASE_SERVICE_ROLE_KEY`, `CHECKOUT_SESSION_SECRET` | Solo servidor. Para la firma usa un secreto estable de 32 bytes aleatorios en hexadecimal. |
| `NEXT_PUBLIC_SITE_URL`, `UPLOAD_DIR` | Origen del sitio y directorio escribible. En local puedes usar `./uploads`. |
| `PAYMENT_PROVIDER`, `DAVIPAY_*` | La plantilla bloquea cobros. Mantén las credenciales de Apify en el servidor. |
| `NTFY_*`, `PUSHOVER_*` | Avisos de ventas y revisiones. ntfy es el canal principal y Pushover el respaldo. |
| `NEXT_PUBLIC_GA_ID`, `CRON_SECRET` | Analítica opcional y autenticación del cron de rastreo, respectivamente. |

## Pagos DaviPay

En Contabo, el origen es `https://soft-lingerie.com`. La configuración de venta pública usa `PAYMENT_PROVIDER=davipay-smart`, `DAVIPAY_PAYMENT_MODE=live`, `DAVIPAY_QUEUE_ENABLED=true` y `DAVIPAY_PUBLIC_SALES=true`. Mantén desactivada la vista previa administrativa y vacío o ausente el plazo del piloto.

| Etapa | Responsabilidad del servidor |
| --- | --- |
| `POST /api/checkout/order` | Valida contacto, precios, envío y stock. Guarda el pendiente y firma la sesión HttpOnly. |
| `POST /api/davipay/session` | Revalida la sesión y el pedido. `iniciar_intento_pago_verificado` bloquea la fila y reserva una factura antes de solicitar la sesión a Apify. |
| `/api/davipay/confirmation` | Valida la firma y encola el aviso en PostgreSQL. El lector de PM2 consulta el detalle autenticado. |
| `POST /api/davipay/status` | Verifica el pedido firmado y consulta el estado como respaldo. `/gracias` vacía el carrito solo tras confirmar la aprobación real. |

El servidor contrasta comercio, ambiente, factura, transacción, moneda e importe. La firma del aviso y el retorno del navegador por sí solos no acreditan el pago. Si el resultado es incierto, consulta el mismo intento. Ofrece otro únicamente tras rechazo, fallo o cancelación verificados.

La lógica de pedidos vive en `modules/checkout` y las reglas comunes en `modules/payments/core`. Cambiar de pasarela también exige revisar el adaptador, Smart Checkout, el retorno, las rutas, la cola y las funciones SQL.

## Pedidos e inventario

- El envío se cobra en línea. [La configuración](app/lib/checkout-config.ts) establece $6.000 para Valledupar y $19.900 para el resto. `detalle_compra` incluye una línea `es_envio: true` con método `INCLUIDO`. El panel conserva `CONTRAENTREGA` para pedidos históricos.
- Un pedido admite varios intentos, cada uno con su factura. Para consultar el historial se requiere sesión administrativa y `NEXT_PUBLIC_ADMIN_PAYMENT_HISTORY=true`. El rastreo admite referencia actual o histórica, guía y correo.
- **Marcar como pagado** permite registrar un pago externo solo si el pendiente carece de intentos, incluso rechazados. **Retirar pedido pendiente** elimina los pedidos sin intentos y archiva los demás. Si luego se aprueba el pago, el pedido reaparece.
- Crear o retirar un pendiente no modifica inventario. Al aprobar, `descontar_stock_venta` descuenta por talla una sola vez. Si falla, conserva la venta pagada y recupera el descuento pendiente sin cobrar otra vez. Los pedidos entregados se conservan.

## Imágenes

Las fotos nuevas se guardan en disco y Supabase conserva las referencias en `productos.imagenes_locales`. En producción, `UPLOAD_DIR` debe ser una ruta absoluta y persistente fuera del repositorio. Si falla el alta, recupera el borrador oculto desde edición.

- Sharp genera WebP de 250 px y 700 px. Por defecto se admiten 8 fotos por petición, 20 MB en total, 5 MB por archivo y 40 megapíxeles por foto. El navegador reduce originales de hasta 100 MB.
- Ante `429` respeta el plazo de reintento. Los límites por usuario son 20 subidas y 120 operaciones por minuto y proceso. Ante `507` revisa las cuotas de 2 GB en total, 20 MB por producto y 512 MB libres en disco.
- Revisa `IMAGE_*` y los ejemplos de nginx para [imágenes](scripts/nginx-image-api.conf.example) y [pagos](scripts/nginx-payment-api.conf.example). Valida con `nginx -t` antes de una recarga autorizada.

## Mantenimiento

Desde `/admin`, **Modo mantenimiento** pausa o reabre la tienda con autorización, sin recompilar ni reiniciar PM2. Para ver el diseño sin pausar, abre `/mantenimiento?vista=previa`.

La pausa redirige la navegación pública, incluidos rastreo y `/gracias`, y bloquea pedidos y sesiones nuevas. Conserva carrito y stock. Administración, imágenes y confirmaciones anteriores siguen disponibles. **Mantén ambos procesos PM2 activos.**

Comprueba en una ventana privada que `/checkout` redirija a `/mantenimiento`. Al reabrir, prueba inicio, carrito y checkout sin pagar. Las pestañas abiertas consultan cada 15 segundos y al recuperar el foco. Si falta configuración, revisa `configuracion_sitio` antes de dar la pausa por activa.

## Despliegue

En Contabo con CloudPanel, entra como `soft-lingerie`. Tras publicar en `main` y verificar los requisitos SQL, ejecuta el script externo solo con autorización expresa.

```bash
cd ~/htdocs
./deploy.sh
```

El script compara con GitHub, compila un clon si hay cambios, conserva `.env` y `uploads`, activa la versión y comprueba PM2. Si falla la activación, intenta restaurar la versión anterior. El SQL se gestiona por separado. Conserva los respaldos privados en `~/htdocs/soft-backup-*` y vigila el espacio libre.

Comprueba la versión instalada y confirma que `soft-lingerie` y `soft-lingerie-davipay` estén en línea.

```bash
cd ~/htdocs/soft-lingerie.com
git status -sb
git log -1 --oneline
npx pm2 list
```

## Diagnóstico de pagos

Un HTTP 200 confirma la recepción del aviso. Para saber si la venta se completó, consulta el lector con `npx pm2 logs soft-lingerie-davipay --lines 20 --nostream` y contrasta los últimos diez avisos con esta consulta de solo lectura en Supabase.

```sql
select t.referencia_intento, t.ambiente, t.estado as pago, t.en_revision,
       v.estado_pago, v.stock_descontado, q.estado as cola,
       q.consultas, q.motivo, q.proxima, q.avisada
from public.verificaciones_davipay q
join public.transacciones_pago t on t.id = q.intento_id
join public.ventas_realizadas v on v.referencia_pedido = t.referencia_pedido
order by q.inicio desc
limit 10;
```

| Cola | Qué comprobar |
| --- | --- |
| `pendiente` | Lector en línea. Consultas a los 10, 30, 60 y 120 segundos desde la recepción. Una reserva abandonada vence a los 90 segundos. |
| `resuelta` | También incluye rechazos y cancelaciones. En ventas aprobadas verifica `APROBADO` y `stock_descontado=true`. |
| `revision` | Contrasta el motivo con Apify. Un aviso tardío puede reactivar la verificación. Las alertas fallidas se reintentan cada cinco minutos. |

Si falla el lector, conserva la cola y los registros. Solicita autorización para pausar si hay riesgo para nuevas ventas. Recupera el proceso con el mismo ambiente y comercio. Nunca vuelvas a cobrar para comprobar un aviso.

## Pruebas locales

Desde la raíz en PowerShell, ejecuta las pruebas pertinentes con datos ficticios.

```powershell
npm run test:payments
npm run test:maintenance
npm run test:images
node --import tsx --test --test-reporter=spec (Get-ChildItem tests/payments/*.test.ts).FullName
node node_modules/typescript/bin/tsc --noEmit --incremental false
node node_modules/eslint/bin/eslint.js modules/payments tests/payments
```

- **Base temporal.** Instala PGlite según [la prueba de inventario](scripts/stock-migration.test.cjs) y ejecuta `node --test scripts/stock-migration.test.cjs tests/payments/history.test.cjs scripts/maintenance-migration.test.cjs`.
- **Simulador.** En Windows con PostgreSQL 17, Next detenido y puerto 3000 libre, ejecuta `node scripts/davipay-local.mjs` y abre [el checkout local](http://127.0.0.1:3000/checkout). Usa `--check --browser-check` para automatizar el recorrido. Nunca cargues datos de prueba en Supabase.
- **Pruebas específicas.** `node --test tests/payments/postgres-concurrency.test.mjs` requiere PostgreSQL 17 temporal. `node tests/payments/preview/smart-checkout.mjs` usa Edge sin red y Playwright Core en `%TEMP%/soft-checkout-preview`.

## Mejoras por evaluar

Prioriza medir el LCP de la imagen principal y decidir la estrategia de URL canónicas por variante. Después revisa filtros, categorías indexables y facilidad de compra en móvil. Valida el estado actual y el impacto antes de implementar.

Proyecto privado de Juan David Cabrera Gutierrez.
