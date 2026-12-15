<!-- Fase 0. Auditoría de solo lectura del checkout en 6cbd2a2. Describe sus dependencias, riesgos y pruebas sin usar credenciales reales. -->
# Auditoría inicial del checkout

Este documento describe el código de partida en `6cbd2a2`. El [seguimiento de fases](migration-progress.md) distingue lo acordado de lo implementado. Las rutas de archivo son relativas a la raíz del repositorio.

## Recorrido de una compra

1. El carrito de invitados usa `soft_cart`. El de usuarios autenticados se sincroniza con Supabase. El formulario de envío permite confirmar los datos antes de elegir un medio de pago.
2. `POST /api/checkout/order` comprueba mantenimiento, origen, límites, datos, precios, cantidades, variantes y stock. Calcula envío desde `app/lib/checkout-config.ts` (Valledupar $6.000 COP, resto $19.900 COP). Inserta o actualiza una venta pendiente y emite una cookie HttpOnly firmada por una hora para `/api`. No reserva stock.
3. En el segundo paso se muestran tarjeta, PSE y Nequi. Los scripts de Wompi se cargan en `app/checkout/page.tsx` con `afterInteractive`. La tarjeta se tokeniza en el navegador. Tarjeta y Nequi usan sesión y dos aceptaciones. PSE delega la selección bancaria al portal externo.
4. `POST /api/pagos` valida mantenimiento, origen, límites, referencia, cookie y estado pendiente. Recalcula el total a partir del pedido y del catálogo. Firma en centavos para Wompi y genera la redirección o solicita la transacción. No vuelve a comprobar existencias por talla en este punto.
5. El botón combina Realtime con consultas cada 3 segundos por hasta 10 minutos. El retorno a `/gracias` consulta la confirmación por hasta 2 minutos. El webhook puede llegar antes o después del retorno. Durante mantenimiento, la página de retorno se redirige y el webhook sigue disponible.
6. Webhook y confirmación consultan al proveedor. El procesador valida referencia, moneda y monto, cambia el pedido pendiente a aprobado y llama a `aplicarDescuentoStockVenta`. El RPC `descontar_stock_venta` bloquea la venta, valida las existencias y confirma juntos el descuento y su indicador. La aprobación del pedido es una operación anterior y separada. Si falla el descuento, se puede reintentar sin iniciar otro cobro.
7. La primera aprobación automática intenta notificar al administrador. El checkout o la página de retorno limpian el carrito tras la confirmación. El panel permite además aprobar manualmente y reintentar descuentos pendientes.

## Inventario de dependencias

En la versión de partida, `git grep -il wompi 6cbd2a2 -- app components scripts` identifica 24 archivos. Todos aparecen agrupados aquí. Las menciones incluyen código, pruebas y configuración de ejemplo.

| Zona | Archivos | Qué se debe aislar o conservar |
| --- | --- | --- |
| Interfaz | `app/checkout/page.tsx`, `components/BotonWompi.tsx` | Separar scripts, tokenización, creación y seguimiento. Mantener los dos pasos |
| Componentes bajo `components/checkout/` | `CheckoutPaymentStep.tsx`, `CheckoutPaymentDetailPanels.tsx`, `CheckoutWompiConsent.tsx`, `checkout-types.ts` | Métodos, textos, contratos y tipos del proveedor |
| Navegador y contratos | `app/lib/wompi-browser.ts`, `app/lib/wompi-acceptance.ts`, `app/api/wompi/acceptance/route.ts` | Sesión de dispositivo y autorizaciones específicas |
| Pedido y seguridad | `app/api/checkout/order/route.ts`, `app/lib/payment-security.ts` | Referencia del pedido, cookie y secreto de firma |
| Cobro | `app/api/pagos/route.ts` | Separar validación comercial de firma, unidades, datos y respuestas de la pasarela |
| Confirmación | `app/api/wompi/status/route.ts`, `app/api/wompi/confirm/route.ts`, `app/api/wompi/webhook/route.ts`, `app/gracias/page.tsx` | Parámetros de retorno, firma, consulta y estados externos |
| Aprobación y consulta | `app/lib/procesar-pedido-wompi-aprobado.ts`, `app/api/admin/venta-marcar-pagada/route.ts`, `app/admin/pedidos/page.tsx`, `app/rastreo/page.tsx` | Referencias antiguas, aprobación automática y manual, avisos y enlaces del comercio |
| Operación y pruebas | `scripts/nginx-payment-api.conf.example`, `scripts/payment-flow.test.cjs`, `scripts/maintenance.test.cjs`, `scripts/stock-migration.test.cjs` | Mantener límites para rutas equivalentes y conservar los escenarios de regresión |

En todo el repositorio hay 29 archivos con menciones en ese commit. Los otros cinco son `.env_example`, `AGENTS.md`, `README.md`, `recomendations.md` y `repomix-output.xml`. Revisar también estos archivos durante la limpieza, sin regenerar ni publicar volcados automáticamente.

Otros consumidores que no dependen del nombre de la pasarela incluyen el carrito, el panel de estadísticas, los cálculos de ventas del inicio, la logística, el control de mantenimiento y la eliminación de pendientes. Conservar el significado de `ventas_realizadas.estado_pago`, `detalle_compra`, `stock_descontado` y los estados logísticos.

## Riesgos y criterios de aceptación

Se trata de comportamientos observados en el código y escenarios por probar. No constituyen evidencia de cobros duplicados reales ni explican por sí mismos los rechazos anteriores.

| Hallazgo | Comprobación exigida para la nueva integración |
| --- | --- |
| La cookie usa `WOMPI_INTEGRITY_SECRET` | Preparar y autorizar un pedido sin credenciales de Wompi. Una cookie vencida o ajena debe rechazarse |
| `referencia_wompi` mezcla referencia y sufijo de transacción o aprobación manual | Conservar consultas antiguas. Identificar por separado pedido, intento, proveedor y transacción externa |
| El botón bloquea clics en una instancia. El límite de solicitudes admite varios intentos | Simular dos pestañas y respuestas perdidas. Reutilizar o conciliar el intento en curso antes de repetir el cobro. Distinguir evento repetido de segundo cobro real |
| El pedido pendiente admite modificaciones. En `venta-eliminar-pendiente` se consulta el estado antes de borrar por ID | Probar cambio de artículos, incluso por el mismo importe, y eliminación simultánea con aprobación. Ningún intento debe quedar asociado a una compra distinta o sin pedido |
| El stock puede cambiar entre preparación y pago | Probar dos compradoras para la última unidad, talla eliminada y fallo del RPC. Conservar la venta pagada y señalar cualquier descuento pendiente sin cobrar de nuevo |
| El proveedor puede confirmar tras cerrar el navegador o activar mantenimiento | Conciliar sin depender de `/gracias`. Rechazar firmas, monedas, montos, comercios o intentos que no correspondan. Un evento tardío no debe degradar un pago aprobado |
| Un rechazo externo no genera por sí mismo un historial por intento | Registrar estados y eventos depurados. Separar pruebas de ventas reales. Excluir números de tarjeta, CVV, secretos, tokens y respuestas privadas completas |
| La aprobación con stock pendiente puede devolver error y la notificación no tiene entrega garantizada | Separar resultado del cobro de incidencias de inventario o avisos. Probar reintentos concurrentes de webhook, confirmación y aprobación manual |
| Las rutas de seguimiento de Nginx tienen nombres específicos | Verificar los límites de las rutas futuras por separado del webhook. No afectar otros sitios del VPS |

El criterio de modularidad será poder sustituir el adaptador en pruebas sin modificar carrito, envío, inventario o reglas de aprobación. El proveedor de una transacción histórica debe conservarse aunque cambie el proveedor de pagos nuevos.

## Pruebas de referencia

Ejecución local con Node.js 22.14.0, dependencias instaladas y PGlite temporal según `scripts/stock-migration.test.cjs`. Desde la raíz del repositorio se pueden repetir las comprobaciones por separado.

```powershell
node --test --test-reporter=spec scripts/payment-flow.test.cjs scripts/maintenance.test.cjs scripts/maintenance-migration.test.cjs scripts/stock-migration.test.cjs scripts/product-images.test.cjs
node node_modules/typescript/bin/tsc --noEmit --incremental false
node node_modules/eslint/bin/eslint.js
```

| Comprobación | Resultado de partida |
| --- | --- |
| Pruebas automatizadas | 83 aprobadas, 0 fallidas y 0 omitidas. Pagos 25, mantenimiento 16, SQL de mantenimiento 1, SQL de stock 13, imágenes 28 contando subpruebas |
| TypeScript | Sin errores |
| ESLint global | 107 errores y 45 advertencias previos |
| ESLint en checkout, componentes de checkout, botón, API de pedidos y pagos, rutas Wompi, gracias, firma y procesador de aprobación | 1 error de `prefer-const` en `components/checkout/checkout-payment-utils.ts` línea 22 y 7 advertencias por etiquetas de imagen |

Las pruebas de las rutas sustituyen Supabase y las llamadas de pago por simulaciones. Las pruebas SQL ejecutan scripts existentes en memoria. Los fallos de disco y cuota impresos por pruebas de imágenes son escenarios simulados. Los scripts sueltos de acceso a Supabase no se ejecutaron.

Esta auditoría no verifica el esquema desplegado, los permisos de una cuenta real, la entrega de webhooks externos ni el recorrido completo en navegador. No se ejecutó el build de producción en esta fase documental porque la generación estática consulta el Supabase configurado. Antes de probar integraciones habrá que acordar un entorno aislado.
