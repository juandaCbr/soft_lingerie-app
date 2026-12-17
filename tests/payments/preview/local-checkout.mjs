// Fase 14.12. Compras simuladas en Edge con ambas tarifas y panel de PostgreSQL temporal. Bloquear tráfico externo.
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
  const receipts = new Set();
  let remaining = 5;
  let paid = 0;
  try {
    for (const width of [390,1280]) {
      const local = width===390;
      const amount = local ? 41000 : 54900;
      const price = '$'+amount.toLocaleString('es-CO');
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
      // LEGACY-WOMPI | FASE 14.12 | INICIO · Cubrir también la pestaña administrativa.
      // await page.route('**/*',route=>{
      // LEGACY-WOMPI | FASE 14.12 | FIN
      await context.route('**/*',route=>{
        const req = route.request();
        if (req.url()===origin+'/admin' && req.method()==='GET') return route.continue();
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
      // LEGACY-WOMPI | FASE 14.12 | INICIO · Conservar Medellín en escritorio.
      // await field('departamento').selectOption('Cesar');
      // LEGACY-WOMPI | FASE 14.12 | FIN
      if (local) await field('departamento').selectOption('Cesar');
      await button('Confirmar información').click();
      await page.getByText(price,{exact:true}).waitFor();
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
        await button('Simular pago de '+price).click();
        const link = page.getByRole('link',{name:/Ver pedido SL-/});
        const receipt = await link.getAttribute('href');
        assert.match(receipt,/^\/admin#SL-\d+$/);
        assert.ok(!receipts.has(receipt));
        receipts.add(receipt);
        const [admin] = await Promise.all([context.waitForEvent('page'),link.click()]);
        await admin.waitForURL(origin+receipt);
        const order = admin.locator(receipt.slice(6));
        const inventory = () => admin.getByText('Conjunto de prueba · Talla 1 · '+remaining+' uds.',{exact:true}).waitFor({timeout:5000});
        await inventory();
        const initial = await order.textContent();
        assert.ok(initial.includes(price) && initial.includes(local?'Valledupar':'Envío nacional'));
        assert.match(initial,/Por autorizar/);
        assert.match(initial,/Sin descuento/);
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
          await admin.reload();
          assert.match(await order.textContent(),/Pendiente/);
          await inventory();
          await button('Consultar estado').click();
          await page.getByText('Pago aprobado',{exact:true}).waitFor();
        }
        assert.equal(await link.getAttribute('href'),receipt);
        const repeated = await page.evaluate(async body => {
          const response = await fetch('/simulation',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify(body)});
          return response.json();
        },last);
        assert.equal(receipt,'/admin#'+repeated.receipt);
        const approved = ['aprobado','espera','sin-respuesta'].includes(scenario);
        assert.equal(repeated.stockApplied,approved);
        // LEGACY-WOMPI | FASE 14.12 | INICIO · Actualizar la pestaña abierta desde el comprobante.
        // const admin = await page.context().newPage();
        // await admin.goto(origin+receipt);
        // const order = admin.locator('#'+repeated.receipt);
        // LEGACY-WOMPI | FASE 14.12 | FIN
        if (approved) { remaining--; paid+=amount; }
        await admin.getByRole('link',{name:'Actualizar'}).click();
        await admin.waitForURL(origin+'/admin');
        await inventory();
        assert.equal(await admin.locator('article').count(),receipts.size);
        assert.ok((await admin.locator('main').textContent()).includes('Total aprobado · $'+paid.toLocaleString('es-CO')+' COP'));
        assert.ok((await order.textContent()).includes({APPROVED:'Aprobado',DECLINED:'Rechazado',FAILED:'Fallido',CANCELLED:'Cancelado'}[repeated.status]));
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
      if (local) await simulate('rechazado','Aceptar en Nequi','Pago rechazado');
      else await simulate('aprobado','Aceptar en Nequi','Pago aprobado');
      await page.getByLabel('Entidad financiera').selectOption('Banco de prueba');
      await button('Validar datos').click();
      if (local) await simulate('espera','Autorizar en el banco','Pago pendiente');
      else await simulate('rechazado','Autorizar en el banco','Pago rechazado');
      await button('DaviPlata').click();
      await button('Validar datos').click();
      await simulate('error','Confirmar código','Error en el pago');
      await button('Validar datos').click();
      await page.getByRole('status').waitFor();
      await simulate('sin-respuesta','Confirmar código','Pago pendiente');
      // LEGACY-WOMPI | FASE 14.12 | INICIO · Añadir el error antes del último pago.
      // assert.deepEqual(channels,['CARD','NEQUI','PSE','DAVIPLATA']);
      // LEGACY-WOMPI | FASE 14.12 | FIN
      assert.deepEqual(channels,['CARD','NEQUI','PSE','DAVIPLATA','DAVIPLATA']);
      assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length+document.cookie.length),0);
      assert.deepEqual(errors,[]);
      await context.close();
    }
    assert.equal(remaining,0);
    assert.equal(paid,232800);
    console.log('Checkout local OK · 10 pedidos, 5 aprobados, $232.800 COP · 390 y 1280 px');
  } finally { await browser.close(); }
}
