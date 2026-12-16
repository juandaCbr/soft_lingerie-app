<!-- Fase 13. Contrato de inicio con sesión de checkout y bloqueo de venta. Solo probado en PostgreSQL temporal. -->
<!-- Fase 2. Guía de persistencia y pruebas sobre PostgreSQL aislado. Sin autorización de despliegue. -->
# Historial de pagos

La migración propuesta está en `scripts/sql/2026-12-15-historial-pagos.sql`. La tienda aún no la utiliza. El esquema requiere los roles de Supabase y las columnas de ventas usadas por el checkout. La relación usa una referencia textual única, sin depender del tipo de la clave interna de la venta.

## Flujo del servidor

**Actualización de fase 13 para el paso 2.** Con el SQL local `scripts/sql/2026-12-16-inicio-pago-verificado.sql`, la entrada del servidor pasa a ser `iniciar_intento_pago_verificado`. La función de fase 2 descrita abajo queda como implementación interna sin permiso directo para service_role. Ambas deben tener el mismo propietario. No se ha conectado el checkout ni aplicado este cambio en Supabase.

El servidor debe validar la sesión con `readSession` y pasar como último parámetro `p_version_pedido` el objeto exacto que acaba de verificar, con todas las columnas de `sessionFields`, incluidos los valores nulos. Nunca reconstruirlo desde el navegador ni hacer una lectura intermedia para sustituir la versión firmada. La RPC compara los datos bajo bloqueo. Si detecta un cambio, volver a validar el pedido y su autorización antes de iniciar un pago. No registrar la proyección ni el cuerpo de la llamada.

El orden local probado fue historial, aprobación e inicio verificado. El script homónimo en `scripts/sql/rollback/` restaura el contrato anterior solo en una instalación sin referencias ni historial. Revertir en orden inverso y con los consumidores detenidos. Antes de desplegar, comprobar los tipos reales, el formato de la proyección tras pasar por PostgREST, el propietario y los permisos efectivos.

1. El flujo futuro asignará una `referencia_pedido` estable al crear la venta. Los pedidos anteriores siguen con NULL, sin modificar `referencia_wompi`, interpretar sufijos ni reconstruir intentos. No mezclar ambos flujos en una venta.
2. Validar el pedido, su contenido y la autorización del cliente antes de llamar a `iniciar_intento_pago`. Esta operación bloquea la venta y comprueba estado e importe. Guarda el intento y su primer evento de manera atómica. Solo una creación confirmada habilita el envío inicial al proveedor. Si se pierde la respuesta, consultar por la referencia del intento. Nunca reenviar por un error de transporte.
3. Leer la transacción desde el servidor y contrastar la evidencia con `evaluateObservation`. Para IGNORE omitir la escritura. Para ACCEPT enviar el estado normalizado y para REVIEW enviar el estado observado y la causa. Usar `registrar_evento_pago` con la versión leída. Si la versión cambió, volver a consultar y evaluar la evidencia. No guardar formularios, acciones de sesión, identificadores personales ni cuerpos de respuestas. El identificador de comercio debe ser público u opaco, nunca una llave.
4. El historial registra cambios y discrepancias. Un resultado idéntico sin novedades no genera eventos. Cada evento se ordena por versión dentro del intento. El indicador de revisión queda activo hasta una futura resolución explícita. Para determinar si un pedido requiere conciliación consultar **todos** sus intentos, incluso los cerrados. No contar eventos de aprobación como ventas.
5. El intento original conserva su estado ante conflictos. Un segundo cobro distinto queda identificado en el evento y exige revisión. No hay reembolso, aprobación de venta, aviso ni descuento automático en esta fase. La fase 3 deberá comprobar el ambiente real, la ausencia de revisiones, la coincidencia del pedido y el estado aprobado al aplicar efectos bajo bloqueo. Mantener el RPC de inventario existente.

La clave foránea protege de borrado cualquier pedido con historial. Un rechazo definitivo permite corregir los datos y crear otro intento, conservando los importes previos. Un intento abierto, en revisión o aprobado protege el contenido de la venta. El seguimiento de envío conserva sus campos. El panel de archivo y las alertas quedan para la fase 12. No hay purga automática.

## Verificación y capacidad

Usar el PGlite temporal descrito en `scripts/stock-migration.test.cjs`. La muestra de tamaño se habilita con una variable solo para la sesión de prueba.

```powershell
node --test --test-reporter=spec tests/payments/history.test.cjs
$env:MEDIR_HISTORIAL='1'
node --test --test-reporter=spec tests/payments/history.test.cjs
Remove-Item Env:MEDIR_HISTORIAL
```

En memoria, 10.000 pedidos simulados con un intento y cuatro eventos cada uno añadieron unos 13,3 MB decimales entre las dos tablas, sus índices, el índice de ventas y los valores de referencia. Se usaron UUID aleatorios e inserciones masivas. La medición excluye los demás datos del pedido, las versiones de filas por actualizaciones, la ocupación previa y el resto del proyecto. El número de eventos, la longitud de los identificadores y el mantenimiento de PostgreSQL afectan el resultado.

El [plan Free de Supabase](https://supabase.com/pricing) indica 500 MB para la base de datos. Para revisar el tamaño actual antes de autorizar un despliegue, contrastar el panel de uso con esta consulta de solo lectura.

```sql
select round(pg_database_size(current_database()) / 1000000.0, 2) as base_mb;
```

## Límites y reversión

- Antes de desplegar, comprobar en una réplica el esquema, permisos efectivos, políticas, disparadores y funciones existentes. La prueba local usa ventas sintéticas y una sola conexión. Faltan pruebas concurrentes con varias sesiones, incluido el cambio de artículos por otros del mismo importe justo antes del inicio del pago.
- La migración se aplica una sola vez dentro de una transacción. Ante colisiones de objetos se detiene. La reversión en `scripts/sql/rollback/2026-12-15-historial-pagos.sql` solo admite una instalación sin referencias nuevas ni historial. Una vez en uso, conservar el esquema y conciliar los intentos en curso antes de cambiar de versión. No ejecutar los dos scripts en lote.
- Las RPC de escritura están limitadas a `service_role`. Las tablas permiten a ese rol lectura directa. No se crean suscripciones Realtime, tareas programadas ni rutas públicas. La base no autentica respuestas de la pasarela. Esa responsabilidad pertenece al adaptador y al servidor.
