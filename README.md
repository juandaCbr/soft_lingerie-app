<!-- Posmigración, correo y fase 7 de transportadoras. Guía de operación con Next.js, Supabase, DaviPay, SMTP y PM2. Mantener secretos y respaldos fuera de Git. -->
# Soft Lingerie

Tienda de lencería de Valledupar, Colombia. Catálogo, carrito de invitados y usuarios, checkout, rastreo y administración. Interfaz en español colombiano y precios en COP.

[Desarrollo](#desarrollo-local) · [Pagos](#pagos-davipay) · [Pedidos](#pedidos-e-inventario) · [Transportadoras](#transportadoras-y-rastreo) · [Correos](#correos-de-pedidos) · [Imágenes](#imágenes) · [Mantenimiento](#mantenimiento) · [Despliegue](#despliegue) · [Diagnóstico](#diagnóstico-de-pagos) · [Pruebas](#pruebas-locales)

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

## Transportadoras y rastreo

**Fase 7 cerrada el 19 de diciembre de 2026.** Se desplegó con `3e8b640`. Supabase ya tiene instalados el SQL de [catálogo y migración histórica](scripts/sql/2026-12-19-transportadoras.up.sql) y el de [rastreo y correo](scripts/sql/2026-12-19-rastreo-correo.up.sql). **No volver a ejecutarlos.** La validación se hizo en local con datos ficticios: PostgreSQL 17 temporal, API simulada y vistas en Edge sin red.

### Catálogo y despachos

- `transportadoras` guarda un nombre único, un enlace HTTPS de rastreo opcional, el estado activa y las fechas de creación y actualización. El ID `0` es Domicilio Local y no se puede eliminar, desactivar ni renombrar. Los nombres Domicilio Local, Otro y Envia están reservados.
- `ventas_realizadas.transportadora_id` es la fuente de verdad del despacho. `NULL` indica un pedido sin asignar, `0` un domicilio local y un valor positivo una empresa comercial. `empresa_envio` y `numero_guia` se conservan como historial.
- En **Administración → Transportadoras** (`/admin/transportadoras`) crea, edita, activa o desactiva empresas y prueba el enlace. Desactivar conserva el historial y retira la empresa del selector de despachos. Los pedidos ya despachados siguen visibles.
- En **Pedidos**, el despacho ofrece las empresas activas y la opción local. Al confirmar se guardan la empresa, la guía y el estado ENVIADO en una sola operación. El domicilio recibe una guía interna con prefijo `DOMICILIO-` que nunca se muestra al cliente.

### Rastreo y correo

- **Rastreo** (`/rastreo`) muestra la empresa y la guía, con un botón para copiarla. El enlace externo usa la URL vigente del catálogo, incluso si la empresa quedó inactiva. Sin URL válida se omite el botón.
- El correo de despacho nacional guarda la URL al encolarse. Abre directamente la página de la transportadora y la guía se selecciona para copiarla y pegarla. Sin URL válida se omite ese botón.
- Para comprobar la instalación, ejecuta los SELECT de solo lectura de [verificación del catálogo](scripts/sql/2026-12-19-verificar-transportadoras.sql) y [verificación de rastreo](scripts/sql/2026-12-19-verificar-rastreo-correo.sql).
- Las reversiones de [rastreo](scripts/sql/2026-12-19-rastreo-correo.down.sql) y [catálogo](scripts/sql/2026-12-19-transportadoras.down.sql) requieren autorización y una ventana sin escrituras. Se ejecutan en ese orden, después de retirar los consumidores nuevos, y conservan la cola y el historial de pedidos.

## Correos de pedidos

**Fase 6 cerrada el 19 de diciembre de 2026.** Se desplegó `1b15016` y se habilitó el envío automático. Se validaron el panel autenticado y las cuatro vistas previas en producción. Una compra ficticia enviada desde el entorno local llegó a Recibidos en Gmail con SPF, DKIM y DMARC en PASS. El VPS autenticó por SMTP y el worker se mantuvo en línea durante la comprobación inicial.

### Eventos y cola

Supabase ya tiene instalados los SQL de [cola](scripts/sql/2026-12-18-notificaciones.sql), [administración](scripts/sql/2026-12-19-admin-correo.sql) y [eventos](scripts/sql/2026-12-19-eventos-correo.sql). **No volver a ejecutarlos.** El disparador `eventos_correo_venta` en `ventas_realizadas` llama a `encolar_eventos_venta()` dentro de la transacción. Solo procesa cambios nuevos de pedidos aprobados. El VPS genera HTML y texto con [React Email](modules/notifications/templates.tsx) y envía por Nodemailer después de reservar cada mensaje.

| Evento | Cuándo se encola | Plantilla |
|---|---|---|
| Compra confirmada | Primera aprobación manual o automática del servidor, aunque el stock requiera reintento | `compra_v1` |
| Despacho nacional | Cambio a ENVIADO con transportadora y guía | `despacho_nacional_v1` |
| Despacho local | Cambio a ENVIADO con Domicilio Local en Valledupar, sin mostrar la guía interna | `despacho_local_v1` |
| Entrega | Cambio confirmado a ENTREGADO | `entrega_v1` |

Hay un solo correo por venta y evento. Ambos despachos comparten la misma restricción. Se respeta el orden por venta. Eliminar una venta conserva el historial y el siguiente ciclo de reserva cancela los pendientes sin venta.

Los cuatro correos abren el cuerpo con un saludo al primer nombre del cliente (`Hola, Emerson`), en negrita con el color primario, entre la referencia del pedido y el mensaje. El nombre sale del campo `cliente` de la instantánea del evento y se omite si falta o no es válido. La función de eventos actualizada quedó instalada en Supabase con [saludo-correo.up.sql](scripts/sql/2026-12-19-saludo-correo.up.sql). **No volver a ejecutarla.** La comprobación [verificar-saludo-correo.sql](scripts/sql/2026-12-19-verificar-saludo-correo.sql) debe devolver tres valores verdaderos. La [reversión](scripts/sql/2026-12-19-saludo-correo.down.sql) solo se aplica antes de revertir la migración de rastreo. Los eventos ya encolados sin nombre salen sin saludo y no se reenvían.

### Administración y diagnóstico

En **Administración → Correos de pedidos** (`/admin/notificaciones`) consulta el historial por estado y tipo, revisa la cuota y configura asunto, prioridad e intentos. La prioridad 1 se atiende primero. Desactivar un tipo omite eventos nuevos y pausa sus pendientes, lo que puede bloquear eventos posteriores del mismo pedido. La vista previa usa datos ficticios y el asunto guardado.

- **ENVIADO** indica aceptación SMTP. Para confirmar recepción hace falta verificar el buzón.
- **REINTENTO** programa fallos temporales tras 1, 5, 15 y 60 minutos, hasta cinco intentos en total por defecto. **FALLIDO** permite una reactivación manual si la venta existe, el tipo está activo y ningún evento posterior está enviado, en proceso o en revisión. Se conserva el contador de intentos.
- **REVISION** indica aceptación incierta o reserva vencida tras dos minutos. Bloquea los siguientes eventos de esa venta. Verifica con el proveedor antes de intervenir para evitar duplicados.
- El [worker](scripts/notifications-worker.ts) avisa por ntfy con Pushover como respaldo ante errores y umbrales de consumo. El control de repetición de alertas se reinicia con el proceso. La cuota persiste en Supabase.

### Configuración privada y límites

Consulta [mail-config.ts](app/lib/mail-config.ts). En el `.env` del servidor configura `MAIL_HOST=smtp.hostinger.com`, `MAIL_PORT=465`, `MAIL_ENCRYPTION=ssl` (TLS inmediato), `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS` igual al usuario y `MAIL_FROM_NAME`. No publiques credenciales ni uses prefijos públicos.

| Entorno | EMAIL_ENABLED | EMAIL_TEST_MODE | Comportamiento |
|---|---|---|---|
| Local por defecto | false | true | Sin envíos. El worker termina en pausa. |
| Prueba autorizada | true | true | Solo ejemplo confirmado en el panel al buzón privado `EMAIL_TEST_ADDRESS`. El worker no procesa la cola. |
| Producción activa | true | false | Una instancia procesa la cola real. El envío de pruebas queda bloqueado. |

Hostinger Free Business permite 100 envíos por buzón en 24 horas. La aplicación avisa a 60 (`EMAIL_WARNING_LIMIT`) y pausa a 80 (`EMAIL_DAILY_LIMIT`) sin gastar intentos. Cuenta aceptaciones registradas y reservas de prueba, incluso fallidas, en una ventana móvil de 24 horas. Las pruebas se limitan a una por minuto y no aparecen en el historial de pedidos. El correo manual y las aceptaciones inciertas quedan fuera del contador. Revisa el consumo del buzón y la transferencia en Supabase Billing → Usage.

### Operación en CloudPanel

Usa la cuenta `soft-lingerie` y `npx pm2` desde `~/htdocs/soft-lingerie.com`. Conserva la separación por usuario entre proyectos. El proceso `soft-lingerie-correo` ejecuta [notifications-worker.sh](scripts/notifications-worker.sh) con Bash y el [perfil de tsx](scripts/tsconfig.notifications.json). Procesa hasta cinco mensajes por lote (`EMAIL_BATCH_SIZE=5`) y espera 60 segundos entre ciclos (`EMAIL_INTERVAL_SECONDS=60`).

1. Comprueba `npx pm2 list` y el historial del panel. El indicador del panel refleja la configuración de Next.js. Verifica por separado que exista una sola instancia del worker y que no acumule reinicios o errores.
2. Para pausar con autorización, ejecuta `npx pm2 stop soft-lingerie-correo`. El disparador seguirá encolando. Cambiar el archivo de entorno por sí solo no detiene un proceso en ejecución.
3. Antes de reanudar, revisa los pendientes y el modo de envío. Con autorización, usa `npx pm2 restart soft-lingerie-correo --update-env` si el proceso ya está registrado. Solo si falta, utiliza el comando de alta siguiente. Tras verificar estabilidad y los tres procesos, guarda la lista con `npx pm2 save`.

```bash
npx pm2 start scripts/notifications-worker.sh --name soft-lingerie-correo \
  --interpreter bash --instances 1 --restart-delay 60000 \
  --kill-timeout 100000 --stop-exit-codes 0
```

**Seguimiento tras el cierre**

- En el primer pedido real, comprobar que aparece un único correo por evento y que llega a ENVIADO. No crear pedidos ni repetir cobros para probarlo.
- La lista de PM2 quedó guardada. Al cierre, `pm2-soft-lingerie.service` estaba habilitado pero inactivo y PM2 se ejecutaba desde una sesión de usuario. La unidad depende de la caché de `npx`. En el próximo reinicio programado, comprobar `systemctl status pm2-soft-lingerie --no-pager` y los tres procesos. La restauración automática sigue sin verificarse. No reiniciar el VPS para esta comprobación.

## Imágenes

Las fotos nuevas se guardan en disco y Supabase conserva las referencias en `productos.imagenes_locales`. En producción, `UPLOAD_DIR` debe ser una ruta absoluta y persistente fuera del repositorio. Si falla el alta, recupera el borrador oculto desde edición.

- Sharp genera WebP de 250 px y 700 px. Por defecto se admiten 8 fotos por petición, 20 MB en total, 5 MB por archivo y 40 megapíxeles por foto. El navegador reduce originales de hasta 100 MB.
- Ante `429` respeta el plazo de reintento. Los límites por usuario son 20 subidas y 120 operaciones por minuto y proceso. Ante `507` revisa las cuotas de 2 GB en total, 20 MB por producto y 512 MB libres en disco.
- Revisa `IMAGE_*` y los ejemplos de nginx para [imágenes](scripts/nginx-image-api.conf.example) y [pagos](scripts/nginx-payment-api.conf.example). Valida con `nginx -t` antes de una recarga autorizada.

## Mantenimiento

Desde `/admin`, **Modo mantenimiento** pausa o reabre la tienda con autorización, sin recompilar ni reiniciar PM2. Para ver el diseño sin pausar, abre `/mantenimiento?vista=previa`.

La pausa redirige la navegación pública, incluidos rastreo y `/gracias`, y bloquea pedidos y sesiones nuevas. Conserva carrito y stock. Administración, imágenes y confirmaciones anteriores siguen disponibles. **Mantén los tres procesos PM2 activos.** El mantenimiento de la tienda no pausa el correo.

Comprueba en una ventana privada que `/checkout` redirija a `/mantenimiento`. Al reabrir, prueba inicio, carrito y checkout sin pagar. Las pestañas abiertas consultan cada 15 segundos y al recuperar el foco. Si falta configuración, revisa `configuracion_sitio` antes de dar la pausa por activa.

## Despliegue

En Contabo con CloudPanel, entra como `soft-lingerie`. Tras publicar en `main` y verificar los requisitos SQL, ejecuta el script externo solo con autorización expresa.

```bash
cd ~/htdocs
./deploy.sh
```

El script compara con GitHub, compila un clon si hay cambios, conserva `.env` y `uploads`, activa la versión y comprueba PM2. Si falla la activación, intenta restaurar la versión anterior. El SQL se gestiona por separado. Conserva los respaldos privados en `~/htdocs/soft-backup-*` y vigila el espacio libre.

Comprueba la versión instalada y confirma que `soft-lingerie`, `soft-lingerie-davipay` y `soft-lingerie-correo` estén en línea. Verifica si el script externo reinició el worker de correo antes de dar por cargados cambios en su código o entorno.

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
- **Transportadoras.** `node --test tests/transportadoras-api.test.mjs` prueba las API con sesión y Supabase simulados. `node --test --test-concurrency=1 tests/transportadoras.test.mjs` requiere PostgreSQL 17 temporal y ensaya la migración y su reversión. `node tests/transportadoras-panel.mjs` usa Edge sin red y Playwright Core en la ubicación anterior. La cola con el catálogo se verifica dentro de `tests/payments/postgres-concurrency.test.mjs` mediante [events.mjs](tests/notifications/events.mjs).

Para correo, usa una sesión de PowerShell sin variables de producción. Las pruebas usan datos ficticios, PostgreSQL 17 temporal y Edge sin red con Playwright Core en la ubicación anterior.

```powershell
$env:TSX_TSCONFIG_PATH="$PWD/scripts/tsconfig.notifications.json"
node --import tsx --test tests/notifications/admin.test.ts tests/notifications/templates.test.ts tests/notifications/processor.test.ts
node --import tsx tests/notifications/preview.mjs
node tests/notifications/panel.mjs
Remove-Item Env:TSX_TSCONFIG_PATH
node --test --test-concurrency=1 tests/notifications/queue.test.mjs tests/payments/postgres-concurrency.test.mjs
```

## Mejoras por evaluar

Prioriza medir el LCP de la imagen principal y decidir la estrategia de URL canónicas por variante. Después revisa filtros, categorías indexables y facilidad de compra en móvil. Valida el estado actual y el impacto antes de implementar.

Proyecto privado de Juan David Cabrera Gutierrez.
