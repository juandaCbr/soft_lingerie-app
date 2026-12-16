// Fase 12. Recorre el panel local con Playwright Core temporal y Edge sin conexión. Solo ejemplos.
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
    page.setDefaultTimeout(3000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/^https?:/.test(request.url())) errors.push('Solicitud externa'); });
    const click = name => page.getByRole('button', { name }).click();
    const check = async text => {
      await page.getByText(text).first().waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    };
    const act = async name => {
      await click(name);
      await click('Confirmar simulación');
      await check('Admin demo');
    };
    await page.goto(pathToFileURL(join(tmpdir(), 'soft-lingerie-fase12.html')).href);
    await click('Alertas');
    await check('Pedidos (2)');
    await act('Registrar revisión manual');
    await check('Posible doble cobro');
    await click('Pedido #102');
    await act('Consultar pago simulado');
    await check('Venta pendiente · Sin descuento');
    await check('Aprobado por consulta');
    assert.equal(await page.getByRole('button', { name: /confirmación histórica/ }).count(), 0);
    await click('Pedido #103');
    await act('Simular recuperación');
    await check('Stock descontado');
    await click('Pedido #104');
    await click('Simular confirmación histórica');
    await click('Cancelar');
    await check('Sin acciones registradas');
    await act('Simular confirmación histórica');
    await check('Venta pagada · Sin descuento');
    await click('Pedido #105');
    await act('Archivar pedido');
    await act('Restaurar pedido');
    await check('TX-105-A');
    assert.equal(await page.getByText('Admin demo').count(), 2);
    assert.deepEqual(errors, []);
    console.log(width, 'cinco pedidos verificados');
    await page.close();
  }
} finally {
  await browser.close();
}
