<!-- Fases 0 a 2. Registro de avance y aprobaciones para retomar la migración sin confundir propuestas con cambios ejecutados. -->
# Migración de pagos de Soft Lingerie

**Fase 2 preparada y probada localmente.** El checkout operativo sigue usando Wompi. Ver [auditoría inicial](README.md), [contratos del motor](architecture.md) e [historial](history.md). La fase 3 requiere completar el procedimiento de cierre y obtener autorización.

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
