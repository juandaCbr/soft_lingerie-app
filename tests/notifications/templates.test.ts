// Tras fase 7. Numeración visible de pedidos en Supabase. Conservar referencias de pago e historial.
// Fase 7.5 y saludo. Verifica HTML, texto y compatibilidad de eventos de React Email. Sin red ni envíos.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { renderNotification } from '@/modules/notifications/templates';
import { normalizeNombreCliente } from '@/app/lib/utils';

const product = { nombre: 'Prenda <especial>', color: 'Marfil', talla: 'M', cantidad: 2,
  precio_unitario: 35000, thumb: '/uploads/productos/12/prenda-thumb.webp' };
const datos = { referencia: 'PRUEBA & 123', cliente: normalizeNombreCliente('Emerson Pérez'), direccion: 'Dirección ficticia, Valledupar',
  productos: [product, { ...product, thumb: 'https://example.invalid/a.webp' }],
  envio: 6000, total: 146000, transportadora: 'Transportadora ficticia', guia: 'ABC123' };
const base = { id: 1, bloqueo_id: 'local', destinatario: 'cliente@example.invalid', asunto: 'Pedido', datos };

test('Número visible y enlace con referencia original', async () => {
  const {html,text} = await renderNotification({...base, plantilla:'compra_v1', datos:{...datos, numero_pedido:10001}});
  for (const contenido of [html,text]) {
    assert.match(contenido, /#10001/);
    assert.match(contenido, /rastreo\?ref=PRUEBA%20%26%20123/);
  }
});

// Detectar cambios de bg-cream sin depender del CSS de la tienda al enviar.
const cream = readFileSync('app/globals.css', 'utf8').match(/--color-cream:\s*(#[\da-f]{6});/i)?.[1];
assert.ok(cream);

for (const plantilla of ['compra_v1','despacho_nacional_v1','despacho_local_v1','entrega_v1']) {
  test(plantilla, async () => {
    const { html, text } = await renderNotification({ ...base, plantilla });
    assert.ok(html.includes('background-color:' + cream));
    for (const value of [html,text]) {
      assert.equal(value.includes('https://soft-lingerie.com/rastreo?ref=PRUEBA%20%26%20123'), plantilla !== 'despacho_nacional_v1');
      assert.ok(value.includes('https://wa.me/'));
      assert.doesNotMatch(value,/example\.invalid/);
      assert.match(value, /Hola, (?:<!-- -->)?Emerson/);
      assert.doesNotMatch(value, /Pérez/);
    }
    assert.ok(html.includes('https://soft-lingerie.com/logo.jpg'));
    assert.doesNotMatch(html, /<especial>/);
    assert.equal(text.includes('ABC123'), plantilla === 'despacho_nacional_v1');
    assert.equal(text.includes('Dirección ficticia'), plantilla === 'compra_v1');
    if (plantilla === 'compra_v1') {
      assert.ok(html.includes('https://soft-lingerie.com' + product.thumb));
      assert.ok(html.includes('/images/placeholder.webp'));
      assert.match(text,/146\.000 COP/);
      assert.match(text,/Talla M/);
    }
    if (plantilla === 'despacho_local_v1') assert.match(text,/teléfono/);
    if (plantilla === 'entrega_v1') {
      for (const version of [html, text]) {
        assert.match(version, /lavar tus prendas a mano con agua fría y jabón suave/);
        assert.doesNotMatch(version, /etiqueta/i);
      }
    }
  });
}

test('el enlace nacional usa la instantánea sin adjuntar guía ni referencia', async () => {
  const url_rastreo = 'https://example.org/consulta';
  const {html,text} = await renderNotification({...base,plantilla:'despacho_nacional_v1',datos:{...datos,url_rastreo}});
  for (const value of [html,text]) {
    assert.ok(value.includes(url_rastreo));
    assert.match(value,/ABC123/);
    assert.match(value,/copia la guía/i);
    assert.doesNotMatch(value,/rastreo\?ref|<script|onclick/i);
  }
  assert.ok(html.includes('href="'+url_rastreo+'"'));
  const local = await renderNotification({...base,plantilla:'despacho_local_v1',datos:{...datos,url_rastreo,guia:'DOMICILIO-1'}});
  assert.doesNotMatch(local.text+local.html,/DOMICILIO-1|example.org/);
});

test('eventos antiguos y enlaces inválidos conservan la guía sin botón externo', async () => {
  for (const url_rastreo of [undefined,null,'','http://example.org','javascript:alert(1)','https://u:p@example.org']) {
    const {html,text} = await renderNotification({...base,plantilla:'despacho_nacional_v1',datos:{...datos,url_rastreo}});
    assert.match(text,/ABC123/);
    assert.doesNotMatch(html+text,/Rastrear mi envío|example.org|javascript:|href="#"/i);
  }
});

test('el saludo usa solo el primer nombre y tolera datos ausentes o inválidos', async () => {
  const nombre = (cliente: unknown) => renderNotification({
    ...base, plantilla: 'compra_v1', datos: { ...datos, cliente },
  });
  for (const value of ['  Emerson   Pérez  ', 'Emerson\u0007Pérez', 'Emerson\nPérez']) {
    const { html, text } = await nombre(value);
    assert.match(html, /Hola, (?:<!-- -->)?Emerson/);
    assert.match(text, /Hola, Emerson/);
    assert.doesNotMatch(html + text, /Pérez/);
  }
  for (const value of [undefined, null, '', '   ', ' \u0007\u200b ', 123, {}, '123 Pérez',
    'cliente@example.invalid', 'Ana<script>', 'https://example.org']) {
    const { html, text } = await nombre(value);
    assert.doesNotMatch(html + text, /Hola, /);
    assert.match(text, /Recibimos tu pago/);
  }
  for (const [entrada,esperado] of [['MARÍA-JOSÉ LÓPEZ','María-José'],['D’ANGELO RUIZ','D’Angelo'],
    ['a\u0301NGELA'.toUpperCase(),'Ángela'],['maría pérez','María'],['DeAnna Ruiz','DeAnna']]) {
    const {html,text} = await nombre(entrada);
    assert.ok(html.includes(esperado));
    assert.ok(text.includes('Hola, '+esperado));
  }
  const long = await nombre('A'.repeat(60));
  assert.ok(long.text.includes('Hola, A' + 'a'.repeat(39)));
  assert.ok(!long.text.includes('A' + 'a'.repeat(40)));
});

test('rechaza datos incompletos y versiones desconocidas', async () => {
  for (const plantilla of ['desconocida','compra_v1','despacho_nacional_v1']) {
    await assert.rejects(renderNotification({ ...base, plantilla, datos: { referencia: 'PRUEBA' } }));
  }
});
