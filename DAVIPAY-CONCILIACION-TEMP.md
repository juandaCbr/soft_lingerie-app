<!-- Conciliación DaviPay. Operación de Smart Checkout, Apify y PostgreSQL SC1. Preparación local sin datos privados ni autorización de ejecución. -->
# DaviPay · Aprobación con cambio de identificador

**Estado · 19 dic 2026.** Desarrollo local sobre b24ec4a. Pasaron 47 pruebas de flujo, 82 de pagos y 25 de PostgreSQL 17 temporal. Edge sin red verificó el retorno, TypeScript y ESLint pasaron. El diagnóstico SQL se ensayó antes y después de la conciliación ficticia. Sin acceso a producción, sin dinero ni mensajes reales. El caso real sigue pendiente de verificación y autorización independientes.

## Resultado de la auditoría

Un intento HOSTED en producción tiene una factura, una referencia de pago y dos identificadores de transacción A y B. El intento conserva A en PENDING, versión 2. Ambos avisos agotaron cuatro consultas. La cola registra el último motivo de cada aviso, no una traza completa. La consulta autenticada posterior reconoció APPROVED con B, factura e importe coincidentes. Esto no determina la liquidación al comercio ni el origen del cambio de ID.

| Punto | Comportamiento comprobado |
| --- | --- |
| [Avisos](modules/payments/server/smart-checkout.ts) | Si el detalle actual contiene B, comparar el aviso A produce notice. El último resultado de B en producción fue timeout. No se conoce el detalle devuelto en cada consulta anterior. |
| [Motor](modules/payments/core/observation.ts) | Una evidencia válida con B frente al A persistido produce REVIEW por TRANSACTION. El servidor lanza conflict antes de la RPC. La cola puede quedar en revisión sin activar en_revision del intento. |
| [Persistencia SC1](scripts/sql/instalacion/SC1-supabase.sql) | Si la RPC recibe B, conserva A y PENDING, registra el conflicto y activa en_revision. Devuelve una versión incluso en conflicto. La aprobación exige estado válido y ausencia de revisiones. |
| [Retorno](app/gracias/page.tsx) | El servidor puede responder 202 PENDING al absorber el conflicto. La pantalla agota sus consultas y el botón recarga la misma URL. No se ejecutan aprobación, stock ni correo. |

Pruebas locales en memoria, con datos ficticios. El [arnés del checkout](scripts/payment-flow.test.cjs) más un caso temporal pasó 45 pruebas. Se reprodujeron notice, conflict, HTTP 202, cero escrituras RPC y aprobación de control con ID estable. El [arnés PGlite](tests/payments/history.test.cjs) más un caso temporal pasó 15 pruebas usando la función de SC1 y HOSTED. Se comprobó la revisión en versión 3 sin duplicarla al repetir B. No se modificaron los arneses ni se consultó producción.

## Decisión propuesta

La [documentación de confirmación](https://docs.davipay.com/docs/url-de-confirmacion) incluye ambos campos en la firma. No establece una regla suficiente para reemplazar A por B automáticamente. Solicitar a [soporte de DaviPay](https://www.davipay.com/contacto/) el estado final de ambos movimientos, cuál es conciliable, su liquidación y la regla de identidad y unicidad por comercio. Compartir identificadores solo por el canal privado oficial. HOSTED no identifica por sí mismo el medio de pago.

1. **Contención.** Mantener el pedido sin nuevo cobro, despacho, aprobación manual ni borrado. Distinguir verificación en curso de revisión en el estado firmado y mostrar “Estamos revisando tu pago. No vuelvas a pagar”. Consultar el mismo pedido sin recargar el checkout. No mostrar identificadores internos. Registrar motivos normalizados por consulta, sin cuerpos ni secretos.
2. **Detección.** Conservar el bloqueo del motor. Distinguir el aviso que no coincide del detalle válido con otro ID. Guardar evidencia mínima y versionada por intento, referencia de pago e ID, con origen y estado. Una discrepancia sin validar no debe poder bloquear otra venta. Separar revisión de intento y revisión de aviso. No ampliar el timeout como única solución.
3. **Conciliación restringida.** Sin una regla contractual, revisión humana y autorización individual. Consultar de nuevo Apify en servidor antes de resolver. Exigir ambiente, comercio, moneda, importe, factura, referencia firmada, vínculo de ambos avisos, resultado final y ausencia de otro cobro. Bloquear ante contradicción, reversión, datos incompletos, ID ya usado o versión distinta. No confiar en capturas, navegador ni datos aportados por el cliente.
4. **Persistencia propuesta.** RPC específica solo para servidor. Bloquear venta e intento en el orden SC1, releer y verificar versión. Preservar A y B en un historial con unicidad entre intentos, incluso para IDs sustituidos. Impedir reutilización desde la ruta normal y la de conciliación. Registrar la decisión sin eliminar alertas ni limpiar revisiones ajenas. Devolver un resultado explícito y releer antes de acreditar. Un aviso viejo no debe degradar la aprobación ni reabrir el conflicto ya resuelto.
5. **Efectos y recuperación.** Reutilizar [approveOrder](modules/checkout/server/approval.ts), primera aprobación, disparador transaccional y marca de inventario. Recuperar caídas entre registro, aprobación y stock sin repetir el cobro. Conciliar ambos avisos únicamente tras confirmar el resultado. Verificar una sola aprobación, un descuento y un evento de compra. No forzar envíos ni repetir SQL instalado.
6. **Pruebas y reversión.** Incorporar los casos temporales a pruebas permanentes con autorización. Probar variantes de tarjeta y PSE, orden invertido, duplicados simultáneos, ID ajeno, estados finales contradictorios, sesión vencida, timeout, avisos tardíos y caída tras cada escritura. Ensayar SQL incremental y reversión en PostgreSQL temporal. Poder deshabilitar la nueva resolución conservando el historial y las restricciones. Nunca revertir una venta acreditada mediante una reversión de esquema.

## Implementación local y recuperación individual

El propietario confirmó un abono visible en el panel comercial. La regla general sobre cambios de ID sigue sin confirmar. No automatizar la sustitución. La tienda comunica revisión sin recargar el checkout. El worker registra el conflicto de aprobación en SC1 solo al contrastar un aviso encolado con el detalle autenticado. Un caso previo con timeout puede permanecer únicamente en revisión de cola.

1. **Antes de intervenir**, confirmar en el detalle comercial que se trata de un único cobro, misma referencia, comercio, factura y monto, sin reversión ni disputa. Si hay dudas sobre el primer movimiento, consultar al proveedor antes de avanzar. No probar con el pedido real. No publicar identificadores ni salidas crudas.
2. **Diagnóstico** con el [SELECT agregado](scripts/sql/2026-12-19-verificar-conciliacion.sql) sustituyendo solo el NULL del primer CTE por el intento autorizado. Registrar versión, total, estado y existencia previa de eventos. Exigir un intento, dos avisos estables en revisión, una referencia, dos transacciones y una coincidencia. Verificar stock por talla y que no exista correo de compra. Ante diferencias, detenerse.
3. **Instalación separada**, con permisos expresos para SQL, publicación y despliegue. Respaldar y aplicar una sola vez la [migración](scripts/sql/2026-12-19-conciliacion-davipay.sql) antes de activar la nueva versión. Reserva identidades existentes sin aprobar ventas. Verificar en el VPS la versión, el entorno y los tres procesos de PM2. No repetir migraciones anteriores. La aplicación y el worker no tienen una ruta automática de sustitución.
4. **Consulta privada**, solo en la cuenta de la tienda y desde la raíz de la versión autorizada. Definir en esa terminal los valores internos de INTENTO, VERSION e IMPORTE en pesos enteros según el diagnóstico. El comando sin bandera no escribe. Comprueba la evidencia actual de Apify, pero no sustituye los controles transaccionales ni la autorización humana.

```bash
NODE_ENV=production NODE_PATH="$PWD/node_modules/next/dist/compiled" \
node --env-file=.env --conditions=react-server --import tsx scripts/conciliar-davipay.ts \
  "${INTENTO:?}" "${VERSION:?}" "${IMPORTE:?}"
```

5. **Aplicación individual**, únicamente tras permiso específico y resultado detalle_verificado. Añadir al final del mismo comando la bandera `--conciliar-cobro-unico-confirmado`. Se vuelve a consultar al proveedor, la RPC registra el cambio con versión y bloqueo, el servidor relee y usa approveOrder. La primera aprobación puede generar correo y aviso reales. No usar el botón de pago manual. El cierre comprueba aprobación y stock antes de resolver ambos avisos.
6. **Comprobar** con el mismo SELECT que la venta está APROBADO, el intento APPROVED sin revisión, ambos IDs en historial, dos avisos resueltos, stock descontado y un evento de compra. Verificar por separado inventario por talla y estado de entrega del correo. avisoAceptado solo refleja la respuesta del servicio de avisos. Si es null no hubo otro envío en esa ejecución. Nunca forzar reenvíos.
7. **Interrupción**. Consultar primero, sin bandera y con la versión original. Si devuelve continuacion=true, el registro se guardó y puede retomarse tras revisar el estado y obtener permiso. Si indica ya_finalizada, no repetir. Un cambio de evidencia, versión inesperada, otra reserva, error o falta de stock requiere revisión. No editar filas ni limpiar alertas manualmente.
8. **[Reversión](scripts/sql/rollback/2026-12-19-conciliacion-davipay.sql)** con autorización y sin escrituras concurrentes. Sin uso retira las estructuras. Con historial deshabilita nuevas conciliaciones y conserva el cierre y la protección de identidades. No reejecutar la migración sobre estructuras conservadas. No revierte ventas, correos o inventario.

**Actualización del propietario.** Migración ejecutada en Supabase. No repetir. El diagnóstico previo confirmó un intento pendiente en versión 2, importe coincidente, una identidad registrada, dos avisos estables en revisión y cero conciliaciones o correos de compra. La venta sigue pendiente sin descuento de inventario. Antes de conciliar, volver a comprobar el estado y confirmar un único cobro.

Pendientes de autorización expresa el commit, el push, el despliegue y la conciliación real.
