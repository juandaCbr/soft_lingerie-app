// Fase 14.4. Comprueba rastros de datos ficticios. Prueba ePayco.js real con Edge, Playwright y esbuild. Sin .env, red ni datos reales.
// Copias temporales de code.jquery.com/jquery-3.7.1.min.js y checkout.epayco.co/epayco.min.js.
// El navegador verifica la integridad antes de ejecutar. Nunca reenviar solicitudes al proveedor.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';

const dir = join(tmpdir(), 'soft-checkout-preview');
const { chromium } = createRequire(import.meta.url)(join(dir, 'node_modules/playwright-core'));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const origin = 'http://localhost:3000';
  const api = 'https://api.secure.payco.co/token/';
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(4000);
  const calls = [];
  const errors = [];
  page.on('console', entry => {
    if (/424242|Prueba Local|test@example|sim_result|\b123\b/.test(entry.text())) errors.push('Registro sensible');
  });
  page.on('pageerror', e => errors.push(e.name));
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === origin + '/') return route.fulfill({ contentType: 'text/html', body: '<main></main>' });
    const file = url === origin + '/preview/jquery-3.7.1.min.js' ? 'jquery-3.7.1.min.js'
      : url === origin + '/preview/epayco.min.js' ? 'epayco-14-3.min.js' : null;
    if (file) return route.fulfill({ path: join(dir, file), contentType: 'application/javascript' });
    if ([api+'encrypt', api+'tokenize'].includes(url) && route.request().method() === 'POST') {
      calls.push(url);
      return route.fulfill({ headers: { 'Access-Control-Allow-Origin': origin },
        json: { data: { status: 'created', token: url === api+'encrypt' ? 'fake_session' : 'sim_result' } } });
    }
    errors.push('Solicitud inesperada');
    return route.abort();
  });
  for (const [mode,key] of [['production','fake'],['test',''],['test','fake']]) {
    const bundle = await build({ bundle: true, write: false, jsx: 'automatic',
      define: { 'process.env.NODE_ENV': JSON.stringify(mode),
        'process.env.NEXT_PUBLIC_DAVIPAY_TOKENIZATION_KEY': JSON.stringify(key) },
      stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
        import {createRoot} from 'react-dom/client';
        import {LocalCardTokenization} from './modules/payments/adapters/davipay/LocalCardTokenization';
        window.tokens = [];
        createRoot(document.querySelector('main')).render(<LocalCardTokenization onToken={t => tokens.push(t)} />);
      ` } });
    await page.goto(origin);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    if (!key || mode === 'production') {
      await page.waitForTimeout(150);
      assert.equal(await page.locator('input, script[src]').count(), 0);
      assert.equal(await page.evaluate(() => !!window.ePayco), false);
    }
  }
  await page.locator('form').waitFor();
  const values = ['Prueba Local','test@example.com','4242424242424242','12',String(new Date().getFullYear()+2),'123'];
  for (const [i,value] of values.entries()) await page.locator('input').nth(i).fill(value);
  await page.locator('button').click();
  await page.locator('[role=status], [role=alert]').waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(calls, [api+'encrypt', api+'tokenize']);
  assert.deepEqual(await page.evaluate(() => tokens), ['sim_result']);
  // El SDK sí guarda configuración y sesión. Buscar únicamente los datos del formulario y el token.
  assert.equal(await page.evaluate(markers => {
    const saved = JSON.stringify([localStorage, sessionStorage, document.cookie, document.body.innerText]);
    return markers.some(value => saved.includes(value)) || /\b123\b/.test(saved);
  }, [...values.slice(0,3), 'sim_result']), false);
  console.log('SDK local OK, dos solicitudes interceptadas');
} finally {
  await browser.close();
}
