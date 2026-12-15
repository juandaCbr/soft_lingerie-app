/**
 * Fase 1. Comprueba los destinos de pago con node:test y dominios ficticios.
 * No abre el navegador ni realiza solicitudes de red.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { redirectAction } from '../../modules/payments/core/action';

const origins = ['https://banco.example'];

test('conserva la ruta y los parámetros del banco autorizado', () => {
  const url = 'https://banco.example/pagar?sesion=abc%2Fdef';
  assert.deepEqual(redirectAction(url, origins), { type: 'REDIRECT', url });
});

test('rechaza destinos relativos, orígenes ajenos, credenciales y protocolos inseguros', () => {
  for (const url of [
    '/pago', '//banco.example', 'http://banco.example', 'javascript:void(0)',
    'https://banco.example.otro.example', 'https://banco.example:8443',
    'https://banco.example@otro.example', 'https://usuario@banco.example',
  ]) {
    assert.throws(() => redirectAction(url, origins), /Destino de pago/);
  }
  assert.throws(() => redirectAction(origins[0], []), /no autorizado/);
});
