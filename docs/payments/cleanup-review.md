<!-- Fase 14.1. Índice de retiradas sin autorización de borrado. Depende de la conciliación histórica. -->
# Limpieza pendiente

Conservar todos los archivos y revisar cada bloque con el usuario. Localizar por `git grep -n 'LEGACY-WOMPI .*INICIO' -- app modules scripts tests`. Las líneas son orientativas. Detalle 01–20 en `git show 6d2af61:docs/payments/cleanup-review.md`.

| Marcas | Archivo y líneas | Reemplazo y prueba |
| --- | --- | --- |
| 01–04 | app/api/checkout/order/route.ts 5,11,38,96 | Sesión y cotización compartidas |
| 05–11 | app/api/pagos/route.ts 6,12,38,58,68,77,177 | Firma de fila, cotización y centavos exactos |
| 12–13 | app/lib/payment-security.ts 3,40 | session.ts |
| 14–15 | app/lib/procesar-pedido-wompi-aprobado.ts 160,282 | stockPendiente |
| 16–18 | scripts/payment-flow.test.cjs 24,109,367 | Regresión de 01–18 |
| 19 | tests/payments/preview/build.mjs 11 | Ambas vistas y sus verificadores |
| 20 | app/api/admin/venta-eliminar-pendiente/route.ts 92 | Borrado condicional, payment-flow y postgres-concurrency |
| 21–23 | card.ts 24, daviplata.ts 33, pse.ts 40 | Simulación explícita, policy.test.ts y pruebas del método |
| 24–25 | server.ts 10,21 | Transporte limitado de bancos y login, policy.test.ts |

21–25 pertenecen a modules/payments/adapters/davipay. Antes del corte acordar fecha, responsable, reversión y plazo de avisos. No redirigir intentos abiertos. Conciliar pendientes, discrepancias y stock antes de retirar canales de confirmación, llaves, proxy o pruebas. Conservar rastreo, referencias y sufijos. No se consultaron pedidos reales.
