// Fase 11. Verifica el HTML local con Playwright Core temporal y Edge sin red ni perfiles del usuario.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)(join(tmpdir(), 'soft-checkout-preview/node_modules/playwright-core'));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  for (const width of [360, 1366]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, offline: true });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/^https?:/.test(request.url())) errors.push('Solicitud externa'); });
    const button = name => page.getByRole('button', { name }).click();
    async function check(text) {
      await page.getByText(text).first().waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    for (const [method, outcome] of [['Tarjeta','approved'], ['PSE','pending'], ['DaviPlata','declined']]) {
      await page.goto(pathToFileURL(join(tmpdir(), 'soft-lingerie-fase11.html')).href);
      await check('$75.000');
      await page.getByRole('radio', { name: /Bogotá/ }).check();
      await check('$88.900');
      await button('Continuar al pago');
      await check('Elige cómo pagar');
      await page.getByRole('radio', { name: method }).check();
      if (method === 'PSE') await page.getByLabel('Entidad de prueba').selectOption('Nequi');
      await button(/Simular pago/);
      await check('DEMO-1');
      await page.getByLabel('Resultado de la consulta').selectOption(outcome);
      await button(/Simular/);
      if (outcome === 'pending') {
        await check('Pago por verificar');
        await button(/Simular consulta/);
        await check('DEMO-1');
      }
      if (outcome === 'declined') {
        await check('Pago rechazado');
        await button(/Volver a métodos/);
        await button(/Simular pago/);
        await check('DEMO-2');
        await button(/Salir sin confirmar/);
        await check('Pago por verificar');
      } else await check('Pago aprobado');
      assert.deepEqual(errors, []);
      console.log(width, method, outcome);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
