// SC1. Probar en Edge sin red que una apertura incierta bloquea el segundo clic y conserva el carrito.
// Conciliación DaviPay. Verificar en Edge aislado que la revisión no reinicia el SDK ni vacía el carrito.
// SC1. Verificar modo público en Edge con SDK simulado y sin pagos.
// SC1. Comprobar entrega local sin ciudad en el retorno simulado de Edge.
// SC1. Probar retorno y reintento en Edge con respuestas locales. Sin contactar a la tienda.
// SC1. Probar el botón alojado en Edge sin red, con SDK, router y sesión ficticios.
// Solo el identificador del pedido sale del componente. Un callback no aprueba la venta.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';

const { chromium } = createRequire(import.meta.url)(join(tmpdir(),'soft-checkout-preview/node_modules/playwright-core'));
const bundle = await build({bundle:true,write:false,jsx:'automatic',platform:'browser',
  plugins:[{name:'next-test',setup(builder){
    builder.onResolve({filter:/^(next\/link|@\/context\/CartContext|@\/components\/ui\/CieloRosa)$/},args=>({path:args.path,namespace:'ui'}));
    builder.onLoad({filter:/.*/,namespace:'ui'},()=>({contents:
      'export default function Link(){return null};export function CieloRosa(){return null};export const useCart=()=>({clearCart(){window.cleared=true}});'}));
    builder.onResolve({filter:/^next\/(script|navigation)$/},args=>({path:args.path,namespace:'stub'}));
    builder.onLoad({filter:/.*/,namespace:'stub'},args=>({contents:args.path==='next/script'
      ? 'export default function Script({src,onReady}){window.src=src;queueMicrotask(onReady);return null;}'
      : 'export const useSearchParams=()=>new URL(window.destination,location.origin).searchParams;export const useRouter=()=>({replace:path=>window.destination=path});'}));
  }}],
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {SmartCheckout} from './components/checkout/SmartCheckout';
    import Gracias from './app/gracias/page';
    window.opens=0;
    window.ePayco={checkout:{configure(options){window.options=options;
      return {setHooks(hooks){window.hooks=hooks},open(){window.opens++}};}}};
    const root=createRoot(document.querySelector('main'));
    window.result=()=>root.render(<Gracias/>);
    root.render(<SmartCheckout live reference="SOFT-1796396400000-demo"
      total={41000} edit={()=>{}}/>);
  `}});
const browser = await chromium.launch({channel:'msedge',headless:true});
try {
  const page = await browser.newPage({offline:true,serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  const origin='https://tienda.example';
  for (const retry of [true,false]) {
    const probe=await browser.newPage({offline:true,serviceWorkers:'block'});
    probe.setDefaultTimeout(5000);
    await probe.route('**/*',route=>route.request().url()===origin+'/checkout'
      ? route.fulfill({contentType:'text/html',body:'<main></main>'})
      : route.fulfill({status:503,json:{error:'Error simulado',retry}}));
    await probe.goto(origin+'/checkout');
    await probe.addScriptTag({content:bundle.outputFiles[0].text});
    await probe.getByRole('button',{name:/Pagar/}).click();
    await probe.getByRole('alert').waitFor();
    assert.equal(await probe.getByRole('button',{name:/Pagar|Pendiente/}).isEnabled(),retry);
    assert.equal(await probe.getByText('Verificar mi pago').count(),retry?0:1);
    assert.equal(await probe.evaluate(()=>window.opens===0 && !window.cleared),true);
    await probe.close();
  }
  const requests=[];
  await page.route('**/*',route=>{
    const req=route.request();
    if(req.url()===origin+'/checkout') return route.fulfill({contentType:'text/html',body:'<main></main>'});
    requests.push([req.url(),req.postData()]);
    return route.fulfill({json:{sessionId:'fake-session',test:false}});
  });
  await page.goto(origin+'/checkout');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const pay = page.getByRole('button',{name:/Pagar/});
  await pay.click();
  await page.waitForFunction(()=>window.opens===1);
  assert.equal(await page.evaluate(()=>window.src),'https://checkout.epayco.co/checkout-v2.js');
  assert.deepEqual(await page.evaluate(()=>window.options),{sessionId:'fake-session',type:'onpage',test:false});
  await page.evaluate(()=>window.hooks.onClosed());
  await pay.click();
  await page.waitForFunction(()=>window.opens===2);
  assert.deepEqual(requests,[[origin+'/api/davipay/session',JSON.stringify({reference:'SOFT-1796396400000-demo',live:true})]]);
  await page.evaluate(()=>window.hooks.onResponse({ref_payco:'123',status:'APPROVED'}));
  assert.equal(await page.evaluate(()=>window.destination),'/gracias?smart=1&ref=SOFT-1796396400000-demo&ref_payco=123');
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  await page.evaluate(()=>window.hooks.onResponse({data:{ref_payco:'browser'},x_ref_payco:'fallback'}));
  assert.match(await page.evaluate(()=>window.destination),/ref_payco=browser$/);
  let checks=0;
  let status={ok:false,status:'PENDING'};
  await page.route('**/api/davipay/status',route=>{
    checks++;
    return route.fulfill({json:status});
  });
  await page.evaluate(()=>{
    const timer=window.setTimeout;
    window.setTimeout=(fn,ms,...args)=>timer(fn,ms===3000?10:ms,...args);
    window.result();
  });
  await page.getByText('Pago sin confirmar').waitFor();
  assert.equal(checks,5);
  assert.equal(await pay.count(),0);
  status={ok:false,status:'REVIEW'};
  await page.getByRole('button',{name:'Consultar estado'}).click();
  await page.getByText('Tu pago está en revisión').waitFor();
  await page.waitForTimeout(120);
  assert.equal(checks,6);
  assert.equal(await pay.count(),0);
  assert.equal(await page.evaluate(()=>window.opens),2);
  assert.equal(await page.evaluate(()=>Boolean(window.cleared)),false);
  status={ok:false,status:'DECLINED',test:false,retry:true,total:41000};
  await page.evaluate(()=>{window.destination+='&consulta=1';window.result()});
  await pay.click();
  await page.waitForFunction(()=>window.opens===3);
  assert.deepEqual(requests[1],requests[0]);
  status={ok:false,status:'APPROVED',test:true};
  await page.evaluate(()=>{window.hooks.onResponse({});window.result()});
  await page.getByText('Prueba aprobada').waitFor();
  assert.equal(await page.evaluate(()=>Boolean(window.cleared)),false);
  status={ok:true,status:'APPROVED',localDelivery:true};
  await page.evaluate(()=>{window.destination='/gracias?smart=1&ref=SOFT-1796396400000-demo';window.result()});
  await page.getByText(/Prioridad Valledupar/).waitFor();
  assert.equal(await page.evaluate(()=>window.cleared),true);
  console.log('Smart Checkout · Edge sin red OK');
} finally { await browser.close(); }
