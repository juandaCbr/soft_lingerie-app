<!-- Fase 14.1. Checkout activo y pruebas locales. No ejecutar contra producción. -->
# Checkout y verificación

Empezar por [estado y acuerdos](migration-progress.md). Auditoría original en `git show 6d2af61:docs/payments/README.md`.

- Mantener dos pasos, identidad visual, COP, carrito, notificaciones, inventario y rastreo histórico. El widget y la biblioteca Wompi se cargan en `app/checkout/page.tsx` con afterInteractive.
- Envío y pedido pasan por /api/checkout/order. /api/pagos verifica sesión, importe y stock. Conservar CHECKOUT_SESSION_SECRET privado y estable de 32 bytes aleatorios en hexadecimal.
- Webhook, confirmación y /gracias siguen activos. No interpretar un retorno del navegador como aprobación. Mantener Realtime, sondeo, contratos y excepciones de mantenimiento.
- Borrar pendientes exige PENDIENTE al ejecutar DELETE. HTTP 409 si cambió. No borrar pagos en tránsito.

## Pruebas desde la raíz

```powershell
node --import tsx --test --test-reporter=spec "tests/payments/*.test.ts"
node --test --test-reporter=spec "scripts/*.test.cjs" tests/payments/history.test.cjs tests/payments/admin-page.test.mjs
node node_modules/typescript/bin/tsc --noEmit --incremental false
node node_modules/eslint/bin/eslint.js modules/payments tests/payments
```

Node 22 en Windows. PGlite temporal según scripts/stock-migration.test.cjs. Para las vistas aisladas ejecutar `node tests/payments/preview/build.mjs` y añadir `admin` para el panel. Los verificadores check.mjs y admin-check.mjs usan Edge y playwright-core temporal en soft-checkout-preview. El build de Next puede consultar Supabase. No usarlo como prueba aislada.
