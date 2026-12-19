// Fase 5. Montar el panel React en Edge con esbuild y API simulada. Sin servidor, credenciales ni red.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const { chromium } = createRequire(import.meta.url)(join(tmpdir(),'soft-checkout-preview/node_modules/playwright-core'));
const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import { createRoot } from 'react-dom/client';
    import Panel from './app/admin/notificaciones/page';
    createRoot(document.body).render(<Panel />);
  ` },
  plugins: [{ name:'link', setup(build) {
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
    window.fetch = async (url,options) => {
      const action = options.body ? JSON.parse(options.body).action : null;
      if (action === 'preview') return Response.json({ html:'<p>Ejemplo</p>', text:'Ejemplo plano' });
      if (action) throw Error('Operación externa no permitida');
      const params = new URL(url,'https://example.invalid').searchParams;
      const state = params.get('state') || 'FALLIDO';
      return Response.json({ mode:'Desactivado',used:61,limit:80,warning:60,canTest:false,
        types:[{ id:1, nombre:'Compra', asunto:'Pedido', activo:true, prioridad:1, max_intentos:5 }],
        total:21, rows:[{ id:1, tipo_id:1, estado:state, referencia:'DEMO-'+params.get('page'),
          intentos:1, creado_en:'2026-12-19T10:00:00Z' }] });
    };
  });
  await page.addScriptTag({ content:bundle.outputFiles[0].text });
  await page.getByText('Reintentar').waitFor();
  await page.getByLabel('Estado',{ exact:true }).selectOption('REVISION');
  await page.getByText(/Verifica la aceptación/).waitFor();
  assert.equal(await page.getByText('Reintentar').count(),0);
  await page.getByRole('button',{ name:'Vista previa' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button',{ name:'Escritorio' }).click();
  await dialog.getByRole('button',{ name:'Texto' }).click();
  await page.getByText('Ejemplo plano').waitFor();
  assert.ok(await page.getByText('Enviar prueba al buzón autorizado').isDisabled());
  await page.getByText('Cerrar',{ exact:true }).click();
  console.log('Panel verificado con API simulada');
} finally {
  await browser.close();
}
