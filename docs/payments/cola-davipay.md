<!-- L4. Operar la cola de DaviPay en Contabo con PostgreSQL, Node 22 y PM2. La instalación SC1 ya ejecutada no se repite. Desplegar solo con ~/htdocs/deploy.sh desde main. -->
# Verificaciones pendientes de Smart Checkout

## Instalación SC1 (ya ejecutada en producción, no repetir)

1. Mantener la pausa y verificar el respaldo. Ejecutar una sola vez [el SQL incremental](../../scripts/sql/2026-12-17-cola-davipay.sql) en el proyecto de la tienda. No repetir la instalación SC1. El SQL no modifica pedidos ni recupera avisos antiguos.
2. Como soft-lingerie, desde ~/htdocs, clonar la rama en soft-lingerie.com.cola y pasar el hash completo publicado al script. La versión de partida es 9c112bf.

```bash
cd ~/htdocs
git clone --single-branch --branch feature/davipay-smart-checkout https://github.com/juandaCbr/soft_lingerie-app.git soft-lingerie.com.cola
bash soft-lingerie.com.cola/scripts/deploy-davipay-queue.sh COMMIT_COMPLETO
```

El instalador anterior copiaba .env y uploads, activaba DAVIPAY_QUEUE_ENABLED solo en el clon, verificaba mantenimiento y test, compilaba y conservaba soft-lingerie.com.pre-cola. Esperaba a que soft-lingerie-davipay consulte Supabase antes de reiniciar soft-lingerie. Si fallaba el arranque, intentaba restaurar la versión anterior. Esa instalación ya se ejecutó en producción y no debe repetirse. Los despliegues futuros se realizan con `~/htdocs/deploy.sh` desde main, como soft-lingerie y con autorización, según [estado y acuerdos](migration-progress.md). Comprobar que ntfy o Pushover esté configurado para recibir alertas.

## Operación

La respuesta HTTP 200 confirma la recepción persistente. El proceso revisa la cola cada tres segundos cuando está libre. Los turnos vencen a los 10, 30, 60 y 120 segundos desde la recepción, con variaciones por carga y duración de consultas. Una reserva abandonada queda disponible tras 90 segundos. No se crean sesiones ni cobros. Un duplicado pendiente no reinicia los plazos.

Si falta una respuesta concluyente, el caso queda en revision en la cola. El intento de pago conserva su estado y los controles de inventario. Un aviso tardío permite consultar nuevamente. Una alerta no entregada se reintenta cada cinco minutos. La entrega de notificaciones puede repetirse si el proceso cae justo después de enviarlas.

```sql
select t.referencia_intento, t.ambiente, t.estado as pago, q.estado as cola,
       q.consultas, q.motivo, q.proxima, q.avisada
from public.verificaciones_davipay q
join public.transacciones_pago t on t.id=q.intento_id
order by q.inicio desc limit 10;
```

Consultar los mensajes de PM2 con `npx pm2 logs soft-lingerie-davipay --lines 20 --nostream`. Si el lector está detenido, restaurarlo antes de reintentar pagos. No vaciar la cola ni compartir avisos crudos. Mantener el lector del mismo ambiente y comercio hasta resolver sus pendientes. Un cambio a live requiere autorización independiente.

## Reversión

Con autorización, desactivar DAVIPAY_QUEUE_ENABLED en la aplicación y reiniciar solo soft-lingerie. Esto recupera la consulta síncrona para avisos nuevos. Mantener la configuración del lector y su código disponibles hasta terminar el trabajo ya aceptado. Si se restauró el respaldo y hay tareas pendientes, reanudar el lector desde la carpeta .cola con su .env antes de dar por cerrado el incidente. No eliminar tablas ni respaldos.
