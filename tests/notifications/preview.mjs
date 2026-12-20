// Fase 7.5 y saludo. Revisar presentación y enlaces de React Email en Edge con Playwright, sin red ni envíos.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { renderNotification } from '../../modules/notifications/templates.tsx';

const { chromium } = createRequire(import.meta.url)(join(tmpdir(),'soft-checkout-preview/node_modules/playwright-core'));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ offline: true });
  await page.route('**/*', route => route.abort());
  for (const plantilla of ['compra_v1','despacho_local_v1','despacho_nacional_v1','entrega_v1']) {
    const { html } = await renderNotification({ plantilla, asunto: 'Prueba', datos: {
      referencia: 'PRUEBA'.repeat(12), cliente: 'EMERSON DEMO', direccion: 'Dirección ficticia', total: 96000, envio: 6000,
      productos: [{ nombre: 'Ejemplo', cantidad: 2, precio_unitario: 45000, color: 'Rosa', talla: 'M' }],
      transportadora: 'Ejemplo', guia: 'ABC'.repeat(20), url_rastreo: 'https://example.org/rastreo',
    } });
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.setContent(html);
      const saludo = page.getByText('Hola, Emerson', {exact:true});
      assert.equal(await saludo.count(),1);
      assert.ok(await saludo.isVisible());
      assert.ok(await saludo.evaluate(el => {
        const style = getComputedStyle(el);
        return style.fontWeight === '700' && style.color === 'rgb(74, 29, 68)' &&
          el.getBoundingClientRect().right <= innerWidth;
      }));
      assert.equal(await page.locator('a[href="https://example.org/rastreo"]').count(),plantilla==='despacho_nacional_v1'?1:0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector('.card').offsetWidth <= 600 &&
        [...document.images].every(img => !img.naturalWidth) &&
        [...document.querySelectorAll('h1,a')].every(el => el.offsetHeight > 0 &&
          el.getBoundingClientRect().right <= innerWidth)), plantilla);
    }
  }
  console.log('8 vistas verificadas sin imágenes');
} finally {
  await browser.close();
}
