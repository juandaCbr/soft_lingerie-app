<!-- L5. Guía técnica de DaviPay, Next.js y Supabase. Probar sin dinero real ni datos de clientes. -->
# Pagos con DaviPay Smart Checkout

[Estado de la migración](migration-progress.md) · [Cola y recuperación](cola-davipay.md)

## Del carrito a la venta

| Paso | Qué verifica la tienda |
| --- | --- |
| `POST /api/checkout/order` | Recalcula precios, envío y disponibilidad. Guarda el pedido pendiente y firma la sesión HttpOnly. |
| `POST /api/davipay/session` | Revalida sesión, pedido y precios. La RPC `iniciar_intento_pago_verificado` compara la fila bajo bloqueo y reserva una factura antes de solicitar la sesión a Apify. |
| `/api/davipay/confirmation` | Valida la firma y guarda el aviso en PostgreSQL. El lector de PM2 consulta el detalle autenticado. |
| `POST /api/davipay/status` | Comprueba el pedido firmado y consulta el estado como respaldo. En `/gracias` solo una aprobación real confirmada vacía el carrito. |

El servidor compara comercio, ambiente, factura, transacción, moneda e importe. El localizador que devuelve el navegador puede diferir de la referencia firmada. La firma por sí sola no acredita el estado ni la factura. No guardar datos de tarjeta, códigos, tokens ni respuestas completas.

## Reglas que protegen el pedido

- Un pedido tiene una `referencia_pedido` y puede tener varios intentos con facturas distintas. Ante un resultado incierto, consultar el mismo intento. Ofrecer reintento solo tras rechazo, fallo o cancelación verificados.
- `modules/payments/core` compara la evidencia. `registrar_evento_pago` controla la versión. Si cambia, volver a leer. Un conflicto requiere revisión. Un aviso duplicado no debe repetir la venta.
- `approveOrder` coordina `aprobar_venta_pago` y `descontar_stock_venta`. Solo la primera aprobación notifica. Si falla el inventario, conservar la venta pagada y recuperar el descuento pendiente sin cobrar otra vez.
- La aprobación manual de pendientes exige que no existan intentos. El historial de administración requiere sesión de administrador y `NEXT_PUBLIC_ADMIN_PAYMENT_HISTORY=true`. Mantener el rastreo por referencia histórica, guía o correo.

## Configuración

La [plantilla](../../.env_example) bloquea los pagos por defecto. Las credenciales de Apify y `CHECKOUT_SESSION_SECRET` son privadas. La llave de tokenización del prototipo local no interviene en Smart Checkout.

En Contabo se usa `PAYMENT_PROVIDER=davipay-smart`, `DAVIPAY_PAYMENT_MODE=live`, `DAVIPAY_QUEUE_ENABLED=true` y `DAVIPAY_PUBLIC_SALES=true`. La vista previa administrativa está desactivada y el plazo del piloto debe estar ausente o vacío. El origen es `https://soft-lingerie.com`. La pausa se controla en [el panel](../modo-mantenimiento.md).

## Pruebas locales

Desde la raíz, con Node 22 y las dependencias instaladas, ejecutar en PowerShell

```powershell
npm run test:payments
npm run test:maintenance
node --import tsx --test --test-reporter=spec (Get-ChildItem tests/payments/*.test.ts).FullName
node node_modules/typescript/bin/tsc --noEmit --incremental false
node node_modules/eslint/bin/eslint.js modules/payments tests/payments
```

- **Historial e inventario.** Instalar PGlite temporal según [la prueba de stock](../../scripts/stock-migration.test.cjs) y ejecutar `node --test scripts/stock-migration.test.cjs tests/payments/history.test.cjs`.
- **Checkout alojado.** `node tests/payments/preview/smart-checkout.mjs` usa Edge sin red y Playwright Core en `%TEMP%/soft-checkout-preview`.
- **Simulador independiente.** En Windows con PostgreSQL 17, puerto 3000 libre y Next detenido, ejecutar `node scripts/davipay-local.mjs`. Abrir `http://127.0.0.1:3000/checkout` y usar datos ficticios. La opción `--check --browser-check` automatiza el recorrido. Nunca aplicar los datos de prueba en Supabase.
- **Concurrencia.** `node --test tests/payments/postgres-concurrency.test.mjs` usa una instancia temporal de PostgreSQL 17.

Tanto `npm run dev` como `npm run build` pueden consultar el Supabase configurado. El selector de pagos no aísla catálogo, carrito ni administración.
