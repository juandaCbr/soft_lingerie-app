// DaviPay agregado. Validar el total con envío antes de guardar o reservar, también en servidor.
export const MINIMO_DAVIPAY_COP = 5000;
export const MENSAJE_MINIMO_DAVIPAY =
  `El mínimo de DaviPay es $${MINIMO_DAVIPAY_COP.toLocaleString('es-CO')} COP con envío incluido. Ajusta tu carrito para continuar.`;

// Fase 7. Centraliza tarifas y la exención de envío del producto de pruebas.
// La comparten checkout y servidor; no usar nombres enviados por el navegador para cotizar.
export const CHECKOUT_ENVIO = {
  ciudadLocal: 'Valledupar',
  costoCiudadLocal: 6_000,
  costoNacional: 19_900,
} as const;

const PRODUCTO_PRUEBA = 'Producto de prueba';

type LineaParaEnvio = { nombre?: unknown };

/** Un carrito vacío o mixto nunca recibe la exención del producto de prueba. */
export function tieneEnvioGratisProductoPrueba(lineas: readonly LineaParaEnvio[]): boolean {
  if (!lineas.length) return false;
  const nombrePrueba = PRODUCTO_PRUEBA.toLocaleLowerCase('es-CO');
  return lineas.every(linea =>
    typeof linea.nombre === 'string' &&
    linea.nombre.trim().toLocaleLowerCase('es-CO') === nombrePrueba
  );
}

export function esCiudadEnvioLocal(ciudad: string): boolean {
  const normalized = ciudad.trim().toLowerCase();
  if (!normalized) return false;
  return normalized === CHECKOUT_ENVIO.ciudadLocal.toLowerCase();
}

export function getCostoEnvioCheckout(ciudad: string, lineas?: readonly LineaParaEnvio[]): number {
  const normalized = ciudad.trim();
  if (!normalized) return 0;
  if (lineas && tieneEnvioGratisProductoPrueba(lineas)) return 0;
  if (esCiudadEnvioLocal(normalized)) {
    return CHECKOUT_ENVIO.costoCiudadLocal;
  }
  return CHECKOUT_ENVIO.costoNacional;
}
