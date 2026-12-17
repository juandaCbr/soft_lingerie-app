// Fase 14.10. Empaqueta React y Tailwind en memoria para el proceso local.
// Solo el artículo ficticio se incluye en la página. CSP restringida al simulador del mismo origen, sin SDK externos.
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';

export async function checkoutDocument(item) {
  const entry = 'scripts/DaviPayLocalCheckout.tsx';
  const sources = [entry,'components/checkout/CheckoutShippingForm.tsx','modules/payments/adapters/davipay/DaviPayCardForm.tsx'];
  const from = 'app/globals.css';
  const styles = (await readFile(from,'utf8')).replace('@import "tailwindcss";',
    '@import "tailwindcss" source(none);\n'+sources.map(src=>'@source "../'+src+'";').join('\n'));
  const { css } = await postcss([tailwind()]).process(styles,{from});
  const bundle = await build({entryPoints:[entry],bundle:true,jsx:'automatic',minify:true,
    platform:'browser',write:false,define:{'process.env.NODE_ENV':'"test"'}});
  const script = bundle.outputFiles[0].text.replaceAll('</script','<\\/script');
  const data = JSON.stringify(item).replaceAll('&','&amp;').replaceAll("'",'&#39;').replaceAll('<','&lt;');
  return res => {
    const nonce = randomBytes(24).toString('base64');
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':`default-src 'none'; connect-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`});
    res.end(`<!doctype html><html lang="es-CO"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Finalizar compra · Soft Lingerie · Prueba DaviPay</title>
      <style nonce="${nonce}">${css}
      body{background:#fdf8f6;font-family:system-ui}button,select{cursor:pointer}
      :focus-visible{outline:3px solid #64435a;outline-offset:3px}
      input,select{min-width:0;max-width:100%}
      </style></head><body><div id="root" data-item='${data}'></div>
      <script nonce="${nonce}">${script}</script></body></html>`);
  };
}
