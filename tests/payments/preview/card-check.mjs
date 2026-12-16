// Fase 14.2. Prueba el formulario con esbuild y Edge como check.mjs. SDK ficticio, sin red ni llaves.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)(join(tmpdir(), 'soft-checkout-preview/node_modules/playwright-core'));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  for (const mode of ['production', 'test']) {
    const page = await browser.newPage({ offline: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', () => errors.push('Solicitud externa'));
    const bundle = await build({ bundle: true, write: false, jsx: 'automatic',
      define: { 'process.env.NODE_ENV': JSON.stringify(mode) },
      stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
        import {createRoot} from 'react-dom/client';
        import {DaviPayCardForm} from './modules/payments/adapters/davipay/DaviPayCardForm';
        window.calls = [];
        window.tokens = [];
        const sdk = {setPublicKey(key) {this.key = key}, token: {create(wrapped, done) {
          if (sdk.key !== 'fake' || wrapped[0] !== document.querySelector('form')) throw Error();
          calls.push(done);
        }}};
        const root = createRoot(document.body);
        window.closeForm = () => root.unmount();
        root.render(<DaviPayCardForm sdk={sdk} publicKey="fake" wrapForm={f => [f]} onToken={t => tokens.push(t)} />);
      ` } });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
    assert.deepEqual(errors, []);
    if (mode === 'production') {
      assert.equal(await page.locator('input').count(), 0);
      continue;
    }
    await page.clock.install();
    const inputs = page.locator('input');
    const keys = ['name','email','number','exp_month','exp_year','cvc'];
    assert.deepEqual(await inputs.evaluateAll(nodes => nodes.map(n => n.dataset.epayco)), keys.map(k => 'card['+k+']'));
    async function submit() {
      await page.evaluate(() => {
        const form = document.querySelector('form');
        const values = ['Prueba','test@example.invalid','0000000000000000','12','2099','000'];
        form.querySelectorAll('input').forEach((el,i) => el.value = values[i]);
        if (Array.from(new FormData(form)).length) throw Error('Datos serializables');
        form.requestSubmit();
        form.requestSubmit();
      });
    }
    await submit();
    assert.equal(await page.evaluate(() => calls.length), 1);
    await page.evaluate(() => calls[0]({message:'detalle privado'}));
    await page.locator('[role=alert]').waitFor();
    assert.equal(await inputs.evaluateAll(nodes => nodes.every(n => !n.value)), true);
    assert.doesNotMatch(await page.locator('body').innerText(), /detalle privado/);
    await submit();
    await page.clock.fastForward(31000);
    await page.locator('[role=alert]').waitFor();
    await submit();
    await page.evaluate(() => {
      calls[1](null,'tardio');
      calls[2](null,'sim_ok');
      calls[2](null,'duplicado');
    });
    await page.locator('[role=status]').waitFor();
    assert.deepEqual(await page.evaluate(() => tokens), ['sim_ok']);
    assert.doesNotMatch(await page.content(), /sim_ok/);
    assert.deepEqual(errors, []);
  }
  console.log('Formulario 14.2 OK');
} finally {
  await browser.close();
}
