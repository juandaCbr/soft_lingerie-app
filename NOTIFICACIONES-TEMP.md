<!-- Plan temporal de correos posmigración. Guía de continuidad para Next.js, Supabase, PM2 y Hostinger. Fase 6 de verificación. Sin secretos ni permisos de ejecución. -->
# Soft Lingerie · Correos de pedidos

**Ajuste de fase 6.** El correo de entrega incluye cuidados generales para todas las prendas sin presuponer una etiqueta de lavado. Las cinco pruebas de plantillas pasaron, incluida la verificación de HTML y texto plano.

**Último avance · 19 dic 2026.** Fases 1 a 5 publicadas en `feature/notificaciones-correo` (fe122c0, cadd392, 1ca4a5c, 8ce95b1 y 36bc599). Fase 6 en curso. Terminó la validación local autorizada. SQL de fases 1 y 5 instalado por el propietario. Prueba de compra recibida en Gmail. Sin despliegue, worker ni eventos automáticos.

- Fase 6 local sobre `36bc599`. 95 pruebas aprobadas sin omisiones. Pagos 44, inventario 13, correo 13 y PostgreSQL 17 temporal 25 (cola y concurrencia de pagos). TypeScript sin emisión y ESLint de los 21 archivos TS, TSX y MJS afectados pasaron.
- Edge sin red verificó las ocho vistas con imágenes bloqueadas y el panel con API simulada. Comprobación adicional de la ruta con dependencias simuladas para 401/403, filtros, origen cruzado, bloqueo de prueba fuera del modo autorizado y vista previa sin SMTP. El worker arrancó en pausa. Envíos desactivados, modo de prueba activo y límites 60/80. Credenciales y destino de prueba configurados en .env local.
- Compilación aislada de `36bc599` con Node 22 y Next en copia temporal sin .env, Supabase simulado en localhost y correo desactivado. 42/42 páginas generadas, panel y API incluidos en la salida. Copia retirada. No valida datos reales ni integración desplegada.
- Lectura inicial de OpenAPI de Supabase confirmó ventas UUID, detalle JSONB, columnas de pedidos y RPC de aprobación, stock y archivado.
- El propietario instaló manualmente `2026-12-18-notificaciones.sql` y `2026-12-19-admin-correo.sql` en Supabase. No repetirlos. Verificados por API los cuatro tipos activos, las seis RPC expuestas y la columna reactivado_en. El contador de la aplicación devolvió 0 en las últimas 24 horas. HEAD sin filas confirmó lectura anónima denegada en las tres tablas y lectura directa denegada al servidor en notificaciones_pruebas. Ese control fue anterior a la prueba SMTP. No instalar el disparador de eventos sin autorización independiente.
- MX y SPF de Hostinger presentes, DMARC en observación. Los tres CNAME DKIM resuelven a Hostinger. A publica clave, B y C no publican clave activa. Autenticación SMTP por TLS 465 verificada. Hostinger aceptó una única prueba autorizada de compra ficticia. El contador pasó de 0 a 1 de 80. La captura muestra el correo en Recibidos con logo, detalle y total legibles. El producto ficticio usa la imagen de respaldo. El pie no se ve completo. El propietario confirmó en Gmail que SPF, DKIM y DMARC dieron PASS para este mensaje.
- La tarjeta de correos quedó junto a Colores en el panel local. Validación directa de PostgREST con cuatro consultas GET correctas. Historial y filtro sin filas, cuatro tipos disponibles y consumo de una prueba. Las cuatro vistas ficticias se generaron en HTML y texto con enlaces de rastreo y WhatsApp.
- La captura del panel local autenticado confirma la carga de datos en Next. Envío desactivado, consumo 1/80, aviso a 60 e historial vacío porque la prueba se registra aparte. El propietario aprobó las vistas previas de compra, despacho nacional, despacho local y entrega. Validación local completada. El propietario autorizó integrar la rama en main. El despliegue sigue pendiente.
- La captura de hPanel aportada por el propietario confirma el límite del plan de Hostinger de 100 envíos cada 24 horas. No muestra el consumo actual ni el estado del buzón. El SQL de eventos, despliegue, envíos adicionales y activación requieren autorización independiente. Mantener la fase abierta.
- Supabase Free según capturas del 19 dic 2026, ciclo del 1 dic al 1 ene 2027. La organización usó 0,32 de 5 GB de transferencia saliente sin caché y promedió 0,18 de 1 GB de almacenamiento. La base de SoftLingerie Project ocupa 30,39 MB de 0,5 GB. Sin excesos registrados. Estas cifras son previas a la activación del worker.

- Panel en `app/admin/notificaciones/page.tsx`, enlace desde `app/admin/page.tsx` y API en `app/api/admin/notificaciones/route.ts` con sesión y perfil administrativo. Historial paginado por estado y tipo, configuración, cuota y vistas móvil, escritorio y texto. `next.config.ts` deja el renderizador en Node. `modules/notifications/admin.ts`, `sample.ts` y `alerts.ts` validan ajustes, generan ejemplos y limitan alertas ntfy/Pushover del worker por proceso. Al reiniciar se restablece la ventana de alertas.
- `scripts/sql/2026-12-19-admin-correo.sql` requiere la fase 1 y es necesario para panel y worker antes de activarlos. Una reactivación manual por FALLIDO, conservando intentos y bloqueando correos con envío posterior o aceptación incierta. La RPC de consumo incluye las reservas de prueba, incluso fallidas, en una tabla privada que solo registra la hora. Máximo una prueba por minuto. Confirmación explícita con SMTP habilitado en modo prueba y destino exclusivo del servidor. Sin cambios en .env durante esta fase.
- Pruebas locales con el TSX_TSCONFIG_PATH de fase 3. 13/13 en `admin.test.ts`, `processor.test.ts` y `templates.test.ts` de tests/notifications. `node --test tests/notifications/queue.test.mjs` pasó en PostgreSQL temporal con permisos, cuotas y concurrencia. `node tests/notifications/panel.mjs` pasó en Edge sin red con API simulada. Worker desactivado, TypeScript, ESLint y git diff --check verificados. Pendientes integración real de Next y PostgREST, alertas externas y prueba SMTP autorizada.

- `scripts/sql/2026-12-19-eventos-correo.sql` requiere la cola de fase 1 y las protecciones de SC1. El trigger AFTER UPDATE encola dentro de la transacción de venta. Cubre aprobación de servidor manual o automática, despacho nacional con guía, domicilio local sin guía visible y entrega. Sin carga retroactiva, SMTP ni cambios en stock o avisos internos. Omite contactos inutilizables, referencias ausentes y confirmaciones sin productos.
- `tests/notifications/events.mjs` integrado en `tests/payments/postgres-concurrency.test.mjs`. PostgreSQL 17 temporal pasó 24/24, incluida reversión, rechazo de aprobación desde cliente, aprobación tardía archivada concurrente, descuento único, repetición y cambio de modalidad. `npm run test:payments` pasó 44/44 y `node --test scripts/stock-migration.test.cjs` pasó 13/13. ESLint y git diff --check sin errores.
- Fase 6. Instalar el trigger únicamente cuando se autorice activar la captura de eventos. El worker desactivado conserva la cola, pero no impide encolar. Verificar antes los roles, las columnas y los estados del esquema remoto.

- `modules/notifications/templates.tsx` genera HTML y texto con `@react-email/render`, logo original, miniatura del VPS o respaldo, rastreo por referencia y WhatsApp del sitio. Se conectó al worker. El entorno local privado conserva envíos desactivados y modo de prueba, sin contraseña SMTP ni destino de prueba. No versionarlo.
- Contrato para fase 4. Todas requieren `referencia`. Compra requiere `direccion` completa, `envio`, `total` en COP enteros y `productos` sin línea de envío, con `nombre`, `talla`, `color`, `cantidad`, `precio_unitario` y ruta local `thumb` opcional. Nacional requiere `transportadora` y `guia`. Usar datos validados por el servidor.
- Pruebas de fase 3. En PowerShell definir `$env:TSX_TSCONFIG_PATH="$PWD/scripts/tsconfig.notifications.json"` sin condición react-server para React DOM. `node --import tsx --test tests/notifications/templates.test.ts tests/notifications/processor.test.ts` pasó 10/10. `node --import tsx tests/notifications/preview.mjs` pasó 8 vistas en Edge sin conexión con imágenes bloqueadas a 320 y 1280 px. Enlaces validados por estructura, sin consultas externas. TypeScript aprobado y arranque del worker desactivado comprobado.

- `app/lib/mail-config.ts` valida el entorno privado. `modules/notifications/` separa repositorio, procesador y SMTP. Nodemailer y sus tipos declarados en package.json y package-lock.json.
- `scripts/notifications-worker.ts` y `.sh` para una sola instancia PM2. El worker termina sin consultar la cola si está desactivado o en pruebas. No iniciar en PM2 todavía.
- Se cuentan aceptaciones confirmadas en las últimas 24 h por `enviado_en` al iniciar cada lote y se actualiza el consumo en memoria antes de reservar otro mensaje. Los casos inciertos pasan a revisión y detienen el lote. El conteo excluye esos casos y los envíos manuales. Verificar consumo del buzón antes de activar.
- Pruebas locales con SMTP y repositorio simulados, 5/5 aprobadas. Cubren aislamiento, configuración, cuota, reinicio, errores y cierre fallido. TypeScript sin emisión y ESLint de los archivos TS afectados pasaron. En PowerShell usar `$env:NODE_PATH="$PWD/node_modules/next/dist/compiled"; node --conditions=react-server --import tsx --test tests/notifications/processor.test.ts`. Pendiente validar integración PostgREST y SMTP real con autorización.

- `scripts/sql/2026-12-18-notificaciones.sql` prepara tablas, cuatro tipos, índices, RLS y RPC de servidor. UUID verificado en `scripts/sql/instalacion/SC1-supabase.sql`. Confirmar el esquema remoto antes de instalar en fase 6.
- `node --test tests/notifications/queue.test.mjs` pasó en PostgreSQL 17 temporal (1/1). Verificó permisos, duplicados concurrentes, despacho único, reservas simultáneas, orden, vencimiento, reintentos e historial al borrar la venta.
- Fase 2. Comprobar cuota antes de cada reserva individual. Limitar SMTP a menos de dos minutos por reserva. Vencimiento o aceptación incierta pasan a REVISION y bloquean eventos posteriores. El siguiente ciclo cancela pendientes de ventas eliminadas y conserva el historial sin FK asociada.
- Fase 4. Se revisaron la aprobación automática en `approveOrder`, la manual en `venta-marcar-pagada` y los cambios de `estado_logistico` en el panel. Encolar al cambiar el estado, independientemente del reintento de stock. Aún no se conectaron eventos.

## Cómo retomar

1. Ejecutar `git status -sb`. Leer `AGENTS.md` y las secciones de requisitos SQL, pagos DaviPay, pedidos e inventario y pruebas locales de `README.md`. Respetar cambios ajenos.
2. Confirmar la fase autorizada. Pedir permiso antes de avanzar de fase, tocar Supabase, aplicar SQL, enviar correos reales, desplegar o intervenir producción. Commit y push requieren instrucciones expresas por separado.
3. Al cerrar cada etapa, marcarla y actualizar el avance superior con archivos, pruebas, resultados, pendientes y siguiente paso. No guardar datos reales ni secretos. Tras la validación final, trasladar la operación estable al README y retirar este archivo con autorización.

## Fases y criterios de cierre

- [x] **1 · Cola SQL local.** Tipo de venta y rutas revisados. SQL preparado y probado en PostgreSQL temporal. Sin instalar en Supabase.
- [x] **2 · Configuración y procesamiento.** Configuración, repositorio, SMTP, procesador y worker independientes preparados y probados localmente con simulaciones.
- [x] **3 · Cuatro plantillas.** HTML adaptable y texto plano preparados y probados con datos ficticios.
- [x] **4 · Eventos.** Integración transaccional preparada y probada en PostgreSQL temporal. Regresión de pagos e inventario aprobada.
- [x] **5 · Administración.** Panel, permisos, cuota, alertas, vistas previas y prueba controlada implementados localmente. Validación de envíos reales pendiente de fase 6.
- [ ] **6 · Validación y activación.** Ejecutar pruebas del módulo, `npm run test:payments`, TypeScript y ESLint de archivos afectados. Confirmar entorno antes de desarrollo o compilación. Verificar cuotas, remitente y DNS del dominio. Con permisos correspondientes, instalar SQL, desplegar desactivado, probar buzón autorizado y habilitar gradualmente. Para pausar, desactivar el worker y conservar pendientes.

## Contrato de datos y eventos

- `notificacion_tipos` — `id` SMALLINT PK, `codigo` TEXT UNIQUE NOT NULL, nombre, descripción, asunto, plantilla, activo, prioridad, max_intentos y creado_en. **Sin ENUM de tipo.** Configuración dinámica por registro.
- `notificaciones_cola` — id identity, venta_id FK, tipo_id FK, destinatario, datos JSONB mínimos del evento, estado, intentos, proximo_intento, bloqueo_id UUID, bloqueado_hasta, ultimo_error sanitizado, mensaje_id, creado_en y enviado_en. Usar TIMESTAMPTZ. Generar HTML en VPS. Evitar duplicar imágenes y exponer datos personales. Sin purga automática.
- Único ENUM `notificacion_estado` — PENDIENTE, PROCESANDO, ENVIADO, REINTENTO, FALLIDO, CANCELADO, REVISION. ENVIADO indica aceptación SMTP. Garantizar unicidad por venta y evento lógico, incluyendo un solo despacho entre ambas modalidades. Sin notificaciones retroactivas.

| Código | Plantilla | Prioridad | Disparador y contenido |
|---|---|---:|---|
| COMPRA_CONFIRMADA | compra_v1 | 1 | Primera aprobación del servidor. Referencia, productos con miniatura discreta del VPS (opción C), talla, color, cantidad, precios, envío, total COP, dirección y rastreo. |
| DESPACHO_NACIONAL | despacho_nacional_v1 | 2 | Paso a ENVIADO con transportadora y guía. Mostrar ambas y enlace de seguimiento. |
| DESPACHO_LOCAL | despacho_local_v1 | 2 | Salida con domiciliario en Valledupar. Sin guía. Recordatorio de estar pendiente del teléfono. |
| PEDIDO_ENTREGADO | entrega_v1 | 3 | Paso confirmado a ENTREGADO. Agradecimiento, cuidados y soporte. No inferir entrega por tiempo. |

Revisar `modules/checkout/server/approval.ts`, `/api/admin/venta-marcar-pagada` y `app/admin/pedidos/page.tsx`. Preservar idempotencia, stock y avisos internos de `app/lib/notificaciones-venta.ts`. Nunca acreditar desde navegador. Respetar el orden por venta.

Usar logo original, fondo `#fdf8f6`, acento `#4a1d44`, Playfair Display e Inter con fuentes de respaldo, ancho máximo 600 px, WhatsApp y asuntos discretos. Revisar `app/lib/image-helper.ts` para miniaturas con URL pública absoluta y respaldo.

## Entorno y operación

Valores iniciales propuestos. Mantener credenciales solo en servidor, fuera de Git y sin prefijo `NEXT_PUBLIC_`. Confirmar buzón y dirección de prueba antes de habilitar.

```dotenv
MAIL_MAILER=smtp
MAIL_HOST=smtp.hostinger.com
MAIL_PORT=465
MAIL_USERNAME=pedidos@soft-lingerie.com
MAIL_PASSWORD=""
MAIL_ENCRYPTION=ssl
MAIL_FROM_ADDRESS=pedidos@soft-lingerie.com
MAIL_FROM_NAME="Soft Lingerie"
EMAIL_ENABLED=false
EMAIL_TEST_MODE=true
EMAIL_TEST_ADDRESS=""
EMAIL_DAILY_LIMIT=80
EMAIL_WARNING_LIMIT=60
EMAIL_BATCH_SIZE=5
EMAIL_INTERVAL_SECONDS=60
```

- TLS inmediato en 465. Desactivado conserva pendientes. En pruebas procesar solo datos ficticios aislados y bloquear sin destinatario autorizado. Nunca consumir la cola real en pruebas.
- Supabase Free y Hostinger Free Business, menos de 10 ventas/día. Comparar la transferencia saliente en Supabase Billing → Usage tras activar el worker. Contar envíos de la app en ventanas móviles de 24 horas, alertar a 60 y pausar a 80 sin gastar intentos. El margen previsto de 20 mensajes incluye el uso manual del buzón.
- Un worker secuencial cada 60 s, hasta 5 mensajes por lote. Reclamar con RPC atómica y `FOR UPDATE SKIP LOCKED`, liberar la transacción antes de SMTP y validar bloqueo al finalizar. Reintentar fallos temporales tras 1, 5, 15 y 60 min según `max_intentos` del tipo (5 intentos totales por defecto). Fallo permanente a FALLIDO. Aceptación incierta a REVISION para evitar reenvíos duplicados.
