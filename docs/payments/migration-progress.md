<!-- Fase 14.8. Resumen de la migración y pruebas locales. Depende de Git y la guía de DaviPay. No habilitar cobros. -->
# Soft Lingerie · Wompi a DaviPay

**Estado al 17 de diciembre de 2026.** Rama `feature/migracion-pagos-davipay`. Fases 0–14.7 publicadas hasta `80388fe`. La fase 14 fue auditoría, sin retirar Wompi. Fase 14.8 implementada localmente, pendiente de autorización para commit y push. Revisar `git status -sb` y `git log -1 --oneline`. Incluir archivos nuevos, nunca el .env privado.

**Siguiente decisión.** Publicar 14.8 solo con autorización. Solicitar autorización independiente para 14.9 (formulario en checkout aislado). No usar backup_completo dentro del mismo proyecto para pruebas de escritura. Verificar coincidencia local/remota antes de solicitar la siguiente fase. El despliegue (15) sigue bloqueado. No activar pagos, cambiar el dashboard, aplicar SQL remoto ni intervenir en producción. Solo consultas de lectura autorizadas. Una fase por vez, consultar decisiones clave y conservar código anterior según AGENTS.md.

## Selector local

14.8. PAYMENT_PROVIDER=wompi por defecto. Con PAYMENT_PROVIDER=davipay y DAVIPAY_PAYMENT_MODE=simulation en desarrollo o pruebas, usar el origen local exacto de NEXT_PUBLIC_SITE_URL. Reiniciar Next tras cambios. GET /api/checkout/provider muestra la selección. /checkout muestra temporalmente el estado, sin formulario. Las rutas Wompi y la escritura de pedidos del checkout anterior quedan bloqueadas. La configuración inválida de DaviPay no deriva a Wompi. No cambiar a Wompi para ensayar compras con la base alojada.

**Arranque aislado en Windows con PostgreSQL 17.** Desde la raíz ejecutar `node scripts/davipay-local.mjs` con el puerto 3000 libre y sin otro servidor Next en este repositorio. Abrir http://127.0.0.1:3000/checkout. El lanzador admite únicamente GET del checkout y del estado. Sustituye las credenciales en el proceso, inicia PostgreSQL en loopback y prepara 2 productos, 12 unidades y 1 pedido ficticio de $41.000 COP incluido envío local. El estado consulta los conteos mediante psql. Ctrl+C detiene los servicios y descarta los datos. Para verificación automática usar `node scripts/davipay-local.mjs --check` (puertos temporales y prueba de desconexión). No se admite pago desde la pantalla de diagnóstico.

Con `npm run dev` el Supabase configurado es remoto. El selector no aísla catálogo, carrito autenticado ni administración. No se modificó .env ni se accedió a datos remotos. Pasaron 117 pruebas de scripts, historial y admin, tsc, ESLint y comprobaciones en Next con localhost y 127.0.0.1 en puerto temporal.

## Seguridad y soporte

- El usuario confirmó **Recibir pagos**. Tratar la cuenta como producción. Explorar comparte las llaves. El login y los GET de entornos, bancos y métodos no acreditan el modo activo. Falta confirmar con soporte si existe verificación de solo lectura y si `testMode: true` impide cobros incluso si cambia el dashboard. Sin garantía, solicitar cuenta aislada. Toda transacción de prueba requiere autorización.
- Soporte confirmó cuenta, procesamiento directo y [tokenización propia](https://docs.davipay.com/docs/tokenizacion-de-clientes), sin permisos ni cargos adicionales por tokenizar o cobrar una vez. Falta validar cómo usar el token en [Apify](https://api.epayco.co/). [3DS](https://docs.davipay.com/docs/technical-documentation-template) activo solo en checkout alojado. Para Apify falta confirmar ticket y configuración 75. Bre-B oculto hasta anuncio de producción.
- 14.1 añade `DAVIPAY_PAYMENT_MODE=disabled` en .env_example. Solo `simulation` habilita callbacks locales en desarrollo o pruebas. El transporte de servidor admite login y lectura de bancos. No habilita cobros. En 14.3 se agregó solo NEXT_PUBLIC_DAVIPAY_TOKENIZATION_KEY vacía al .env privado y a .env_example. Nunca copiar las llaves del servidor.

## Qué funciona y qué falta

La tienda sigue con Wompi. DaviPay tiene autenticación y lecturas reales. Tarjeta, PSE con Nequi, DaviPlata, confirmación, conciliación e interfaces se probaron con simulaciones. El historial administrativo real está desactivado. Falta conectar y verificar cada canal, historial, recuperación, inventario y notificaciones antes de retirar Wompi.

14.3 conecta el formulario de 14.2 a ePayco.js y jQuery mediante LocalCardTokenization solo en localhost, fuera de producción y con llave pública explícita. Las rutas /preview/ existen solo en la prueba. Sin conexión al checkout ni a Apify. El SDK acepta el formulario nativo y requiere $.ajax. Guarda la llave pública y un identificador en el navegador. Antes de usar datos reales, validar con soporte la llave publicable y el manejo de errores. La copia revisada asigna "created" al estado de respuesta en lugar de compararlo. Nunca interpretar un token como aprobación.

14.4 verifica Luhn, vencimiento según el calendario del navegador y CVC de 3 o 4 dígitos. Los errores locales permiten corregir los campos. Tras la lectura síncrona del SDK se limpia el formulario. Se rechazan respuestas incompletas y tardías. Las pruebas buscan marcadores ficticios en consola, localStorage, sessionStorage y cookies visibles. No certifican el comportamiento del proveedor en red. Sigue pendiente la respuesta de soporte sobre el estado del SDK y el cobro único con token.

14.5–14.6. CardSubmission solo recibe orderReference y token sim_*. local-card.ts verifica sesión firmada y monto del servidor. Con postgres-card.ts reserva mediante iniciar_intento_pago_verificado y registra eventos normalizados. Solo una reserva confirmada habilita el envío simulado. Para recuperar tras reinicio, consultar pending() por comercio y llamar a testReconciler.recover por referencia sin repetir cobros. Sin evidencia, mantener el intento abierto. La alternativa en memoria solo protege una instancia.

14.7 conecta Edge, SDK, cookie HttpOnly y PostgreSQL temporal exclusivamente en pruebas. En PowerShell ejecutar `$env:TEST_CARD_BROWSER="1"; node --test --test-reporter=spec tests/payments/postgres-concurrency.test.mjs` con las copias indicadas abajo. Pasaron las 20 pruebas, sdk-check.mjs independiente y ESLint de los tres scripts. Playwright intercepta el POST y lo entrega por stdin al proceso local. No hay ruta Next.js. Se verifican sesión ausente, importe inyectado, reenvío, recuperación desde otro proceso y ausencia de efectos comerciales. La aprobación es ficticia.

En 14.6 pasaron 77 pruebas TypeScript, 114 de scripts, historial y admin, 19 de PostgreSQL, tsc y ESLint de pagos. El comando node --test --test-reporter=spec tests/payments/postgres-concurrency.test.mjs usa PostgreSQL 17 temporal y procesos Node independientes en Windows. Sin migraciones nuevas, conexión remota, rutas, cobros ni recuperación automática en producción.

Pruebas locales de 14.4: 77 pruebas TypeScript de pagos, tsc, ESLint de pagos y scripts card-check.mjs y sdk-check.mjs en tests/payments/preview (Edge sin red y Playwright Core temporal). Para repetir sdk-check.mjs guardar [jQuery](https://code.jquery.com/jquery-3.7.1.min.js) y [ePayco.js](https://checkout.epayco.co/epayco.min.js) como jquery-3.7.1.min.js y epayco-14-3.min.js en %TEMP%/soft-checkout-preview. Integridad fijada en el componente. Revisar cambios antes de actualizar huellas. Las dos respuestas HTTP son simuladas. No repetir suites para cambios solo documentales.

Consultar según tarea: [checkout y pruebas](README.md), [contratos](architecture.md), [SQL](history.md), [retiradas](cleanup-review.md). El detalle anterior se recupera con `git show 6d2af61:docs/payments/migration-progress.md`.
