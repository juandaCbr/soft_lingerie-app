<!-- Fase 14.1. Contratos del motor y límites de los adaptadores. Sin secretos ni SDK en el núcleo. -->
# Motor de pagos

- `modules/payments/core` contiene importes COP enteros positivos, intentos, acciones, estados y comparación de evidencia. Sin Next, Supabase ni SDK. Adaptadores en `modules/payments/adapters/davipay` implementan capacidades de `contracts/provider.ts`. Política de red en policy.ts y server.ts.
- Validar en ejecución proveedor, comercio, ambiente, referencia, moneda, importe e ID con datos independientes del servidor. Nunca completar discrepancias con la solicitud. Convertir a centavos solo si corresponde. Redirecciones HTTPS con orígenes exactos.
- ACTION_REQUIRED contiene una acción transitoria. PENDING distingue PROCESSING y VERIFICATION_REQUIRED. Si se pierde una respuesta, consultar el mismo intento sin repetir cobro. Nunca guardar PAN, CVV, OTP, tokens, URL privadas ni respuestas completas.
- PSE incluye Nequi según catálogo vigente. Verificar orígenes, respuesta e ID. En DaviPlata confirmar sesión OTP, caducidad y reintentos. Para tarjetas validar token de un solo pago y datos 3DS. No confiar en mensajes del SDK.
- `confirmation.ts` ensaya la firma de Smart Checkout, pendiente de validar por canal en Apify. La firma excluye factura y estado. Consultar por referencia externa firmada y contrastar factura. `server/reconcile.ts` usa lector simulado, repite ambas lecturas ante versión obsoleta hasta tres rondas. RECORDED no autoriza efectos comerciales. Faltan lector real, webhook, recuperación programada y conexión con [historial](history.md).
