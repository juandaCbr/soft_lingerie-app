// Fase 7. Prueba la exención de envío del checkout sin red ni Supabase.
// Depende de checkout-config; protege tarifas normales y carritos vacíos o mixtos.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHECKOUT_ENVIO,
  getCostoEnvioCheckout,
  tieneEnvioGratisProductoPrueba,
} from '../../app/lib/checkout-config';

const productoPrueba = { nombre: 'Producto de prueba' };
const productoRegular = { nombre: 'Conjunto Aura' };

test('Producto de prueba solo tiene envío gratis local y nacional', () => {
  for (const ciudad of ['Valledupar', 'Bogotá']) {
    assert.equal(getCostoEnvioCheckout(ciudad, [productoPrueba]), 0);
  }
  assert.equal(tieneEnvioGratisProductoPrueba([productoPrueba, productoPrueba]), true);
});

test('la comparación admite espacios laterales y diferencias de mayúsculas', () => {
  assert.equal(tieneEnvioGratisProductoPrueba([{ nombre: '  PRODUCTO DE PRUEBA  ' }]), true);
  assert.equal(getCostoEnvioCheckout('Valledupar', [{ nombre: ' producto de prueba ' }]), 0);
});

test('un carrito mixto conserva la tarifa local o nacional', () => {
  const lineas = [productoPrueba, productoRegular];
  assert.equal(tieneEnvioGratisProductoPrueba(lineas), false);
  assert.equal(getCostoEnvioCheckout('Valledupar', lineas), CHECKOUT_ENVIO.costoCiudadLocal);
  assert.equal(getCostoEnvioCheckout('Bogotá', lineas), CHECKOUT_ENVIO.costoNacional);
});

test('otros productos, nombres parciales y carritos vacíos no reciben la exención', () => {
  for (const lineas of [
    [productoRegular],
    [{ nombre: 'Producto de prueba 2' }],
    [{ nombre: null }],
    [],
  ]) {
    assert.equal(tieneEnvioGratisProductoPrueba(lineas), false);
    assert.equal(getCostoEnvioCheckout('Valledupar', lineas), CHECKOUT_ENVIO.costoCiudadLocal);
  }
});
