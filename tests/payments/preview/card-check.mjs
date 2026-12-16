// Fase 14.4. Verifica privacidad y validaciones. Prueba el formulario con esbuild y Edge como check.mjs. SDK ficticio, sin red ni llaves.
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
    await page.route('http://localhost:3000/', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
    await page.goto('http://localhost:3000/');
    page.on('console', entry => {
      if (/424242|detalle privado|sim_ok|test@example/.test(entry.text())) errors.push('Registro sensible');
    });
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
    for (const [index,value,expected] of [[2,'4242424242424241','número'],[2,'0000000000000000','número'],
      [3,'13','mes'],[4,'99','año'],[4,'2000','vencida'],[5,'12a','seguridad']]) {
      await page.evaluate(([i,v]) => {
        const values = ['Prueba','test@example.invalid','4242424242424242','12','2099','123'];
        values[i] = v;
        document.querySelectorAll('input').forEach((el,j) => el.value = values[j]);
        document.querySelector('form').requestSubmit();
      }, [index,value]);
      await page.getByRole('alert').filter({hasText:expected}).waitFor();
    }
    assert.equal(await page.evaluate(() => calls.length), 0);
    async function submit() {
      await page.evaluate(() => {
        const form = document.querySelector('form');
        // LEGACY-WOMPI | FASE 14.4 | INICIO · Los ceros ya no son una tarjeta válida.
        // const values = ['Prueba','test@example.invalid','0000000000000000','12','2099','000'];
        // LEGACY-WOMPI | FASE 14.4 | FIN
        const values = ['Prueba','test@example.invalid','4242424242424242','12','2099','123'];
        form.querySelectorAll('input').forEach((el,i) => el.value = values[i]);
        if (Array.from(new FormData(form)).length) throw Error('Datos serializables');
        form.requestSubmit();
        form.requestSubmit();
      });
    }
    await submit();
    assert.equal(await page.evaluate(() => calls.length), 1);
    assert.equal(await inputs.evaluateAll(nodes => nodes.every(n => !n.value)), true);
    await page.evaluate(() => calls[0]({message:'detalle privado'}));
    await page.locator('[role=alert]').waitFor();
    assert.equal(await inputs.evaluateAll(nodes => nodes.every(n => !n.value)), true);
    assert.doesNotMatch(await page.locator('body').innerText(), /detalle privado/);
    await submit();
    await page.clock.fastForward(31000);
    await page.getByRole('alert').filter({hasText:'tiempo de espera'}).waitFor();
    for (const invalid of [null, '', {}, 'a b', '123', '4242424242424242', 'x'.repeat(513), 'a\x00b']) {
      await submit();
      await page.evaluate(value => calls.pop()(null,value), invalid);
      await page.getByRole('alert').waitFor();
      assert.deepEqual(await page.evaluate(() => tokens), []);
    }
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
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length), 0);
    assert.deepEqual(errors, []);
  }
  console.log('Formulario 14.4 OK');
} finally {
  await browser.close();
}
