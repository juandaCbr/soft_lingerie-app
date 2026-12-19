// Fases 7.3 a 7.5. Montar catálogo, despacho y rastreo React en Edge con API y portapapeles simulados. Sin red.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const { chromium } = createRequire(import.meta.url)(join(tmpdir(),'soft-checkout-preview/node_modules/playwright-core'));
const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import { createRoot } from 'react-dom/client';
    import Panel from './app/admin/transportadoras/page';
    import { DespachoPedido } from './components/admin/DespachoPedido';
    import { RastreoDespacho } from './components/RastreoDespacho';
    const root = createRoot(document.body);
    window.rastrear = id => root.render(<RastreoDespacho pedido={{
      transportadora_id:id, empresa_envio:'Ejemplo', ciudad:id===0?'Valledupar':'Bogotá',
      numero_guia:id===0?'DOMICILIO-123':'001-ABC',
    }}/>);
    root.render(<Panel />);
    window.abrir = (id,ciudad) => root.render(<DespachoPedido key={id}
      pedido={{id,ciudad,nombre_cliente:'Demo'}} cerrar={()=>root.render(null)}
      confirmado={()=>root.render(<p>Confirmado</p>)} />);
  ` },
  plugins: [{ name:'link', setup(build) {
    build.onResolve({ filter:/app\/lib\/supabase$/ },()=>({path:'db',namespace:'db'}));
    build.onLoad({ filter:/.*/,namespace:'db' },()=>({contents:'export const supabase={rpc:(name,args)=>window.consultar(name,args)}'}));
    build.onResolve({ filter:/^next\/link$/ },() => ({ path:'link', namespace:'mock' }));
    build.onLoad({ filter:/.*/, namespace:'mock' },() => ({ contents:'export default "a"' }));
  } }],
  define: { 'process.env.NODE_ENV':'"production"' }, bundle:true, write:false, jsx:'automatic',
});
const browser = await chromium.launch({ channel:'msedge',headless:true });
try {
  const page = await browser.newPage({ offline:true });
  page.setDefaultTimeout(15000);
  page.on('pageerror',error => console.error(error.message));
  // Una página con origen permite a Edge aislar el iframe sandbox sin navegar a Internet.
  await page.route('**/*',route => route.request().url() === 'https://panel.invalid/'
    ? route.fulfill({ contentType:'text/html',body:'<!doctype html><body></body>' }) : route.abort());
  await page.goto('https://panel.invalid/');
  await page.evaluate(() => {
    const rows = [
      { id:0,nombre:'Domicilio Local',activa:true,url_rastreo:null },
      { id:1,nombre:'Ejemplo',activa:true,url_rastreo:'javascript:alert(1)' },
    ];
    window.fetch = async (url,options) => {
      if (url==='/api/admin/revalidate-display') return Response.json({});
      if (!url.startsWith('/api/admin/transportadoras')) throw Error('Ruta inesperada');
      if (!options.body) return Response.json({rows,total:rows.length});
      const body = JSON.parse(options.body);
      if (options.method==='POST') rows.push({ ...body,id:2,actualizado_en:'2026-12-19T12:00:00Z' });
      else {
        if (body.id!==2 || !body.actualizado_en) throw Error('Edición inesperada');
        rows[2]=body;
      }
      return Response.json(body);
    };
  });
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const button = name => page.getByRole('button',{name,exact:true});
  await page.getByText('Registro protegido').waitFor();
  assert.equal(await button('Editar Domicilio Local').count(),0);
  assert.equal(await page.getByText('Probar enlace').count(),0);
  await button('Nueva transportadora').click();
  await page.getByLabel('Nombre comercial').fill('Mensajería demo');
  await page.getByLabel('Enlace de rastreo').fill('http://example.org');
  assert.equal(await button('Guardar').isDisabled(),true);
  await page.getByLabel('Enlace de rastreo').fill('https://example.org/rastreo');
  const link = page.getByRole('link',{name:'Probar enlace'});
  assert.equal(await link.getAttribute('href'),'https://example.org/rastreo');
  assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
  await button('Guardar').click();
  await button('Editar Mensajería demo').click();
  await page.getByLabel('Activa para nuevos despachos').uncheck();
  await button('Guardar').click();
  await page.getByText('Inactiva',{exact:true}).waitFor();
  await button('Editar Mensajería demo').click();
  await page.getByLabel('Activa para nuevos despachos').check();
  await page.getByLabel('Enlace de rastreo').fill('');
  await button('Guardar').click();
  await page.getByText('Sin enlace de rastreo').waitFor();
  assert.equal(await page.getByText('Activa',{exact:true}).count(),3);
  await page.evaluate(() => {
    window.despachos=[];
    window.consultas=0;
    window.fetch=async (url,options) => {
      if (url!=='/api/admin/despachos') throw Error('Ruta inesperada');
      if (!options.body) {
        window.consultas++;
        return Response.json(window.consultas===1 ? [] : [{id:8,nombre:'Demo nacional'}]);
      }
      window.despachos.push(JSON.parse(options.body));
      return Response.json({ok:true});
    };
    window.abrir(1,'Bogotá');
  });
  await page.getByText('No hay transportadoras comerciales activas.').waitFor();
  await button('Actualizar transportadoras').click();
  await page.getByRole('combobox').selectOption('8');
  await page.getByLabel('Número de guía').fill('DOMICILIO-1');
  assert.equal(await button('Confirmar despacho').isDisabled(),true);
  await page.getByLabel('Número de guía').fill(' 001-ABC ');
  await button('Confirmar despacho').click();
  await page.getByText('Confirmado').waitFor();
  await page.evaluate(()=>window.abrir(2,'Valledupar'));
  await button('Confirmar domicilio').waitFor();
  assert.equal(await page.getByRole('combobox').count(),0);
  await button('Confirmar domicilio').click();
  await page.getByText('Confirmado').waitFor();
  assert.equal(await page.evaluate(()=>window.consultas),2);
  assert.deepEqual(await page.evaluate(()=>window.despachos),[
    {ventaId:1,transportadoraId:8,modalidad:'nacional',guia:'001-ABC'},
    {ventaId:2,transportadoraId:0,modalidad:'local'},
  ]);
  await page.evaluate(()=>{
    window.llamadas=[];
    window.consultar=async (name,args)=>{
      window.llamadas.push([name,args]);
      if (args.p_id===10) throw Error('Sin conexión');
      return {data:args.p_id===8?'https://example.org/actual':args.p_id===9?'javascript:alert(1)':null};
    };
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copia=text}}});
    window.rastrear(8);
  });
  const external=page.getByRole('link',{name:'Ir a rastrear ahora'});
  assert.equal(await external.getAttribute('href'),'https://example.org/actual');
  assert.equal(await external.getAttribute('rel'),'noopener noreferrer');
  const copy=button('Copiar número de guía');
  await copy.click();
  assert.equal(await page.evaluate(()=>window.copia),'001-ABC');
  for(const id of [9,10,11]) {
    await page.evaluate(value=>window.rastrear(value),id);
    await page.waitForFunction(value=>window.llamadas.at(-1)[1].p_id===value,id);
    assert.equal(await external.count(),0);
    assert.equal(await copy.count(),1);
  }
  await page.evaluate(()=>window.rastrear(0));
  await page.getByText('Envío local').waitFor();
  assert.equal(await copy.count(),0);
  assert.doesNotMatch(await page.locator('body').innerText(),/DOMICILIO-123/);
  assert.deepEqual(await page.evaluate(()=>window.llamadas),[8,9,10,11].map(p_id=>['url_rastreo_transportadora',{p_id}]));
  console.log('Catálogo, despachos, rastreo y copia validados sin red.');
} finally { await browser.close(); }
