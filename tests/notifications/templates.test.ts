// Fase 3. Verifica HTML, texto y enlaces de React Email con datos ficticios. Sin red ni envíos.
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderNotification } from '@/modules/notifications/templates';

const product = { nombre: 'Prenda <especial>', color: 'Marfil', talla: 'M', cantidad: 2,
  precio_unitario: 35000, thumb: '/uploads/productos/12/prenda-thumb.webp' };
const datos = { referencia: 'PRUEBA & 123', direccion: 'Dirección ficticia, Valledupar',
  productos: [product, { ...product, thumb: 'https://example.invalid/a.webp' }],
  envio: 6000, total: 146000, transportadora: 'Transportadora ficticia', guia: 'ABC123' };
const base = { id: 1, bloqueo_id: 'local', destinatario: 'cliente@example.invalid', asunto: 'Pedido', datos };

for (const plantilla of ['compra_v1','despacho_nacional_v1','despacho_local_v1','entrega_v1']) {
  test(plantilla, async () => {
    const { html, text } = await renderNotification({ ...base, plantilla });
    for (const value of [html,text]) {
      assert.ok(value.includes('https://soft-lingerie.com/rastreo?ref=PRUEBA%20%26%20123'));
      assert.ok(value.includes('https://wa.me/'));
      assert.doesNotMatch(value,/example\.invalid/);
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

test('rechaza datos incompletos y versiones desconocidas', async () => {
  for (const plantilla of ['desconocida','compra_v1','despacho_nacional_v1']) {
    await assert.rejects(renderNotification({ ...base, plantilla, datos: { referencia: 'PRUEBA' } }));
  }
});
