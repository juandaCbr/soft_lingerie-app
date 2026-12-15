<!-- Fase 1. Guía del núcleo de pagos y los contratos del servidor. Delimita la validación local y lo que falta integrar. -->
# Contratos del motor de pagos

La tienda activa aún usa el flujo descrito en la [auditoría](README.md). El módulo nuevo no importa Next.js, Supabase ni SDK de pagos. No crea ventas, no procesa dinero y no cambia el inventario.

## Dependencias y responsabilidades

Los adaptadores implementarán los contratos de `modules/payments/contracts/provider.ts`. Estos dependen de los tipos del núcleo en `modules/payments/core/`. El núcleo no importa los contratos ni implementaciones. Cada consumidor puede pedir solo la capacidad que necesita.

| Archivo | Responsabilidad |
| --- | --- |
| `core/money.ts` | Construir montos COP positivos en pesos enteros. Convertir centavos solo para adaptadores que los requieran |
| `core/attempt.ts` | Identificar cuenta, ambiente, pedido, intento, método, monto y transacción externa |
| `core/action.ts` | Describir una redirección, autenticación o visualización de QR. Validar URL HTTPS contra orígenes exactos definidos por el adaptador |
| `core/outcome.ts` | Representar estados y elegir el siguiente paso visual. Solo `ACTION_REQUIRED` requiere una acción |
| `core/observation.ts` | Contrastar la respuesta normalizada con el intento actual y decidir si se acepta, se ignora o se revisa |
| `contracts/provider.ts` | Separar creación y métodos, consulta de estado y verificación de notificaciones |

## Qué debe aportar cada adaptador

1. Identificar su proveedor, comercio y ambiente. Usar la cuenta vinculada al intento para las consultas posteriores. Ofrecer únicamente los métodos habilitados y comprobados. Nequi se seleccionará dentro de PSE. La existencia de un código para Bre-B no habilita cobros.
2. Recibir el importe validado por el servidor y convertir una sola vez a la unidad de la API. Un pedido de 75.000 COP corresponde a 7.500.000 centavos. Rechazar los importes fraccionarios o que no puedan representarse exactamente. Al interpretar texto decimal externo se deberá validar el formato antes de convertirlo.
3. Encapsular datos del formulario específicos en el parámetro transitorio del adaptador. No guardar tokens, URLs con datos de sesión, información de autenticación ni cuerpos completos del proveedor en el historial.
4. Validar en ejecución los datos externos antes de producir una observación. Un tipo TypeScript por sí solo no verifica una respuesta de red. Tomar la identidad y el importe de evidencia contrastada con la pasarela. No rellenar discrepancias con los datos esperados del pedido.
5. Verificar la firma sobre la entrada original según las reglas del proveedor. Un webhook verificado entrega una clave de consulta. El retorno del navegador y los mensajes del SDK no autorizan por sí mismos una venta.

## Decisiones del núcleo

- Si el banco aún procesa el pago, `PENDING / PROCESSING` indica espera. Si se pierde la respuesta, usar `pendingVerification` (`PENDING / VERIFICATION_REQUIRED`). La acción es verificar el mismo intento. Sin un mecanismo de consulta disponible, se deberá mantener pendiente para conciliación. No reenviar el cobro.
- `ACTION_REQUIRED` permite redirigir a un destino de confianza o indicar al componente correspondiente que gestione un desafío o QR. Los identificadores son referencias transitorias. El SDK y sus formatos se decidirán al validar cada integración.
- `ACCEPT` permite considerar la observación para la actualización del intento. Si falta el identificador externo en una primera aprobación, se mantiene pendiente de verificación. Una observación aceptada puede ser un rechazo y nunca ejecuta efectos comerciales por sí misma.
- `IGNORE` evita volver a aplicar una aprobación conocida o retroceder ante un aviso tardío. `REVIEW` señala diferencias de cuenta, referencia, monto, ID o resultados incompatibles. Las devoluciones y reversiones se dejan para revisión sin automatizar movimientos de inventario.
- Al presentar un resultado, `SHOW_RESULT` indica leer el estado concreto. El texto debe distinguir aprobación, rechazo, cancelación, error, expiración, reembolso y reversión.

## Límites de la fase

El núcleo compara una observación con el estado que recibe. Dos solicitudes concurrentes podrían leer el mismo estado. La persistencia y la exclusión de intentos simultáneos necesitan controles en base de datos. Tampoco se implementaron el envío de solicitudes, la captura de errores de transporte, la conciliación, los componentes visuales ni el simulador.

Las pruebas se ejecutan desde la raíz con Node y la dependencia `tsx` ya instalada.

```powershell
node --import tsx --test --test-reporter=spec tests/payments/action.test.ts tests/payments/money.test.ts tests/payments/outcome.test.ts
node node_modules/eslint/bin/eslint.js modules/payments tests/payments
node node_modules/typescript/bin/tsc --noEmit --incremental false
```
