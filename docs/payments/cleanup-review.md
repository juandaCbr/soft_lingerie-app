<!-- L4. Registro de retiradas en Git. Conservar datos históricos y los controles compartidos de Supabase. -->
# Limpieza de la integración anterior

| Fase | Cambio | Referencia |
| --- | --- | --- |
| L1 | Avisos de venta y revisión independientes de la pasarela | 90303aa |
| L2 | Retirada de 14 archivos exclusivos, incluidas cinco rutas de API | a095f7b |
| L3 | Referencia común en panel y rastreo, sin modificar los pedidos históricos | 7119a5c |
| L3 | Retorno sin ciudad en la URL | 353d093 |
| L4 | Retirada de comentarios, variables obsoletas y reglas antiguas del ejemplo de nginx | 4beeec2 |

La columna `referencia_wompi` sigue disponible para leer pedidos antiguos. El proxy rechaza clientes que llamen a las rutas retiradas. El simulador filtra variables antiguas para evitar heredar secretos. No se modificaron el esquema, los pedidos ni la configuración del VPS.

El inventario previo se conserva en `git show 353d093:docs/payments/cleanup-review.md`. Para comparar el código anterior a la retirada de rutas usar 90303aa. La etiqueta v1.0-pre-davipay corresponde al estado anterior a la migración completa.
