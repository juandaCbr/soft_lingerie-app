<!-- L4. Comprobar DaviPay con Supabase y PM2. Mantener las pruebas aisladas de producción. -->
# Checkout y verificación

Empezar por [estado y acuerdos](migration-progress.md). Auditoría original en `git show 6d2af61:docs/payments/README.md`.

- El formulario registra el pedido en `/api/checkout/order`. El servidor verifica la sesión firmada y vuelve a cotizar antes de reservar el intento en `/api/davipay/session`.
- El SDK alojado recibe la sesión de Apify. La tienda comprueba el pago mediante [la cola de confirmaciones](cola-davipay.md) y la consulta de respaldo en `/api/davipay/status`. La primera aprobación real habilita el aviso y el descuento de inventario.
- En Contabo se usan `PAYMENT_PROVIDER=davipay-smart`, `DAVIPAY_PAYMENT_MODE=live`, `DAVIPAY_QUEUE_ENABLED=true` y `DAVIPAY_PUBLIC_SALES=true`, sin vista previa ni plazo de piloto. La pausa se controla desde el panel. No copiar esta configuración a desarrollo.
- Mantener `CHECKOUT_SESSION_SECRET` privado y estable. Conservar el acceso de lectura a las referencias históricas y la protección de pedidos con intentos.
- Borrar pendientes exige PENDIENTE al ejecutar DELETE. HTTP 409 si cambió. No borrar pagos en tránsito.

## Pruebas desde la raíz

```powershell
node --import tsx --test --test-reporter=spec "tests/payments/*.test.ts"
node --test --test-reporter=spec "scripts/*.test.cjs" tests/payments/history.test.cjs tests/payments/admin-page.test.mjs
node node_modules/typescript/bin/tsc --noEmit --incremental false
node node_modules/eslint/bin/eslint.js modules/payments tests/payments
```

Node 22 en Windows. PGlite temporal según scripts/stock-migration.test.cjs. Para las vistas aisladas ejecutar `node tests/payments/preview/build.mjs` y añadir `admin` para el panel. Los verificadores check.mjs y admin-check.mjs usan Edge y playwright-core temporal en soft-checkout-preview. El build de Next puede consultar Supabase. No usarlo como prueba aislada.
