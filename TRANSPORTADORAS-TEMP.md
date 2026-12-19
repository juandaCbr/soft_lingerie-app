<!-- Fase 7. Bitácora temporal para coordinar catálogo, migración y rastreo en Next.js, Supabase y React Email. Sin datos privados ni permisos de ejecución. -->
# Soft Lingerie · Transportadoras y rastreo

**Último avance · 19 dic 2026.** 7.6 validada localmente. SQL de 7.2 y 7.5 aplicado y verificado por el propietario. No repetir. Cambios de aplicación sin publicar. Pendientes autorizaciones de commit, push y 7.7 con despliegue. Hasta actualizar el panel instalado, evitar renombrar o desactivar empresas de la lista fija.

## Continuidad

Empieza con `git status -sb`. Sigue [AGENTS.md](AGENTS.md) y consulta solo las secciones pertinentes del [manual](README.md). Lee el último avance, los acuerdos y la etapa autorizada. Respeta cambios ajenos. El plan no concede permisos.

Al terminar cada etapa o interrumpirla, reemplaza el último avance y agrega una línea al registro con fecha, etapa, resultado, pruebas, pendientes y siguiente permiso. Distingue preparado, probado localmente, aplicado y desplegado. Usa conteos agregados, sin datos de clientes, guías, secretos ni salidas crudas.

Solicita autorización para avanzar de etapa, intervenir en Supabase, aplicar SQL, hacer merge, desplegar o intervenir en producción. Commit y push requieren indicaciones expresas por separado. Confirma entorno antes de desarrollo o compilación. Solo datos ficticios y SMTP simulado en pruebas locales. Conserva las restricciones de correo de AGENTS.md.

## Acuerdos de diseño

- `transportadoras.id` será integer GENERATED ALWAYS AS IDENTITY desde 1. Reservar 0 con OVERRIDING SYSTEM VALUE para Domicilio Local, sin URL, protegido contra eliminación, desactivación y cambio de identidad. Usar una constante compartida y comprobaciones explícitas de nulidad.
- Catálogo con nombre único, URL HTTPS opcional, activa y fechas de creación y actualización. Desactivar conserva el historial. Validar enlaces en servidor y al renderizar. Sin API ni scraping de transportadoras.
- `ventas_realizadas.transportadora_id` será FK integer nullable con ON DELETE RESTRICT. NULL queda para pedidos sin asignar, 0 para locales y positivos para comerciales. Nunca usar 0 por defecto. La FK será la fuente de verdad. Conservar `empresa_envio` histórico y `numero_guia`. Derivar el nombre del catálogo para escrituras nuevas. Evitar discrepancias durante la transición entre versiones.
- Centralizar la URL en el catálogo. La tienda consulta el enlace vigente. El evento nacional guarda nombre, guía y URL al encolarse. El correo abre directamente la transportadora, con guía seleccionable e instrucciones para pegarla. El botón de copiar sigue en la web por las limitaciones de JavaScript en correo. Sin URL válida, omitir el botón externo. Mantener la consulta de la tienda en los demás correos y ocultar la guía interna local.

## Etapas y criterios de cierre

### 7.1 · Auditoría de solo lectura

- Revisar `app/admin/pedidos/page.tsx` (lista fija y escritura de despacho), `app/rastreo/page.tsx` (enlaces fijos y copia), `app/lib/referencia-pedido.ts`, `app/api/cron/rastreo/route.ts`, `modules/notifications/templates.tsx`, pruebas y `scripts/sql/2026-12-19-eventos-correo.sql`. Buscar otras referencias, permisos, disparadores y consumidores. Consultar en README las secciones de pedidos, correos y pruebas según corresponda.
- Preparar consultas de diagnóstico agregadas para el propietario. Sin ejecutarlas en Supabase sin autorización. Contrastar esquema instalado, distribución por empresa y estado, vacíos, variantes, domicilios y presencia de guía. No mostrar guías. Verificar páginas oficiales de seguimiento de Interrapidísimo, Servientrega, Envía y Coordinadora antes de proponer enlaces.
- Entregar mapa de equivalencias, excepciones y orden de transición y reversión. Resolver con el propietario «Otro», desconocidos y despachos sin empresa. No inferir equivalencias ambiguas. Si faltan resultados reales, dejar la auditoría pendiente.

### 7.2 · Catálogo y migración histórica

Preparar una migración nueva y reversión. Probar primero en PostgreSQL temporal. Crear catálogo, restricciones, permisos mínimos y FK. Migrar en transacción por equivalencias verificadas, sin asumir IDs comerciales. Conservar el texto original. Bloquear el cierre ante asignaciones pendientes o inconsistencias. Comparar totales, relaciones, estados, guías, inventario y cola antes y después. No tocar estados de pago o logística ni repetir SQL instalado. Prever despachos concurrentes y clientes antiguos hasta el cambio de versión. Aplicación real solo con permiso específico.

### 7.3 · Administración

Crear listado, alta, edición, prueba del enlace y activación con protección del registro local. Verificar sesión y perfil administrativo antes del cliente privilegiado. Probar acceso denegado, duplicados, URL inválida y desactivación sin pérdida histórica.

### 7.4 · Despachos

Reemplazar la lista fija por comerciales activas. Validar ID, actividad y guía al guardar. Mantener la acción local separada con ID 0. Guardar FK y nombre coherentes en la misma operación del despacho. Verificar que pedidos históricos sigan visibles incluso con empresa inactiva.

### 7.5 · Correo y rastreo

Actualizar la función de eventos mediante migración incremental y adaptar plantillas HTML, texto, muestras y vistas previas. Preservar disparador transaccional, unicidad, cuota y worker. Admitir eventos anteriores sin URL. Sustituir enlaces fijos de la tienda y evitar botones vacíos. Probar copia en web y ambos despachos. Sin reencolar ni reenviar.

### 7.6 · Validación integral

Ejecutar pruebas pertinentes del manual, TypeScript y ESLint sobre cambios. Verificar migración y reversión, compatibilidad entre versiones, permisos, pedidos sin asignar, ID 0, nacionales con y sin URL, empresas inactivas y correos anteriores. Confirmar cero eventos retroactivos y un solo despacho por venta. Registrar resultados y límites de la validación.

### 7.7 · Despliegue y cierre

Con autorizaciones explícitas, seguir el orden validado, comprobar integridad y los tres procesos de PM2 según el manual. No repetir migraciones ya aplicadas. Al cierre autorizado, integrar operación, SQL y pruebas en README.md y reglas permanentes en AGENTS.md. Verificar enlaces y cobertura antes de eliminar este archivo temporal en el mismo cambio documental.

## Hallazgos 7.1

- Sin catálogo ni FK. `empresa_envio` admite NULL y tiene Interrapidisimo por defecto. Proponer retirar ese valor para altas nuevas al validar compatibilidad. Si aparecen casos ambiguos en otro corte, detener la asignación y consultar.
- RLS activa en ventas y cola, sin filtro para la sesión de diagnóstico. Coexisten políticas permisivas y restrictivas. Verificar acceso efectivo por rol antes de migrar. Activos los disparadores de aprobación, protección y correo. La protección compara la fila sin mencionar la FK. Índice único de eventos válido.

- Corte del propietario, 163 ventas visibles. 119 aprobadas con guía: 30 locales (23 entregadas, 7 enviadas) y 89 Interrapidisimo nacionales (49 entregadas, 40 enviadas). Sin Otro ni desconocidas. Las 44 restantes están PREPARANDO/PENDIENTE sin guía con Interrapidisimo (12 locales, 32 de otra zona). El propietario aprobó dejar la FK en NULL en las 44 hasta el despacho y conservar el texto histórico.

- Panel con escritura directa y opción local también en el selector nacional. Web por ciudad, correo por empresa y ciudad para local. Cron simulado. Revisar RLS, lectura histórica y la comparación de fila de `proteger_pedido_pago` que podría bloquear la FK.
- Candidatos por texto exacto y destino compatible: Interrapidisimo → [Inter Rapidísimo](https://interrapidisimo.com/sigue-tu-envio/), [Servientrega](https://www.servientrega.com/), Envía o Envia → [Envía](https://envia.co/), [Coordinadora](https://coordinadora.com/rastreo/rastreo-de-guia/). Domicilio Local en Valledupar → 0. Sin asignación → NULL. Revisar variantes, Otro, desconocidas, despachos incompletos y conflictos de zona o guía.
- Orden futuro sujeto a permiso. Validar protección y compatibilidad de clientes antiguos, agregar catálogo y FK, conciliar históricos sin tocar estados, cambiar escrituras y consumidores. Para revertir, pausar despachos, recuperar consumidores y escrituras anteriores, reconciliar texto y restaurar protecciones antes de retirar dependencias nuevas. Conservar cola e historial.

## Registro breve

- 19 dic 2026 · 7.6 · Pasaron 199 pruebas (76 de flujo, inventario, historial y API, 82 de pagos, 15 de correo y 26 de PostgreSQL), ocho vistas y paneles sin red, TypeScript y revisión de diferencias. ESLint en 19 archivos sin hallazgos nuevos, persisten 14 errores y 5 advertencias en Pedidos. [Integración UUID](tests/notifications/events.mjs) con cola del proyecto en PostgreSQL temporal confirmó cero eventos retroactivos, un despacho por venta, compatibilidad y reversión sin alterar mensajes. Sin compilación de producción, SMTP real ni acceso a Supabase. Pendiente permiso para 7.7.

- 19 dic 2026 · 7.5 · El propietario informó éxito de la migración y seis controles positivos en Supabase. La reversión es solo de contingencia. Sin despliegue ni avance a 7.6.

- 19 dic 2026 · 7.5 · Web con URL vigente y copia, correo nacional con URL al encolar. Pasaron TypeScript, ESLint de 7.5, 15 pruebas de correo, ocho vistas y rastreo en Edge sin red. PostgreSQL 17 temporal con cola simulada, sin retroactivos. Con permiso, [migrar](scripts/sql/2026-12-19-rastreo-correo.up.sql) antes de desplegar y [verificar](scripts/sql/2026-12-19-verificar-rastreo-correo.sql) seis valores verdaderos. [Reversión](scripts/sql/2026-12-19-rastreo-correo.down.sql) solo tras retirar consumidores nuevos y antes de revertir 7.2. Sin SMTP real, aplicación ni despliegue.

- 19 dic 2026 · 7.4 · Selector de comerciales activas, acción local con ID 0 y escritura condicional mediante API y disparador existente. Pasaron TypeScript, cinco pruebas de API simulada, Edge sin red y PostgreSQL temporal (concurrencia, historial y un evento por despacho). ESLint sin incidencias nuevas, persisten 14 errores y 5 advertencias previos en Pedidos. Sin cambios en Supabase, rastreo ni correo.

- 19 dic 2026 · 7.3 · Panel y API de transportadoras con control administrativo, enlace opcional y registro local protegido. Pasaron TypeScript, ESLint, API simulada, Edge sin red y PostgreSQL 17 temporal con historial tras desactivación. Sin pruebas contra Supabase ni despliegue.

- 19 dic 2026 · 7.2 cerrada · Consulta probada en PostgreSQL 17 temporal. En Supabase, 163 ventas (30 locales, 89 comerciales y 44 sin asignar), cero inconsistencias y seis controles positivos de visibilidad, catálogo, FK, disparadores, RLS e índice de correo. Sin avance a 7.3.

- 19 dic 2026 · 7.2 · Ejecución informada por el propietario tras las pruebas locales. Falta contrastar el resultado real con el corte de 163 ventas. Sin despliegue por el asistente.

- 19 dic 2026 · 7.2 · [Migración](scripts/sql/2026-12-19-transportadoras.up.sql) y [reversión](scripts/sql/2026-12-19-transportadoras.down.sql) validadas con [PostgreSQL 17 temporal](tests/transportadoras.test.mjs) y ESLint. 163 ventas ficticias (30/89/44), cola simulada sin retroactivos, bloqueo concurrente y protección de pagos restaurada. Antes de aplicar, respaldo, nuevo corte y ventana sin escrituras. Mantener Interrapidisimo para clientes anteriores. Reversión automática limitada al catálogo inicial sin cambios.

- 19 dic 2026 · 7.1 cerrada · Dos consultas probadas localmente y ejecutadas por el propietario. 163 ventas conciliadas, sin excepciones pendientes en este corte. Sin cambios funcionales ni despliegue. Pendiente permiso para 7.2.

- 19 dic 2026 · 7.1 parcial · Decisión registrada y consultas separadas sin cambiar el SQL validado. Falta el resultado de esquema. Sin aplicación ni permiso para 7.2.

- 19 dic 2026 · 7.1 parcial · Conciliados los seis grupos (30 + 89 + 44 = 163). Falta contrastar esquema y acordar tratamiento de pendientes antes de solicitar 7.2.

- 19 dic 2026 · Preparación · Plan y decisiones registrados. Sin cambios funcionales. Pendiente 7.1.
- 19 dic 2026 · 7.1 parcial · Ambos SELECT validados en PostgreSQL 17 temporal de solo lectura con datos ficticios. Pendientes contraste real y excepciones. Nada aplicado ni desplegado. 7.2 requiere autorización.

## Prompt de continuidad

> Empieza con `git status -sb`. Sigue AGENTS.md. Lee en TRANSPORTADORAS-TEMP.md el último avance, continuidad, acuerdos y solo la etapa autorizada. Consulta README.md por sección. Trabaja únicamente en la etapa que autorizo en este mensaje. Si falta, confirma el alcance antes de avanzar. Actualiza la bitácora y resume pruebas y pendientes. Sin permisos implícitos.
