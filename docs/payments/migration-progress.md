<!-- Fase 0. Registro de avance y aprobaciones para retomar la migración sin confundir propuestas con cambios ejecutados. -->
# Migración de pagos de Soft Lingerie

**Fase 0 completada. Fase 1 pendiente de autorización.** El checkout operativo sigue usando Wompi. Ver [auditoría y resultados reproducibles](README.md).

## Punto de partida

El árbol de trabajo estaba limpio en `main`, con la referencia local `origin/main` en el mismo commit. Se crearon con autorización la rama local `feature/migracion-pagos-davipay` y la etiqueta local `v1.0-pre-davipay` en `6cbd2a2b1d7c2b4e3708af16fc2f822062d2331c`. La etiqueta identifica el código previo. No respalda datos, secretos ni archivos externos al repositorio.

En esta fase solo se añadió documentación y se actualizó la guía de agentes. No hay código retirado ni migraciones nuevas. Las pruebas y los hallazgos anteriores a la migración se registran en la auditoría.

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

Antes de modificar el esquema, acordar cómo resolver intentos pendientes al editar o eliminar pedidos, cuánto tiempo guardar eventos y cómo conciliar cobros duplicados. Antes de retirar la integración anterior, acordar cómo cerrar operaciones históricas aún en tránsito. Estas decisiones no se han ejecutado.
