// Fase 14.9. Prueba el lanzador con Edge y Playwright Core temporal. Solo navegación local y datos ficticios.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export async function verifyCheckout(origin) {
  assert.equal(new URL(origin).hostname,'127.0.0.1');
  const {chromium} = createRequire(import.meta.url)(join(tmpdir(),'soft-checkout-preview/node_modules/playwright-core'));
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    for (const width of [390,1280]) {
      const page = await browser.newPage({viewport:{width,height:880},serviceWorkers:'block'});
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on('pageerror',e=>errors.push(e.name));
      page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,90));});
      await page.route('**/*',route=>{
        const req = route.request();
        if (req.url()===origin+'/checkout' && req.method()==='GET') return route.continue();
        errors.push('Solicitud fuera de la página');
        return route.abort();
      });
      await page.goto(origin+'/checkout');
      const button = name=>page.getByRole('button',{name,exact:true});
      const field = name=>page.locator('[name='+name+']');
      const fits = async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
      await page.getByText('$41.000',{exact:true}).waitFor();
      await fits();
      await field('telefono').fill('1');
      await button('Confirmar información').click();
      await page.getByRole('alert').waitFor();
      await field('telefono').fill('3000000000');
      await field('departamento').selectOption('Antioquia');
      await field('ciudad').selectOption('Medellín');
      await page.getByText('$54.900',{exact:true}).waitFor();
      await button('Confirmar información').click();
      await button('Editar envío').click();
      assert.equal(await field('ciudad').inputValue(),'Medellín');
      await field('departamento').selectOption('Cesar');
      await button('Confirmar información').click();
      await page.getByText('$41.000',{exact:true}).waitFor();
      await fits();
      const card = page.locator('[data-epayco]');
      const values = ['Prueba Local','local@example.invalid','4242424242424241','12','2099','123'];
      for (const [i,value] of values.entries()) await card.nth(i).fill(value);
      await button('Validar tarjeta').click();
      await page.getByRole('alert').waitFor();
      await card.nth(2).fill('4242424242424242');
      await button('Validar tarjeta').click();
      await page.getByRole('status').waitFor();
      await button('Editar datos de pago').click();
      assert.equal(await card.nth(2).inputValue(),'');
      await button('PSE / Nequi').click();
      await page.getByLabel('Entidad financiera').selectOption('Nequi');
      await button('Validar datos').click();
      await page.getByRole('status').waitFor();
      await button('DaviPlata').click();
      await button('Validar datos').click();
      await page.getByRole('status').waitFor();
      assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length+document.cookie.length),0);
      assert.deepEqual(errors,[]);
      await page.close();
    }
    console.log('Checkout local OK · 390 y 1280 px');
  } finally { await browser.close(); }
}
