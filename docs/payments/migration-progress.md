<!-- Fase 14.2. Resumen de la migración y pruebas locales. Depende de Git y la guía de DaviPay. No habilitar cobros. -->
# Soft Lingerie · Wompi a DaviPay

**Estado al 16 de diciembre de 2026.** Rama `feature/migracion-pagos-davipay`. Fases 0–14.1 publicadas hasta `305c43e`. La fase 14 fue auditoría, sin retirar Wompi. Fase 14.2 con formulario aislado local, pendiente de autorización para commit y push. Revisar `git status -sb` y `git log -1 --oneline`. Incluir archivos nuevos, nunca el .env privado.

**Siguiente decisión.** Esperar autorización para publicar 14.2. Verificar coincidencia local/remota antes de solicitar la siguiente fase. El despliegue (15) sigue bloqueado. No activar pagos, cambiar el dashboard, aplicar SQL remoto ni intervenir en producción. Solo consultas de lectura autorizadas. Una fase por vez, consultar decisiones clave y conservar código anterior según AGENTS.md.

## Seguridad y soporte

- El usuario confirmó **Recibir pagos**. Tratar la cuenta como producción. Explorar comparte las llaves. El login y los GET de entornos, bancos y métodos no acreditan el modo activo. Falta confirmar con soporte si existe verificación de solo lectura y si `testMode: true` impide cobros incluso si cambia el dashboard. Sin garantía, solicitar cuenta aislada. Toda transacción de prueba requiere autorización.
- Soporte confirmó cuenta, procesamiento directo y [tokenización propia](https://docs.davipay.com/docs/tokenizacion-de-clientes), sin permisos ni cargos adicionales por tokenizar o cobrar una vez. Falta validar cómo usar el token en [Apify](https://api.epayco.co/). [3DS](https://docs.davipay.com/docs/technical-documentation-template) activo solo en checkout alojado. Para Apify falta confirmar ticket y configuración 75. Bre-B oculto hasta anuncio de producción.
- 14.1 añade `DAVIPAY_PAYMENT_MODE=disabled` en .env_example. Solo `simulation` habilita callbacks locales en desarrollo o pruebas. El transporte de servidor admite login y lectura de bancos. No habilita cobros. El .env privado quedó intacto.

## Qué funciona y qué falta

La tienda sigue con Wompi. DaviPay tiene autenticación y lecturas reales. Tarjeta, PSE con Nequi, DaviPlata, confirmación, conciliación e interfaces se probaron con simulaciones. El historial administrativo real está desactivado. Falta conectar y verificar cada canal, historial, recuperación, inventario y notificaciones antes de retirar Wompi.

14.2 añade `DaviPayCardForm.tsx` sin montarlo en la tienda. Recibe ePayco.js, el envoltorio jQuery y la llave pública por inyección. En producción no renderiza. Solo se probó con SDK ficticio. Antes de conectar el SDK real, acordar su carga y la llave apta para navegador. Ambas variables actuales siguen en servidor. Sin envío a Apify ni tokenización real.

Pasaron 75 pruebas TypeScript de pagos, tsc, ESLint de pagos y `node tests/payments/preview/card-check.mjs` (Edge sin red con Playwright Core temporal) en 14.2. Las 192 pruebas de fase 14 corresponden a otra ejecución. No repetir suites completas para cambios solo documentales. Mantener salidas breves y actualizar este resumen en lugar de acumular bitácoras.

Consultar según tarea: [checkout y pruebas](README.md), [contratos](architecture.md), [SQL](history.md), [retiradas](cleanup-review.md). El detalle anterior se recupera con `git show 6d2af61:docs/payments/migration-progress.md`.
