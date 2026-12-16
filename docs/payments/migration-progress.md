<!-- Fases 0 a 14. Bitácora de pagos, pruebas y dependencias. La auditoría no autoriza retiradas ni despliegues. -->
# Migración de pagos de Soft Lingerie

**Fase 14 aprobada para publicar la auditoría y la corrección local.** Se protegió el borrado de pendientes ante una aprobación concurrente. El checkout sigue usando Wompi. Las retiradas y el despliegue siguen pendientes de autorización. Ver [revisión de limpieza](cleanup-review.md), [contratos del motor](architecture.md) e [historial](history.md).

## Punto de partida

El árbol de trabajo estaba limpio en `main`, con la referencia local `origin/main` en el mismo commit. Se crearon con autorización la rama local `feature/migracion-pagos-davipay` y la etiqueta local `v1.0-pre-davipay` en `6cbd2a2b1d7c2b4e3708af16fc2f822062d2331c`. La etiqueta identifica el código previo. No respalda datos, secretos ni archivos externos al repositorio.

La fase 0 se publicó en la rama de migración con el commit `21da9bb`. Solo se añadió documentación y se actualizó la guía de agentes. Las pruebas y los hallazgos anteriores a la migración se registran en la auditoría.

## Fase 1 · Contratos del motor

- El usuario aprobó pesos COP enteros y positivos sin redondeos. También aprobó mantener los resultados inciertos pendientes de verificación, sin iniciar automáticamente otro cobro.
- Se añadieron cinco archivos de dominio y un contrato de proveedor, enumerados en [arquitectura](architecture.md). Se crearon las pruebas `action.test.ts`, `money.test.ts` y `outcome.test.ts` en `tests/payments/`. Se actualizaron esta bitácora y `AGENTS.md`.
- Pasaron las 12 pruebas nuevas y las 83 de referencia. TypeScript del proyecto y ESLint del módulo y sus pruebas pasaron. El entorno restringido de Windows impidió iniciar tsx, por lo que se ejecutaron las pruebas nuevas fuera de esa restricción. El diagnóstico global de ESLint de la fase 0 queda registrado por separado.
- No se sustituyó ni comentó código anterior. No se modificó el checkout, el esquema de datos ni la configuración. No hay llamadas a proveedores en el módulo. La protección persistente contra concurrencia y la recuperación tras una caída quedan pendientes.

La fase 1 se publicó en la rama de migración con el commit `938a3af`.

## Fase 2 · Historial y persistencia

- Se aprobaron las dos tablas de historial y la referencia independiente, la edición tras rechazo definitivo, el bloqueo durante pagos abiertos o en revisión, conservar los pedidos con historial y mantener los eventos sin purga automática. Ante dos cobros, conservar evidencia de ambos y exigir revisión manual sin duplicar la venta ni el inventario y sin reembolsar automáticamente.
- Se prepararon `scripts/sql/2026-12-15-historial-pagos.sql`, su reversión en `scripts/sql/rollback/`, `tests/payments/history.test.cjs` y [la guía de historial](history.md). Se actualizó esta bitácora. No se sustituyeron bloques ni se cambió el flujo activo.
- Pasaron 13 pruebas de historial, 12 del núcleo y 83 de referencia. Se ejecutó también la medición opcional de capacidad. TypeScript del proyecto y ESLint del módulo y sus pruebas pasaron. El entorno restringido volvió a impedir iniciar tsx y se repitieron las pruebas del núcleo fuera de esa restricción.
- Solo se usó PostgreSQL en memoria. Pendientes la validación del esquema real y su capacidad, concurrencia entre conexiones, integración de la aprobación y descuento, conciliación, archivo y alertas. No se aplicó SQL en Supabase.

La fase 2 se publicó en la rama de migración con el commit `60ec2c5`.

## Fase 3 · Pedidos, seguridad e inventario

- Se autorizó cambiar el checkout actual, comprobar existencias sin reservas y mantener el pago aprobado si falla el inventario. Con historial nuevo se exige una aprobación real verificada sin conflictos. Se conserva la aprobación manual para pedidos sin intentos.
- En `modules/checkout/server/`, `session.ts` firma durante una hora la proyección guardada del pedido y `quote.ts` centraliza precios, envío y existencias para `app/api/checkout/order` y `app/api/pagos`. Las funciones antiguas de `app/lib/payment-security.ts` y los bloques sustituidos se conservan con marcas de fase 03. Se actualizó `.env_example`. Antes de usar esta rama configurar `CHECKOUT_SESSION_SECRET` solo en servidor con 32 bytes aleatorios codificados en hexadecimal. Usar el mismo valor entre procesos. Las cookies anteriores requieren volver a iniciar el checkout.
- En `app/lib/procesar-pedido-wompi-aprobado.ts` un fallo de descuento devuelve éxito con inventario pendiente. La confirmación del cliente reconoce la compra. `app/api/wompi/webhook` responde 503 en ese caso para permitir otro intento de procesamiento. El indicador persistente sigue siendo una venta aprobada sin stock descontado. No se añadió una alerta visual en esta fase.
- `app/api/admin/venta-marcar-pagada` comprueba si hay intentos antes de aprobar. La migración `scripts/sql/2026-12-16-aprobacion-pagos.sql` se prepara para después del historial y requiere que su propietario sea distinto de service_role. Su reversión en `scripts/sql/rollback/` precede a la de fase 2. Solo se probó en memoria. `approval.ts` coordina la RPC nueva y el descuento existente. El adaptador futuro deberá verificar la evidencia antes de registrarla. Wompi sigue sin escribir en las tablas nuevas.
- Las pruebas de rutas y recuperación están en `scripts/payment-flow.test.cjs` y las de permisos, aprobación y reversión en `tests/payments/history.test.cjs`. Pendientes pruebas en navegador y concurrencia real. La sesión detecta cambios al leer el pedido, sin mantener bloqueos durante la llamada externa. Al conectar el nuevo motor habrá que contrastar la versión bajo bloqueo al iniciar el intento.

- Pasaron 102 pruebas de rutas, mantenimiento, imágenes e historial y 12 del núcleo. TypeScript del proyecto y ESLint de los archivos de código revisados pasaron. No se ejecutaron pagos reales ni se modificaron Supabase, VPS o el archivo privado de entorno.

La fase 3 se publicó con el commit `1fb8aab`.

## Fase 4 · Simulador local

Se aprobaron pruebas automatizadas y un comando local sin cambiar la tienda. En `tests/payments/simulator/`, `provider.ts` implementa el contrato con un intento ficticio en memoria y `run.ts` evalúa las observaciones con el núcleo. No se sustituyó código. Sin red, credenciales, persistencia ni rutas nuevas. El simulador rechaza producción mediante NODE_ENV y bloquea la fase de compilación de producción de Next.

Desde la raíz, ejecutar el primer comando para listar opciones y el segundo para probar una. El tercero ejecuta las pruebas específicas.

```powershell
node --import tsx scripts/simular-pago.ts
node --import tsx scripts/simular-pago.ts sin-respuesta
node --import tsx --test tests/payments/simulator.test.ts
```

| Escenario | Resultado esperado |
| --- | --- |
| aprobado, rechazado, error, cancelado | Mostrar el resultado correspondiente |
| espera | Esperar y confirmar |
| abandono | Esperar hasta la expiración simulada |
| sin-respuesta | Verificar el intento sin ID y recuperar la aprobación sin crear otro cobro |
| duplicado | Ignorar una aprobación idéntica |
| doble-cobro | Conservar la primera aprobación y pedir revisión por el segundo ID |
| aviso-tardio | Ignorar un pendiente posterior a la aprobación |

Pasaron 102 pruebas de regresión, 12 del núcleo y 12 del simulador, TypeScript del proyecto y ESLint del simulador y las pruebas de pagos. Se comprobó el comando con sin-respuesta. Los escenarios reproducen resultados normalizados, sin simular la red, la firma real de DaviPay, el inventario ni su interfaz. El historial SQL se prueba aparte.

La fase 4 se publicó con el commit `629aa40`.

## Fase 5 · Autenticación DaviPay

El usuario autorizó configurar las dos variables privadas y realizar pruebas simuladas. Se añadieron `DAVIPAY_PUBLIC_KEY` y `DAVIPAY_PRIVATE_KEY` vacías en `.env_example`. En `modules/payments/adapters/davipay/`, `server.ts` aísla las credenciales y `auth.ts` implementa el [login oficial de Apify](https://docs.davipay.com/docs/checkout-implementacion). El checkout no invoca este módulo. No se sustituyó código.

Diagnóstico local sin llaves ni red desde la raíz del proyecto

```powershell
node --import tsx --test --test-reporter=spec tests/payments/davipay.test.ts
```

Pasaron 9 pruebas nuevas y 126 de regresión, TypeScript del proyecto y ESLint del módulo de pagos y sus pruebas. No se utilizó la cuenta real. El [flujo API](https://docs.davipay.com/docs/api) requiere consultar los métodos de pago después de autenticarse. Antes de conectar, confirmar el entorno, las credenciales de prueba y el contrato de consulta. Un login correcto por sí solo no verifica esas capacidades. Esperar autorización para cualquier conexión real.

Posteriormente se autorizaron la autenticación real y las consultas de solo lectura a [Apify](https://api.epayco.co/). Login y tres consultas respondieron HTTP 200. El catálogo de transacciones devolvió 49 métodos. PSE incluyó NEQUI (1507) entre 52 entidades con código positivo. Resolver siempre el código desde la lista vigente. Los entornos enumerados fueron En Pruebas (1) y Producción (2). Estos catálogos no acreditan habilitación por cuenta ni seleccionan el modo de cobro. No se iniciaron pagos. La [guía 3DS](https://docs.davipay.com/docs/technical-documentation-template) indica solicitar la configuración 75 después de implementar.

La respuesta de autenticación y los metadatos del token no mostraron un indicador explícito de 3DS. Su ausencia no confirma que esté desactivado. Sigue pendiente verificar con DaviPay la configuración 75 del comercio. El usuario autorizó cerrar esta fase con estas comprobaciones pendientes.

La fase 5 se publicó con el commit `02225f9`.

## Fase 6 · PSE y Nequi

Se autorizó preparar y probar el adaptador sin activar el botón. En `modules/payments/adapters/davipay/`, `banks.ts` y `server.ts` consultan y depuran el catálogo. La consulta real devolvió 52 entidades y NEQUI con código 1507. Se usa el código vigente, sin fijarlo en el checkout.

`pse.ts` implementa la creación simulada según la ficha Transacción PSE de [Apify](https://api.epayco.co/). Revalida el banco y acepta únicamente intentos de prueba. Exige redirección HTTPS de origen autorizado, importe, moneda y factura coincidentes. Una respuesta incierta exige verificación. No hay transporte de cobro conectado ni cambios en la tienda. No se retiró código anterior.

Pasaron 140 pruebas, incluidas cinco de `tests/payments/pse.test.ts`, TypeScript y ESLint del módulo y sus pruebas. Antes de activar se deben confirmar permisos, testMode, orígenes bancarios, identificadores externos, formato real de respuesta y conciliación. La interfaz deberá recoger nombre y apellido separados y tipo documental sin inferirlos. No se probó una transacción bancaria.

La fase 6 se publicó con el commit `7ba178a`.

## Fase 7 · DaviPlata

Se autorizó simular la creación y confirmación OTP sin modificar la tienda. El adaptador `modules/payments/adapters/davipay/daviplata.ts` usa callbacks locales y una instancia por intento. La sesión permanece en memoria hasta confirmar o cerrar la instancia. El código se pasa una sola vez al simulador y no forma parte de la respuesta ni del historial. No hay llamadas de pago ni código anterior sustituido.

En la [colección oficial](https://api.epayco.co/), la confirmación exige idSessionToken pero el ejemplo de creación lo devuelve nulo. Sin sesión válida se solicita verificación. Incluso una confirmación positiva requiere contrastar la transacción antes de aprobar la venta. Pendientes confirmar con el proveedor la sesión real, su vencimiento, el tratamiento de errores y las reglas de reintento. El control en memoria no sustituye la coordinación entre procesos.

Pasaron las siete pruebas nuevas de `tests/payments/daviplata.test.ts`, las 140 anteriores, TypeScript del proyecto y ESLint de pagos y sus pruebas.

La fase 7 se publicó con el commit `3503e32`.

## Fase 8 · Tarjetas, tokenización y 3D Secure

El usuario autorizó la simulación local sin conectar el checkout ni enviar datos de tarjeta. En `modules/payments/adapters/davipay/card.ts` cada instancia genera tokens ficticios, consume el token antes de procesar el intento y entrega un identificador aleatorio para el desafío. Los datos privados de 3DS permanecen en memoria hasta consumir el desafío o cerrar la instancia. La protección contra duplicados se limita a esa instancia. No se sustituyó ni comentó código anterior.

La [guía de tokenización](https://docs.davipay.com/docs/tokenizacion-de-clientes) describe ePayco.js para pagos futuros. Falta confirmar con soporte el uso para una compra puntual con formulario propio, el campo de envío, la vigencia del token, los permisos de procesamiento directo y el entorno de pruebas. El simulador usa un contrato interno con importes en pesos y marcadores ficticios. No enviar ese objeto a Apify.

La [guía de 3DS](https://docs.davipay.com/docs/technical-documentation-template) documenta los cuatro campos para el SDK. Faltan la configuración 75 y ejemplos reales para validar formatos, orígenes y ventana emisora. Con o sin desafío, incluso ante éxito del SDK o pérdida de respuesta, el intento queda pendiente de verificación en servidor. La consulta y conciliación corresponden a la fase 10 y la interfaz a la 11.

Pasaron las 10 pruebas nuevas de `tests/payments/card.test.ts` y las 147 anteriores, TypeScript del proyecto y ESLint de pagos y sus pruebas. Se ejecutó tsx fuera del entorno restringido por un fallo de Windows al consultar el usuario. Sin llamadas de pago, migraciones remotas ni cambios en producción.

La fase 8 se publicó con el commit `d520ed0`.

## Fase 9 · Disponibilidad de Bre-B

El 15 de diciembre de 2026 se consultaron los dos catálogos de [Apify](https://api.epayco.co/) con autenticación. Tanto `GET /transaction/payment/methods` como `GET /client/payment/methods` respondieron HTTP 200 con 49 métodos cada uno. Se contrastó el campo `id` del catálogo general con `paymentMethodId` del comercio.

| Código | Modalidad | Campo `status` del comercio |
| --- | --- | --- |
| `BRE-VNP` | Venta no presente, candidata para la tienda en línea | `true` |
| `BRE-VP` | Venta presente, fuera del alcance del checkout web | `true` |

El estado observado no acredita permiso para iniciar pagos directos. La colección pública consultada no incluyó los dos códigos ni un contrato específico de Bre-B. Identifica `QRDV` como QR Davivienda. No tratarlo como equivalente a `BRE-VNP`.

El usuario decidió mantener Bre-B oculto. Antes de implementarlo, solicitar a soporte confirmación del canal permitido para el checkout propio, permisos y entorno de prueba, creación con referencia única e importe COP, acción del comprador, vencimiento, consulta de estado, firma de notificaciones y reglas de reintento. No asumir que se requiere QR.

Solo se actualizó esta bitácora. Sin adaptador, simulación, cambios en la interfaz, bloques sustituidos ni operaciones de pago.

La fase 9 se publicó con el commit `269bae1`.

## Fase 10 · Confirmación y conciliación local

El usuario autorizó firma local, consultas simuladas e historial en memoria. En `modules/payments/adapters/davipay/confirmation.ts` se ensayó la [firma de Smart Checkout](https://docs.davipay.com/docs/checkout-respuesta-y-confirmacion) con formularios POST sintéticos y comparación en tiempo constante. Conservar el texto del importe para firmar. La factura y el estado quedan fuera de la firma. Se usa `x_ref_payco` para consultar y se contrasta la factura con la evidencia independiente antes de registrar un aviso.

En `modules/payments/server/reconcile.ts`, `confirm` recibe avisos y `recover` permite consultar un intento sin navegador. El lector simulado entrega observaciones normalizadas. Solo se pasan campos depurados a `registrar_evento_pago`. Si la versión cambia, se repiten ambas lecturas hasta completar tres rondas. Ante incertidumbre, `RETRY` requiere otra consulta del mismo intento. `RECORDED` indica que la RPC respondió, incluso si deduplicó o detectó un conflicto. No autoriza efectos comerciales.

Pasaron las 10 pruebas de `tests/payments/reconcile.test.ts` con PGlite temporal y las 157 anteriores. TypeScript del proyecto y ESLint de pagos y sus pruebas pasaron. Se simularon escrituras intercaladas en una conexión. Falta probar concurrencia entre procesos. Sin sustituciones de código, rutas públicas, tareas programadas, cambios de ventas, cobros ni migraciones remotas.

Antes de conectar Apify, confirmar con soporte el formato y la clave de firma por canal, los campos y estados de la consulta autenticada, y la búsqueda por factura cuando falta la referencia externa. Quedan pendientes el lector real, la persistencia remota, la entrega y programación de reintentos y la coordinación con la aprobación de fase 3. El simulador bloquea producción.

La fase 10 se publicó con el commit `207758b`.

## Fase 11 · Vista de checkout aislada

El usuario eligió dos pasos con datos ficticios y pagos simulados. En `tests/payments/preview/`, `Checkout.tsx` usa las tarifas de envío y el núcleo de resultados. Permite alternar dos direcciones de ejemplo y simular tarjeta con 3DS, PSE con Nequi y DaviPlata. Las referencias se conservan solo en memoria. Recargar reinicia el ejemplo. No hay captura de datos reales, SDK, persistencia, llamadas al servidor ni cambios en /checkout. No se sustituyó código anterior.

Desde la raíz, ejecutar `node tests/payments/preview/build.mjs` y abrir el HTML temporal cuya ruta imprime. El empaquetado usa esbuild, PostCSS y Tailwind instalados localmente. Para repetir las pruebas en Windows con Edge, instalar Playwright Core en el directorio temporal y ejecutar el verificador.

```powershell
npm install --prefix "$env:TEMP\soft-checkout-preview" --no-save --package-lock=false --ignore-scripts playwright-core
node tests/payments/preview/check.mjs
```

Pasaron TypeScript, ESLint de la vista y seis recorridos sin conexión en Edge a 360 y 1366 px de ancho. Se comprobó el cambio de tarifa, aprobación, consulta tras espera, rechazo, reintento y salida sin confirmar. Los controles tienen etiquetas, foco al cambiar de pantalla y anuncios del total. Pendientes la revisión con lector de pantalla y dispositivos físicos, la integración con el historial y el retorno bancario real.

La fase 11 se publicó con el commit `83f8552`.

## Fase 12 · Administración

Se autorizó preparar la integración desactivada, sin migraciones. En `app/admin/pedidos/page.tsx` el enlace a `app/admin/pedidos/pagos/page.tsx` requiere referencia de pedido y `NEXT_PUBLIC_ADMIN_PAYMENT_HISTORY=true` al compilar. La página comprueba también la opción y la sesión administrativa antes de obtener el cliente privilegiado. Solo consulta el historial guardado. Detecta respuestas truncadas por cantidad de intentos y versiones. No habilitar antes de validar el esquema de fase 2 en un entorno aislado. No se modificaron las acciones existentes.

`modules/payments/admin/summary.ts` prioriza conflictos de cualquier intento. La demostración en `tests/payments/preview/Admin.tsx` permite revisar alertas, simular consultas, confirmación histórica, recuperación de inventario, archivo y restauración. Solo conserva las acciones en memoria con un actor ficticio. Ejecutar `node tests/payments/preview/build.mjs admin` y abrir el HTML temporal. El empaquetador compartido conserva la entrada anterior con marcas LEGACY-WOMPI de fase 12.

Pasaron 68 pruebas TypeScript de pagos incluidas las de `tests/payments/admin.test.ts`, tres pruebas del componente con dependencias simuladas en `tests/payments/admin-page.test.mjs`, TypeScript del proyecto y ESLint de archivos nuevos y la vista local. En Edge sin conexión pasaron `admin-check.mjs` y `check.mjs` a 360 y 1366 px. Pendientes validación con Supabase, auditoría persistente con identidad autenticada y conciliación real. No se conectaron acciones nuevas de escritura ni se activó la opción.

La fase 12 se publicó con el commit `0155e5f`, incluido el cambio previo de `AGENTS.md`.

## Fase 13 · Pruebas integrales

Se autorizó ejecutar los SQL en PostgreSQL 17 temporal, limitado a localhost, sin usar bases existentes. En Windows, `node --test --test-reporter=spec tests/payments/postgres-concurrency.test.mjs` crea una instancia con contraseña aleatoria, datos ficticios y sesiones independientes. Comprueba los bloqueos mediante `pg_blocking_pids`, detiene el servidor y retira su directorio temporal. La etiqueta live es un valor sintético para probar las RPC. No se contactó con proveedores ni se aplicó SQL remoto.

En la RPC de fase 2, cambiar el importe impide iniciar el intento que esperaba el bloqueo. Sustituir los artículos conservando el importe sí permite iniciarlo. Se reprodujo con dos conexiones y se ensayó la comparación del detalle bajo bloqueo. La sesión firmada por sí sola no protege el intervalo entre verificar la venta e iniciar el intento.

Se amplió `tests/payments/reconcile.test.ts` para enlazar tarjeta ficticia, 3DS interrumpido, rechazo de firma alterada y recuperación simultánea con un aviso válido. La única aprobación del intento de prueba no modifica la venta. Pasaron 105 pruebas de regresión y panel, 69 de pagos TypeScript, los recorridos de checkout y administración en Edge sin conexión a 360 y 1366 px, TypeScript del proyecto y ESLint de pagos y pruebas. No se probó el entorno desplegado, un banco real ni la entrega externa de webhooks.

El usuario autorizó preparar y probar la corrección local sin desplegarla. Se añadieron `scripts/sql/2026-12-16-inicio-pago-verificado.sql` y su reversión en `scripts/sql/rollback/`. La nueva entrada contrasta la proyección firmada completa bajo bloqueo y delega en la función anterior. Se revoca el acceso directo de service_role a esa función. Ver el [contrato de inicio](history.md). No se sustituyeron bloques del checkout.

Pasaron los 13 escenarios en PostgreSQL 17.7 y su prueba contenedora, incluidos cambios de artículos y dirección, permisos, recuperación de stock, aprobación concurrente y reversión. En total Node informó 188 pruebas aprobadas contando subpruebas. La instancia temporal quedó detenida. Pendientes la integración del consumidor con la nueva RPC y la verificación de la proyección en PostgREST. No retirar Wompi mientras siga siendo el flujo activo.

La fase 13 se publicó con el commit `1907d95`.

## Fase 14 · Auditoría antes de la limpieza

La [revisión individual](cleanup-review.md) registra 19 bloques anteriores y el nuevo de fase 14. Se verificaron las parejas de marcas y su contenido comentado. No se eliminó ningún archivo ni bloque. Falta acordar el cierre histórico y autorizar las retiradas por separado.

El usuario autorizó exigir el estado PENDIENTE en el borrado de `app/api/admin/venta-eliminar-pendiente/route.ts`. La sentencia anterior queda comentada. Si otra operación aprobó o eliminó la venta después de leerla, la ruta devuelve HTTP 409. Esta condición no identifica transacciones externas en curso.

Se añadieron tres casos en `scripts/payment-flow.test.cjs` y una carrera entre dos sesiones en `tests/payments/postgres-concurrency.test.mjs`. Pasaron 108 pruebas de regresión y panel, 69 de pagos TypeScript y 15 de PostgreSQL temporal, contando subpruebas. También pasaron TypeScript del proyecto y ESLint de los tres archivos de código modificados. No se consultaron pedidos reales ni se aplicaron migraciones remotas o despliegues.

## Decisiones del usuario

- Conservar el checkout propio de dos pasos, la identidad visual, los pedidos históricos, el inventario y las notificaciones.
- Separar la interfaz, el motor de pagos, las reglas comerciales y los adaptadores. Registrar intentos y eventos desde el inicio de la nueva integración.
- Priorizar tarjetas, PSE con Nequi y DaviPlata. Bre-B queda condicionado a la disponibilidad técnica. No ofrecer Nequi como botón directo sin comprobarlo.
- Solicitar aprobación para decisiones clave y preguntar cuando falte información. La autorización de una fase no autoriza la siguiente, un commit, un push, una migración ni un despliegue.
- Mantener los archivos hasta la limpieza final. Para cada bloque sustituido usar comentarios con las marcas `LEGACY-WOMPI | FASE NN | INICIO` y `LEGACY-WOMPI | FASE NN | FIN`. Registrar motivo, reemplazo y prueba asociada. Para archivos en desuso usar una cabecera con `@deprecated LEGACY-WOMPI`. No copiar secretos a comentarios.

## Secuencia propuesta

| Fase | Alcance | Evidencia esperada antes de pedir aprobación |
| --- | --- | --- |
| 0 | Auditoría y preparación | Referencias Git verificadas, pruebas de partida, dependencias y riesgos documentados |
| 1 | Contratos del motor de pagos | Pruebas de importes, estados y acciones sin proveedor real ni cambios en la tienda activa |
| 2 | Historial y persistencia | Esquema revisado, compatibilidad histórica, permisos, unicidad y reversión comprobados en entorno aislado |
| 3 | Pedidos, seguridad e inventario | Firma interna independiente, aprobación y recuperación sin doble descuento |
| 4 | Simulador | Éxito, error, espera, abandono, duplicados y bloqueo del simulador en producción |
| 5 | Autenticación DaviPay | Entorno de prueba identificado y métodos disponibles verificados sin cargos reales |
| 6–9 | 6 PSE y Nequi, 7 DaviPlata, 8 tarjetas y 3DS, 9 Bre-B | Validación y aprobación separadas para cada fase. Documentar limitaciones de la cuenta |
| 10 | Confirmación y conciliación | Firma, reintentos, eventos fuera de orden y cierre del navegador |
| 11 | Interfaz | Dos pasos, retorno bancario, accesibilidad y revisión en móvil y escritorio |
| 12 | Administración | Historial por intento, conciliación y trazabilidad de acciones manuales |
| 13 | Pruebas integrales | Regresión, concurrencia, seguridad y recuperación |
| 14 | Limpieza | Revisión individual de marcas, dependencias, pendientes históricos y autorización de eliminación |
| 15 | Despliegue | Aprobación expresa, plan de reversión y verificación de producción |

Al cerrar cada fase registrar los archivos, bloques comentados, resultado de las pruebas, comprobaciones pendientes y decisiones solicitadas. Esperar la instrucción expresa del usuario para crear el commit local y subirlo a la rama remota. Verificar que ambos commits coincidan. Solo después de esa verificación y de una nueva autorización del usuario se puede iniciar la fase siguiente.

## Decisiones pendientes

El usuario envió un ticket a DaviPay y confirmó acceso a las llaves. Falta verificar los permisos de API directa, tokenización para el formulario propio, 3DS, Bre-B, el entorno de pruebas y las condiciones del plan. No registrar credenciales aquí.

Antes de retirar la integración anterior, acordar cómo cerrar operaciones históricas aún en tránsito.
