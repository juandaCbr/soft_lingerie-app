<!-- Manual operativo tras fase 7 y conciliación. Next.js, Supabase, DaviPay, SMTP y PM2. Preservar historial y migraciones. -->
# Soft Lingerie

Tienda de Valledupar, Colombia. Proyecto privado de Juan David Cabrera Gutierrez. Consulta [reglas y autorizaciones](AGENTS.md).

**Cierre del 19 de diciembre de 2026.** Correos (`1b15016`), transportadoras (`b24ec4a`) y [conciliación de tarjeta](#conciliación-individual-davipay) (`3e8b640`) desplegados. DaviPay sustituyó a Wompi en `main`. Conserva referencias históricas. No repitas piloto, apertura ni SQL instalados de correo, catálogo, rastreo, saludo y conciliación. Verifica la versión del VPS por separado.

Antes de desplegar gestión de pendientes, verifica `ventas_realizadas.archivado_admin_en` y `limpiar_pedido_pendiente`. Si faltan, pide autorización para el [SQL de archivado](scripts/sql/2026-12-18-pendientes.sql).

## Desarrollo local

Node 22, Next.js 16 App Router, React 19, TypeScript, Tailwind 4 y Supabase (PostgreSQL, Auth, Realtime).

1. `npm ci`. Si falta `.env`, usa `Copy-Item .env_example .env` o `cp .env_example .env`. Configura Auth y una base de desarrollo. Tanto dev como build pueden consultarla aun sin cobros.
2. `npm run dev` en [localhost](http://localhost:3000) o `npm run build` seguido de `npm run start`.

Consulta [variables](.env_example). Solo servidor para `SUPABASE_SERVICE_ROLE_KEY`, credenciales Apify y `CHECKOUT_SESSION_SECRET` estable de 32 bytes aleatorios en hexadecimal. La plantilla bloquea cobros. `CRON_SECRET` autentica rastreo. Alertas por ntfy con respaldo Pushover.

## Pagos DaviPay

Contabo · `https://soft-lingerie.com` · `PAYMENT_PROVIDER=davipay-smart` · `DAVIPAY_PAYMENT_MODE=live` · `DAVIPAY_QUEUE_ENABLED=true` · `DAVIPAY_PUBLIC_SALES=true`. Vista previa administrativa desactivada y plazo piloto vacío o ausente.

| Ruta | Servidor |
|---|---|
| `POST /api/checkout/order` | Valida contacto, precios, envío y stock. Guarda pendiente y firma sesión HttpOnly. |
| `POST /api/davipay/session` | Revalida sesión y pedido. `iniciar_intento_pago_verificado` bloquea fila y reserva factura antes de Apify. |
| `/api/davipay/confirmation` | Valida firma y encola aviso. PM2 consulta detalle autenticado. |
| `POST /api/davipay/status` | Verifica pedido firmado y consulta de respaldo. `/gracias` vacía carrito solo tras aprobación real. |

Contrasta comercio, ambiente, factura, transacción, moneda e importe. Ante incertidumbre consulta el mismo intento. Solo ofrece otro tras rechazo, fallo o cancelación verificados. Al cambiar pasarela revisa `modules/checkout`, `modules/payments/core`, adaptador, Smart Checkout, retorno, rutas, cola y SQL.

## Pedidos e inventario

- [Envío](app/lib/checkout-config.ts) en línea de $6.000 en Valledupar y $19.900 fuera. Línea `es_envio: true` en `detalle_compra` con `INCLUIDO`. Conserva `CONTRAENTREGA` histórico.
- Historial de intentos solo para admin con `NEXT_PUBLIC_ADMIN_PAYMENT_HISTORY=true`. Pago externo manual únicamente sin intentos, incluso rechazados. Retirar pendientes elimina si no hay intentos y archiva si existen. Una aprobación tardía los recupera. Conserva entregados.
- Crear o retirar pendientes no afecta stock. Al aprobar, `descontar_stock_venta` bloquea venta, llama a `descontar_stock_pedido` por talla y marca `stock_descontado` atómicamente. Si falla una línea se revierte todo el descuento. Conserva la venta pagada y reintenta solo el descuento. La marca impide duplicados.

## Transportadoras y rastreo

Fase 7 validada con 163 ventas, 30 locales, 89 comerciales y 44 sin asignar, sin inconsistencias. Verificación de solo lectura del [catálogo](scripts/sql/2026-12-19-verificar-transportadoras.sql) y [rastreo](scripts/sql/2026-12-19-verificar-rastreo-correo.sql).

### Catálogo y despachos

- `/admin/transportadoras` permite crear, editar, probar enlace HTTPS opcional y activar o desactivar sin perder historial. Nombre único. Reservados Domicilio Local, Otro y Envia. El local es permanente, activo e inmutable.
- `ventas_realizadas.transportadora_id` determina el despacho. `NULL` sin asignar, `0` local, positivo comercial. Conserva `empresa_envio` y `numero_guia`.
- En Pedidos elige empresa activa o local. `asignar_transportadora` revalida actividad, pago aprobado, ciudad y guía. Guarda FK, nombre, guía y ENVIADO juntos. Nunca muestres `DOMICILIO-`.

### Rastreo y correo

`/rastreo` admite referencia actual o histórica, guía y correo. Muestra empresa y guía copiable. `url_rastreo_transportadora` devuelve el enlace vigente incluso para inactivas. El correo nacional guarda el enlace al encolarse. Sin URL válida omite el botón en ambos.

Reversión completa solo con permiso, respaldo y sin escrituras. Retira consumidores nuevos. Si cambió el catálogo inicial, detente y revisa dependencias. Revierte [saludo](scripts/sql/2026-12-19-saludo-correo.down.sql), [rastreo](scripts/sql/2026-12-19-rastreo-correo.down.sql) y [catálogo](scripts/sql/2026-12-19-transportadoras.down.sql) en ese orden. Conserva cola e historial.

## Correos de pedidos

### Eventos y cola

`eventos_correo_venta` llama a `encolar_eventos_venta()` en la transacción de cambios nuevos de ventas aprobadas. Un correo por venta y evento, en orden, con despacho único entre modalidades. Eliminar conserva historial y la siguiente reserva cancela pendientes huérfanos. El VPS reserva y envía HTML y texto con [React Email](modules/notifications/templates.tsx) y Nodemailer.

| Plantilla | Evento |
|---|---|
| `compra_v1` | Primera aprobación manual o automática, aun con descuento pendiente |
| `despacho_nacional_v1` | ENVIADO con empresa y guía |
| `despacho_local_v1` | ENVIADO local en Valledupar sin exponer guía |
| `entrega_v1` | ENTREGADO confirmado |

Tras la referencia, saluda solo con el primer nombre de `cliente` de la instantánea, en negrita y color primario. Si falta o es inválido omite el saludo sin bloquear ni reenviar. [Verificación](scripts/sql/2026-12-19-verificar-saludo-correo.sql) con tres verdaderos.

### Administración y diagnóstico

`/admin/notificaciones` muestra historial, cuota y vista ficticia con asunto guardado. Configura asunto, intentos y prioridad (1 primero). Desactivar omite nuevos eventos y pausa pendientes, pudiendo bloquear los posteriores.

- **ENVIADO** confirma aceptación SMTP. Verifica recepción en buzón.
- **REINTENTO** tras 1, 5, 15 y 60 minutos, cinco intentos por defecto. **FALLIDO** admite una reactivación sin reiniciar contador si existe venta, tipo activo y ningún evento posterior enviado, en proceso o en revisión.
- **REVISION** por aceptación incierta o reserva vencida a los dos minutos bloquea la venta en cola. Consulta al proveedor antes de intervenir. Nunca fuerces reenvíos.

### Configuración privada y límites

[Configuración](app/lib/mail-config.ts) privada en `.env` con `MAIL_HOST=smtp.hostinger.com`, `MAIL_PORT=465`, `MAIL_ENCRYPTION=ssl`, `MAIL_USERNAME` igual a `MAIL_FROM_ADDRESS`, `MAIL_PASSWORD` y `MAIL_FROM_NAME`.

| EMAIL_ENABLED | EMAIL_TEST_MODE | Resultado |
|---|---|---|
| false | true | Local sin envío, worker pausado |
| true | true | Solo prueba autorizada desde panel a `EMAIL_TEST_ADDRESS`, una por minuto, sin cola ni historial |
| true | false | Cola real, pruebas bloqueadas |

Hostinger Free Business permite 100 por buzón en 24 h. `EMAIL_WARNING_LIMIT` avisa a 60 y `EMAIL_DAILY_LIMIT` pausa a 80 sin gastar intentos. Ventana móvil de 24 h con aceptaciones registradas y reservas de prueba incluso fallidas. Excluye correo manual y aceptaciones inciertas. Al reiniciar se restablece la repetición de alertas, la cuota persiste. Vigila buzón y Supabase Billing → Usage.

### Operación en CloudPanel

Como `soft-lingerie` en `~/htdocs/soft-lingerie.com` usa `npx pm2 list`. Verifica una instancia estable de `soft-lingerie-correo` y su historial. El panel solo refleja configuración de Next.js. [Perfil tsx](scripts/tsconfig.notifications.json), `EMAIL_BATCH_SIZE=5` y `EMAIL_INTERVAL_SECONDS=60`.

Con permiso pausa mediante `npx pm2 stop soft-lingerie-correo`. El disparador sigue encolando. Editar `.env` no detiene procesos. Revisa pendientes y modo antes de reanudar con permiso mediante `npx pm2 restart soft-lingerie-correo --update-env`. Solo si falta el proceso usa este comando.

```bash
npx pm2 start scripts/notifications-worker.sh --name soft-lingerie-correo \
  --interpreter bash --instances 1 --restart-delay 60000 \
  --kill-timeout 100000 --stop-exit-codes 0
```

Verifica estabilidad de los tres procesos y ejecuta `npx pm2 save`. Restauración automática pendiente de verificar. Al cierre la unidad estaba habilitada pero inactiva y dependía de caché npx. Comprueba `systemctl status pm2-soft-lingerie --no-pager` y procesos en el próximo reinicio programado. No reinicies para probar.

## Imágenes

`productos.imagenes_locales` referencia disco. `UPLOAD_DIR` local `./uploads`, producción absoluta y persistente fuera del repositorio. Recupera borradores ocultos desde edición.

- Sharp WebP 250 y 700 px. Hasta 8 fotos y 20 MB por petición, 5 MB y 40 MP por foto. El navegador reduce originales de hasta 100 MB.
- `429` respeta espera, 20 subidas y 120 operaciones por minuto, usuario y proceso. `507` revisa 2 GB totales, 20 MB por producto y 512 MB libres.
- Revisa `IMAGE_*` y nginx de [imágenes](scripts/nginx-image-api.conf.example) y [pagos](scripts/nginx-payment-api.conf.example). `nginx -t` antes de recarga autorizada.

## Mantenimiento

Con permiso pausa o reabre en `/admin` sin recompilar. Vista en `/mantenimiento?vista=previa`. Redirige navegación pública, incluidos rastreo y `/gracias`, y bloquea pedidos y sesiones nuevas. Conserva carrito, stock, administración, imágenes y confirmaciones previas. Mantén tres procesos PM2 activos. Correo continúa.

Comprueba en privado que `/checkout` redirija a `/mantenimiento`. Revisa `configuracion_sitio` si falta configuración. Pestañas actualizan cada 15 s y al recuperar foco. Al reabrir prueba inicio, carrito y checkout sin pagar.

## Despliegue

En Contabo conserva únicamente `soft-lingerie.com.old` como respaldo de la aplicación. No acumules copias por fecha o etapa. Modificar o sustituir `~/htdocs/deploy.sh` requiere autorización expresa independiente del permiso para desplegar.

El script original elimina el respaldo anterior, mueve la aplicación a `.old`, clona el repositorio, copia `.env` y mueve `uploads` a la nueva carpeta antes de compilar. **Solo reinicia la web.** No hay recuperación automática. Si falla, localiza las imágenes y verifica ambas carpetas antes de reintentar para evitar perder la versión anterior.

Ejecuta como `soft-lingerie` solo con autorización, `main` publicado y SQL verificado por separado. El script usa rutas relativas.

```bash
cd ~/htdocs && ./deploy.sh
```

Tras cada despliegue comprueba la versión, el estado en PM2 y el directorio real de cada proceso.

```bash
cd ~/htdocs/soft-lingerie.com
git status -sb
git log -1 --oneline
npx pm2 list
for servicio in soft-lingerie soft-lingerie-davipay soft-lingerie-correo; do
  pid=$(npx pm2 pid "$servicio")
  if [[ "$pid" =~ ^[1-9][0-9]*$ ]] && ruta=$(readlink "/proc/$pid/cwd"); then
    printf '%s  %s\n' "$servicio" "$ruta"
  else
    echo "Revisar PID o directorio de $servicio"
  fi
done
```

Los tres deben estar `online` en `/home/soft-lingerie/htdocs/soft-lingerie.com`. DaviPay y correo pueden seguir en `.old` o en una ruta `(deleted)` aunque figuren activos. Si falta un proceso o la ruta difiere, detente antes de otra rotación. Solicita permiso para recuperar o reiniciar solo los afectados y repite la comprobación.

## Diagnóstico de pagos

HTTP 200 solo confirma recepción. Compara `npx pm2 logs soft-lingerie-davipay --lines 20 --nostream` con estos avisos.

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

- `pendiente` comprueba lector. Consultas a 10, 30, 60 y 120 s desde recepción. Reserva abandonada vence a 90 s.
- `resuelta` incluye rechazo y cancelación. En aprobadas verifica `APROBADO` y `stock_descontado=true`.
- `revision` contrasta con Apify aunque `en_revision` sea falso. Último motivo por aviso, `notice` por factura, transacción o importe discrepante y `timeout` por espera agotada. Avisos tardíos pueden reactivar consultas. Alertas fallidas reintentan cada cinco minutos.

Si falla el lector conserva cola y registros, pide pausa si hay riesgo y recupera con igual ambiente y comercio. Nunca cobres para probar.

### Conciliación individual DaviPay

Caso cerrado, [SQL instalado](scripts/sql/2026-12-19-conciliacion-davipay.sql). En `HOSTED` una referencia recibió dos IDs. Apify aprobó el segundo. Se verificaron un abono, una aprobación, ambos IDs, dos avisos resueltos, stock descontado, aviso interno aceptado y un correo ENVIADO. No repetir ni automatizar la sustitución.

#### Procedimiento para un caso nuevo

1. Confirma abono único sin reversión ni disputa. Contrasta comercio, ambiente, factura, referencia, moneda e importe. Ante dudas consulta a [DaviPay](https://www.davipay.com/contacto/). Sin aprobación manual ni nuevo pago.
2. Con permiso sustituye `null` del primer CTE del [diagnóstico](scripts/sql/2026-12-19-verificar-conciliacion.sql) por ID interno. Exige venta pendiente, intento `PENDING` con `VERIFICATION_REQUIRED`, dos avisos estables en revisión, una referencia, dos transacciones y una coincidencia con ID guardado. Verifica disponibilidad por talla, sin descuento ni correos de compra. Guarda versión inicial. Detente ante diferencias.
3. Como usuario de tienda en raíz desplegada define en privado `INTENTO`, `VERSION` e `IMPORTE` en pesos enteros. Consulta Apify sin bandera ni escrituras.

```bash
NODE_ENV=production NODE_PATH="$PWD/node_modules/next/dist/compiled" \
node --env-file=.env --conditions=react-server --import tsx scripts/conciliar-davipay.ts \
  "${INTENTO:?}" "${VERSION:?}" "${IMPORTE:?}"
```

4. Solo con `detalle_verificado` y **permiso expreso para ese pedido**, agrega `--conciliar-cobro-unico-confirmado`. El [servidor](modules/payments/server/conciliacion.ts) reconsulta Apify. La RPC bloquea venta e intento, valida versión y reserva ambos IDs. Relee antes de [approveOrder](modules/checkout/server/approval.ts). Puede generar avisos y correo reales. Cierra avisos solo tras confirmar aprobación y descuento.
5. Repite diagnóstico. Verifica venta `APROBADO`, intento `APPROVED` sin revisión, dos IDs históricos, dos avisos resueltos, un descuento por pedido, tallas, evento único y estado del correo. `avisoAceptado` indica aceptación interna, `null` significa que esa ejecución no generó aviso.

**Interrupción**. Consulta sin bandera con versión original. Termina ante `ya_finalizada`. Con `continuacion=true` revisa estado y solicita permiso para retomar. Detente ante evidencia distinta, reservas activas, errores o stock insuficiente. Nunca edites filas ni fuerces reenvíos.

[Reversión](scripts/sql/rollback/2026-12-19-conciliacion-davipay.sql) con permiso y sin escrituras. Sin uso retira estructuras. Con historial deshabilita conciliaciones y conserva identidades, decisiones y cierre. No reinstales sobre estructuras conservadas. No revierte ventas, inventario ni correos.

## Pruebas locales

PowerShell desde raíz con datos ficticios, sin variables de producción ni cargas a Supabase. Elige según cambios.

```powershell
npm run test:payments
npm run test:maintenance
npm run test:images
node --import tsx --test --test-reporter=spec (Get-ChildItem tests/payments/*.test.ts).FullName
node node_modules/typescript/bin/tsc --noEmit --incremental false
node node_modules/eslint/bin/eslint.js modules/payments tests/payments
```

- [PGlite](scripts/stock-migration.test.cjs) temporal con `node --test scripts/stock-migration.test.cjs tests/payments/history.test.cjs scripts/maintenance-migration.test.cjs`.
- Simulador Windows con PostgreSQL 17 temporal, Next detenido y puerto 3000 libre. Ejecuta `node scripts/davipay-local.mjs` y abre [checkout](http://127.0.0.1:3000/checkout) manualmente o añade `--check --browser-check`.
- Edge sin red y Playwright Core en `%TEMP%/soft-checkout-preview` para vistas y paneles. `node tests/payments/preview/smart-checkout.mjs` valida carrito y fin de consultas en revisión.
- Transportadoras con `node --test tests/transportadoras-api.test.mjs` simulado, `node --test --test-concurrency=1 tests/transportadoras.test.mjs` en PostgreSQL 17 temporal y `node tests/transportadoras-panel.mjs`.
- Correo con SMTP simulado. La última línea usa PostgreSQL 17 temporal e incluye [eventos](tests/notifications/events.mjs) y [conciliación](tests/payments/conciliacion.mjs). Para esta última también sirve `node --test tests/payments/postgres-concurrency.test.mjs`.

```powershell
$env:TSX_TSCONFIG_PATH="$PWD/scripts/tsconfig.notifications.json"
node --import tsx --test tests/notifications/admin.test.ts tests/notifications/templates.test.ts tests/notifications/processor.test.ts
node --import tsx tests/notifications/preview.mjs
node tests/notifications/panel.mjs
Remove-Item Env:TSX_TSCONFIG_PATH
node --test --test-concurrency=1 tests/notifications/queue.test.mjs tests/payments/postgres-concurrency.test.mjs
```

## Mejoras por evaluar

Mide LCP de portada y revisa URL canónicas por variante antes de filtros, categorías indexables y compra móvil.
