<!-- Fase 14.1. Historial y SQL de servidor. Solo probado en entornos locales. -->
# Historial e inventario

SQL en scripts/sql. Orden local probado con stock atómico, historial de fase 2, aprobación de fase 3 e inicio verificado de fase 13. Reversión en orden inverso solo donde exista script y se cumplan sus condiciones, sin consumidores ni historial. Falta verificar esquema, tipos PostgREST, permisos y propietarios en réplica. No aplicar remotamente sin autorización.

1. Separar referencia_pedido de referencia_wompi. No reconstruir históricos. Verificar readSession y pasar a `iniciar_intento_pago_verificado` exactamente la fila verificada con sessionFields, incluidos nulos. Comparar bajo bloqueo para evitar sustituciones por igual importe. La RPC antigua es interna. Ambas requieren el mismo propietario. Solo una creación confirmada permite el primer envío.
2. Con evaluateObservation, IGNORE omite escritura, ACCEPT registra estado normalizado y REVIEW conserva evidencia del conflicto. Usar `registrar_evento_pago` con versión. Ante cambio releer intento y proveedor. No duplicar eventos ni contar intentos como ventas. Revisar todos los intentos del pedido, incluso cerrados.
3. `modules/checkout/server/approval.ts` coordina aprobar_venta_pago y descontar_stock_venta. Exigir aprobación live verificada, monto correcto y ausencia de conflictos. Notificar solo la primera vez. Si falla stock, conservar venta pagada y recuperar el descuento idempotente. Nunca duplicar, reembolsar ni reponer automáticamente.
4. Permitir aprobación manual solo sin intentos. Preservar historial, sin purga. Panel de lectura desactivado por NEXT_PUBLIC_ADMIN_PAYMENT_HISTORY. Auditoría manual persistente pendiente.

Concurrencia en Windows con PostgreSQL 17 temporal mediante `node --test tests/payments/postgres-concurrency.test.mjs`. Crea y detiene una instancia propia con datos ficticios. No apuntar a bases existentes.
