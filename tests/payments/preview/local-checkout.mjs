// Fase 14.11. Verificar comprobantes, panel local y descuentos sin duplicar ventas al repetir la confirmación.
// Fase 14.10. Verificar los cuatro flujos en Edge. Solo POST al simulador y sin datos del comprador.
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
      // LEGACY-WOMPI | FASE 14.11 | INICIO · El panel y el checkout comparten contexto.
      // const page = await browser.newPage({viewport:{width,height:880},serviceWorkers:'block'});
      // LEGACY-WOMPI | FASE 14.11 | FIN
      const context = await browser.newContext({viewport:{width,height:880},serviceWorkers:'block'});
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      const errors = [];
      const channels = [];
      let last;
      page.on('pageerror',e=>errors.push(e.name));
      page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,90));});
      await page.route('**/*',route=>{
        const req = route.request();
        if (req.url()===origin+'/checkout' && req.method()==='GET') return route.continue();
        if (req.url()===origin+'/simulation' && req.method()==='POST') {
          const data = req.postDataJSON();
          last=data;
          if (data.op==='start') channels.push(data.channel);
          const keys = data.op==='start' ? ['channel','id','op','scenario','shipping'] : ['id','op'];
          if (Object.keys(data).sort().join()!==keys.join()) errors.push('Campos no permitidos');
          return route.continue();
        }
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
      async function simulate(scenario,action,expected) {
        await page.getByLabel('Resultado de la simulación').selectOption(scenario);
        await button('Simular pago de $41.000').click();
        if (action==='Confirmar código') {
          const otp = page.getByLabel('Código de prueba');
          await otp.fill('000000');
          await button(action).click();
          assert.equal(await otp.evaluate(el=>el.validity.valid),false);
          await otp.fill('001234');
        }
        await button(action).click();
        await page.getByText(expected,{exact:true}).waitFor();
        if (expected==='Pago pendiente') {
          await button('Consultar estado').click();
          await page.getByText('Pago aprobado',{exact:true}).waitFor();
        }
        const receipt = await page.getByRole('link',{name:/Ver pedido SL-/}).getAttribute('href');
        const repeated = await page.evaluate(async body => {
          const response = await fetch('/simulation',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify(body)});
          return response.json();
        },last);
        assert.equal(receipt,'/admin#'+repeated.receipt);
        const approved = ['aprobado','espera','sin-respuesta'].includes(scenario);
        assert.equal(repeated.stockApplied,approved);
        const admin = await page.context().newPage();
        await admin.goto(origin+receipt);
        const order = admin.locator('#'+repeated.receipt);
        assert.match(await order.innerText(),approved ? /Descontado/ : /Sin descuento/);
        await admin.close();
        await fits();
        await button('Nueva prueba').click();
      }
      values[2]='4242424242424242';
      for (const [i,value] of values.entries()) await card.nth(i).fill(value);
      await button('Validar tarjeta').click();
      if (width===390) await simulate('aprobado','Autorizar con 3DS','Pago aprobado');
      else await simulate('cancelado','Autorizar con 3DS','Pago cancelado');
      await button('PSE / Nequi').click();
      await page.getByLabel('Entidad financiera').selectOption('Nequi');
      await button('Validar datos').click();
      await page.getByRole('status').waitFor();
      await simulate('rechazado','Aceptar en Nequi','Pago rechazado');
      await page.getByLabel('Entidad financiera').selectOption('Banco de prueba');
      await button('Validar datos').click();
      await simulate('espera','Autorizar en el banco','Pago pendiente');
      await button('DaviPlata').click();
      await button('Validar datos').click();
      await page.getByRole('status').waitFor();
      await simulate('sin-respuesta','Confirmar código','Pago pendiente');
      assert.deepEqual(channels,['CARD','NEQUI','PSE','DAVIPLATA']);
      assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length+document.cookie.length),0);
      assert.deepEqual(errors,[]);
      await context.close();
    }
    console.log('Checkout local OK · 390 y 1280 px');
  } finally { await browser.close(); }
}
