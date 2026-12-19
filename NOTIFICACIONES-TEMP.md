<!-- Plan temporal de correos posmigración. Guía de continuidad para Next.js, Supabase, PM2 y Hostinger. Fase 5 local. Sin secretos ni permisos de ejecución. -->
# Soft Lingerie · Correos de pedidos

**Último avance · 19 dic 2026.** Fases 1 a 4 publicadas en `feature/notificaciones-correo` (fe122c0, cadd392, 1ca4a5c y 8ce95b1). Fase 5 terminada solo en local, sin commit ni push. Pendiente autorización para fase 6. Sin cambios en Supabase, PM2 ni producción. Sin envíos reales.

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
- Supabase Free y Hostinger Free Business, menos de 10 ventas/día. Verificar límite efectivo en hPanel (referencia 100 por buzón en 24 h móviles) y egress en Billing → Usage. Contar envíos de la app de forma persistente, alertar a 60 y pausar a 80 sin gastar intentos. Reservar margen para uso manual.
- Un worker secuencial cada 60 s, hasta 5 mensajes por lote. Reclamar con RPC atómica y `FOR UPDATE SKIP LOCKED`, liberar la transacción antes de SMTP y validar bloqueo al finalizar. Reintentar fallos temporales tras 1, 5, 15 y 60 min según `max_intentos` del tipo (5 intentos totales por defecto). Fallo permanente a FALLIDO. Aceptación incierta a REVISION para evitar reenvíos duplicados.
