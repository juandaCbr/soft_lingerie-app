// Fase 14.7. Comparte la prueba aislada con PostgreSQL opcional. Solo rutas interceptadas y entradas ficticias.
import { pathToFileURL } from 'node:url';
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
export async function checkCardSdk(flow) {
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
    if (flow) {
      await page.context().addCookies([{ name:'soft_checkout_'+flow.reference, value:flow.session,
        url:origin, httpOnly:true, sameSite:'Strict' }]);
      await page.route(origin+'/preview/card', async route => {
        try {
          const req = route.request();
          assert.equal(req.method(), 'POST');
          const body = req.postDataJSON();
          assert.deepEqual(body, {orderReference:flow.reference, token:'sim_result'});
          const cookie = await req.headerValue('cookie');
          assert.ok(cookie && cookie.includes('soft_checkout_'));
          const result = await flow.submit({cookie,body});
          return route.fulfill({json:result});
        } catch (error) {
          errors.push(error.message);
          return route.fulfill({status:400,json:{}});
        }
      });
    }
    for (const [mode,key] of [['production','fake'],['test',''],['test','fake']]) {
      const bundle = await build({ bundle: true, write: false, jsx: 'automatic',
        define: { 'process.env.NODE_ENV': JSON.stringify(mode),
          'process.env.NEXT_PUBLIC_DAVIPAY_TOKENIZATION_KEY': JSON.stringify(key) },
        stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
          import {createRoot} from 'react-dom/client';
          import {LocalCardTokenization} from './modules/payments/adapters/davipay/LocalCardTokenization';
          window.tokens = [];
          // LEGACY-WOMPI | FASE 14.7 | INICIO · Conservar la comprobación unitaria y permitir la integral.
          // createRoot(document.querySelector('main')).render(<LocalCardTokenization onToken={t => tokens.push(t)} />);
          // LEGACY-WOMPI | FASE 14.7 | FIN
          const orderReference = ${JSON.stringify(flow?.reference ?? null)};
          function onToken(token) {
            if (!orderReference) return tokens.push(token);
            window.result = fetch('/preview/card', {method:'POST', credentials:'same-origin',
              headers:{'Content-Type':'application/json'}, body:JSON.stringify({orderReference,token})})
              .then(response => response.json());
          }
          createRoot(document.querySelector('main')).render(<LocalCardTokenization onToken={onToken} />);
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
    if (flow) {
      const result = await page.evaluate(() => window.result);
      assert.deepEqual(errors, []);
      assert.equal(await page.evaluate(() => document.cookie.includes('soft_checkout_')), false);
      assert.deepEqual(result.outcome, {status:'PENDING',reason:'PROCESSING'});
      assert.doesNotMatch(JSON.stringify(result), /sim_result|424242/);
    } else {
      assert.deepEqual(await page.evaluate(() => tokens), ['sim_result']);
    }
    // El SDK sí guarda configuración y sesión. Buscar únicamente los datos del formulario y el token.
    assert.equal(await page.evaluate(markers => {
      const saved = JSON.stringify([localStorage, sessionStorage, document.cookie, document.body.innerText]);
      return markers.some(value => saved.includes(value)) || /\b123\b/.test(saved);
    }, [...values.slice(0,3), 'sim_result']), false);
    console.log('SDK local OK, dos solicitudes interceptadas');
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await checkCardSdk();
