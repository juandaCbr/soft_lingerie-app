<!-- L5. Estado de la migración para retomar el trabajo con Git y Contabo. Confirmar el VPS por separado. -->
# DaviPay en Soft Lingerie

**La migración y la limpieza de Wompi están integradas en `main`.** No queda un merge pendiente de `refactor/limpieza-wompi` ni de `fix/tarjetas-catalogo`. La versión instalada en Contabo se confirma por separado con `git log -1 --oneline` en `~/htdocs/soft-lingerie.com`.

## Verificaciones registradas

- **Producción.** El piloto PSE por $7.500 COP se aprobó, descontó inventario y notificó la compra. La cola quedó resuelta en una consulta sin cambiar la versión del pago. Se confirmó la apertura con `eb6b408`. No consta aquí la verificación del aviso de la primera venta pública posterior.
- **Limpieza.** L1 separó avisos, L2 retiró el cobro anterior, L3 conservó el rastreo histórico y L4 retiró la configuración obsoleta. L5 (`a23ee49`) registró 82 pruebas del motor y 120 de integración, historial y panel, además de TypeScript, ESLint de pagos y compilación aislada. El lint general registró 140 problemas preexistentes.
- **Después de L5.** Hasta `47c09cc` se ajustaron las tarjetas del catálogo, la ficha, la visibilidad por grupo y el ajuste de referencias largas en rastreo.

## Para continuar

1. Revisar `git status -sb` y la tarea autorizada. Mantener las salidas breves. El propietario autorizó guardar cada corrección verificada en un commit local. Pedir autorización para publicar, integrar ramas, avanzar de fase, aplicar SQL o intervenir en producción.
2. Conservar `referencia_wompi` para pedidos anteriores. No repetir el piloto, la apertura ni las migraciones instaladas. La etiqueta `v1.0-pre-davipay` identifica el código anterior a la migración, no un respaldo de datos.
3. Consultar solo lo necesario en [pagos y pruebas](README.md), [cola y recuperación](cola-davipay.md), [mantenimiento](../modo-mantenimiento.md) o [despliegue](../../README.md#despliegue).

El historial de la limpieza se puede consultar con `git log --oneline ca2a663..a23ee49`.
