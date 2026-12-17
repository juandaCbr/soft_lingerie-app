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
    builder.onResolve({filter:/^next\/(script|navigation)$/},args=>({path:args.path,namespace:'stub'}));
    builder.onLoad({filter:/.*/,namespace:'stub'},args=>({contents:args.path==='next/script'
      ? 'export default function Script({src,onReady}){window.src=src;queueMicrotask(onReady);return null;}'
      : 'export const useRouter=()=>({replace:path=>window.destination=path});'}));
  }}],
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {SmartCheckout} from './components/checkout/SmartCheckout';
    window.opens=0;
    window.ePayco={checkout:{configure(options){window.options=options;
      return {setHooks(hooks){window.hooks=hooks},open(){window.opens++}};}}};
    createRoot(document.querySelector('main')).render(<SmartCheckout reference="SOFT-1796396400000-demo"
      total={41000} city="Valledupar" edit={()=>{}}/>);
  `}});
const browser = await chromium.launch({channel:'msedge',headless:true});
try {
  const page = await browser.newPage({offline:true,serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  const origin='https://tienda.example';
  const requests=[];
  await page.route('**/*',route=>{
    const req=route.request();
    if(req.url()===origin+'/checkout') return route.fulfill({contentType:'text/html',body:'<main></main>'});
    requests.push([req.url(),req.postData()]);
    return route.fulfill({json:{sessionId:'fake-session',test:true}});
  });
  await page.goto(origin+'/checkout');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const pay = page.getByRole('button',{name:/Pagar/});
  await pay.click();
  await page.waitForFunction(()=>window.opens===1);
  assert.equal(await page.evaluate(()=>window.src),'https://checkout.epayco.co/checkout-v2.js');
  assert.deepEqual(await page.evaluate(()=>window.options),{sessionId:'fake-session',type:'onpage',test:true});
  await page.evaluate(()=>window.hooks.onClosed());
  await pay.click();
  await page.waitForFunction(()=>window.opens===2);
  assert.deepEqual(requests,[[origin+'/api/davipay/session',JSON.stringify({reference:'SOFT-1796396400000-demo'})]]);
  await page.evaluate(()=>window.hooks.onResponse({ref_payco:'123',status:'APPROVED'}));
  assert.equal(await page.evaluate(()=>window.destination),'/gracias?smart=1&ref=SOFT-1796396400000-demo&city=Valledupar&ref_payco=123');
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  console.log('Smart Checkout · Edge sin red OK');
} finally { await browser.close(); }
