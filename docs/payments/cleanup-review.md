<!-- Fase 14. Inventario para decidir cada retirada según el código y las pruebas locales. Sin autorización de borrado ni despliegue. -->
# Revisión de la transición de Wompi a DaviPay

**Decisión recomendada: conservar el flujo activo.** En `1907d95` hay 19 bloques comentados. El ajuste administrativo de fase 14 añade uno. Los 20 tienen apertura, cierre de la misma fase y contenido comentado. Ninguno desactiva por sí mismo una ruta. No se retiró código ni se consultaron pedidos reales.

## Bloques para revisar individualmente

Las líneas corresponden al árbol de fase 14. Cada fila queda pendiente de autorización independiente. Para ubicarlas tras cambios, usar `git grep -n 'LEGACY-WOMPI .*INICIO' -- app scripts tests`. La prueba de referencia es `scripts/payment-flow.test.cjs`, salvo indicación en la tabla.

| N.º | Fase | Archivo y línea inicial | Motivo y reemplazo que se debe preservar |
| --- | --- | --- | --- |
| 01 | 03 | app/api/checkout/order/route.ts:5 | Importación de prueba antigua. Mantener sesión propia y controles de origen |
| 02 | 03 | app/api/checkout/order/route.ts:11 | Tarifa duplicada. Mantener cotización compartida |
| 03 | 03 | app/api/checkout/order/route.ts:38 | Validación anterior. Conservar comprobación de sesión y cotización del servidor |
| 04 | 03 | app/api/checkout/order/route.ts:96 | Cookie sobre referencia. Firmar la fila persistida con vencimiento |
| 05 | 03 | app/api/pagos/route.ts:6 | Dependencia de firma anterior. Conservar lectura de sesión |
| 06 | 03 | app/api/pagos/route.ts:12 | Importación de tarifa. Mantener quoteOrder |
| 07 | 03 | app/api/pagos/route.ts:38 | Prueba anterior. Validar caducidad |
| 08 | 03 | app/api/pagos/route.ts:58 | Selección parcial. Conservar sessionFields |
| 09 | 03 | app/api/pagos/route.ts:68 | Extracción directa de importe. Verificar la versión guardada antes de usarla |
| 10 | 03 | app/api/pagos/route.ts:77 | Validación duplicada. Revalidar tallas y precios con quoteOrder |
| 11 | 03 | app/api/pagos/route.ts:177 | Redondeo de centavos. Usar conversión exacta y money.test.ts |
| 12 | 03 | app/lib/payment-security.ts:3 | Importación criptográfica trasladada a session.ts |
| 13 | 03 | app/lib/payment-security.ts:40 | Firma dependiente de Wompi. Mantener clave privada de sesión independiente |
| 14 | 03 | app/lib/procesar-pedido-wompi-aprobado.ts:160 | Resultado anterior. Mantener el indicador stockPendiente |
| 15 | 03 | app/lib/procesar-pedido-wompi-aprobado.ts:282 | Error después de pagar. Recuperar inventario sin cobrar de nuevo |
| 16 | 03 | scripts/payment-flow.test.cjs:24 | Doble de escritura incompleto. Devolver la fila firmada |
| 17 | 03 | scripts/payment-flow.test.cjs:109 | Firma manual de prueba. Usar el emisor de sesión |
| 18 | 03 | scripts/payment-flow.test.cjs:367 | Aserción de fallo. Verificar aprobación con inventario pendiente |
| 19 | 12 | tests/payments/preview/build.mjs:11 | Entrada fija de demostración, ajena al proveedor. Mantener las dos entradas y probar check.mjs y admin-check.mjs |
| 20 | 14 | app/api/admin/venta-eliminar-pendiente/route.ts:92 | Borrado solo por ID. Exigir también PENDIENTE y comprobar la fila devuelta. Ver además postgres-concurrency.test.mjs |

## Dependencias que siguen activas

- **Inicio.** El pedido guarda y consulta `referencia_wompi`. El checkout carga widget y biblioteca con `afterInteractive` en `app/checkout/page.tsx`. La mención de carga global en AGENTS.md está desactualizada. Conservar formularios, consentimientos, tokenización, sesión de dispositivo, BotonWompi, /api/pagos y /api/wompi/acceptance. No hay un paquete npm Wompi que retirar.
- **Operaciones en tránsito.** Conservar /api/wompi/status, /api/wompi/confirm, /api/wompi/webhook, /gracias, Realtime, secretos del servidor, configuración de proxy y excepciones de mantenimiento. El fin del sondeo del navegador no determina el estado del cobro.
- **Histórico.** Mantener la referencia original y sus sufijos, el rastreo, enlaces de auditoría, idempotencia, inventario y notificaciones. No fabricar intentos DaviPay para pedidos Wompi. Revisar por separado el manejador de borrado directo en el panel de pedidos, sin activador de apertura identificado. La corrección de fase 14 cubre la API de pendientes.
- **Documentación y pruebas.** Conservar la [auditoría inicial](README.md), las pruebas y la configuración de ejemplo. Revisar README.md de raíz, AGENTS.md y recomendations.md cuando cambie el flujo. No regenerar ni publicar el volcado repomix-output.xml como parte de la limpieza.

## Antes de cortar el tráfico nuevo

1. Confirmar con soporte procesamiento directo, ambiente de prueba, tokenización, 3DS, sesión DaviPlata, firma y consulta por referencia. Mantener Bre-B oculto. Las demostraciones de interfaz y los adaptadores simulados no procesan transacciones reales.
2. Validar el [contrato del historial](history.md) en una réplica, incluidos PostgREST y permisos. Conectar el checkout a la RPC verificada, el lector autenticado, avisos, recuperación programada, aprobación, stock y notificaciones. La función approveOrder aún no tiene consumidor en la aplicación. Completar la trazabilidad administrativa persistente.
3. Acordar una fecha de corte, responsable de conciliación y criterios para revertir el cambio. Probar el circuito completo en el entorno autorizado antes de desviar compradores. No reencaminar un intento abierto a otro proveedor.

## Cierre histórico propuesto para aprobación

Separar pendientes sin evidencia de pago, transacciones en tránsito, importes o referencias en conflicto y ventas aprobadas con stock pendiente. Consultar el estado en Wompi desde servidor y conciliar con la venta original. Ante un resultado incierto, conservar el pedido y enviarlo a revisión. Una aprobación confirmada usa el procesador idempotente existente. Un stock pendiente requiere recuperar el descuento, sin repetir el cobro.

La condición de borrado protege cuando la aprobación gana el bloqueo. Si se borra primero un pendiente con un pago externo aún en curso, una confirmación tardía podría quedarse sin pedido. Evitar limpiar esos casos hasta cerrar la conciliación. No usar la antigüedad como prueba de rechazo.

No se conoce el número real de operaciones abiertas. Antes de retirar los canales de confirmación, documentar el cierre de cada caso o su tratamiento acordado, verificar el plazo de reintentos del proveedor y obtener autorización explícita. Conservar los pedidos históricos y su consulta aun después del corte.
