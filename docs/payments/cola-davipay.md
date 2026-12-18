<!-- L5. Operar el lector PM2 y consultar PostgreSQL. No crear cobros, borrar avisos ni repetir la instalación. -->
# Verificación de pagos pendientes

**Un HTTP 200 del webhook confirma que se recibió el aviso.** Para decidir si se pagó el pedido, contrastar el intento, la venta y el inventario. La cola puede seguir trabajando después de que el retorno del navegador confirme el pago.

## Diagnóstico de solo lectura

En Contabo, como `soft-lingerie`

```bash
cd ~/htdocs/soft-lingerie.com
npx pm2 list
npx pm2 logs soft-lingerie-davipay --lines 20 --nostream
```

En Supabase, consultar los últimos diez avisos sin incluir datos del comprador

```sql
select t.referencia_intento, t.ambiente, t.estado as pago, t.en_revision,
       v.estado_pago, v.stock_descontado, q.estado as cola,
       q.consultas, q.motivo, q.proxima, q.avisada
from public.verificaciones_davipay q
join public.transacciones_pago t on t.id = q.intento_id
join public.ventas_realizadas v on v.referencia_pedido = t.referencia_pedido
order by q.inicio desc
limit 10;
```

| Cola | Acción |
| --- | --- |
| `pendiente` | Comprobar que el lector está en línea. Los turnos se programan a los 10, 30, 60 y 120 segundos desde la recepción. Una reserva abandonada vence a los 90 segundos. |
| `resuelta` | Revisar el resultado del pago. También se resuelven rechazos y cancelaciones. En una venta real aprobada comprobar `APROBADO` y `stock_descontado=true`. |
| `revision` | Revisar el motivo y contrastar el detalle de Apify. Un aviso tardío puede reactivar la verificación. Las alertas sin entregar se reintentan cada cinco minutos. |

## Si falla el lector

Conservar la cola, los registros y las credenciales del comercio. Si hay riesgo para nuevas ventas, solicitar autorización para [pausar la tienda](../modo-mantenimiento.md). Recuperar el proceso con el mismo ambiente antes de evaluar reintentos. No volver a cobrar para comprobar un aviso.

La [instalación SC1](../../scripts/sql/instalacion/SC1-supabase.sql) y el [SQL de la cola](../../scripts/sql/2026-12-17-cola-davipay.sql) ya se aplicaron en Contabo y Supabase. Para desplegar o recuperar una versión, seguir la [guía de producción](../../README.md#despliegue). No compartir avisos crudos, URL de confirmación ni secretos.
