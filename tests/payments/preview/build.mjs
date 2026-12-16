// Fase 12. Comparte el empaquetado local con el panel ficticio. Solo admite entradas predefinidas.
// Fase 11. Empaqueta la demostración con esbuild y Tailwind en el directorio temporal. Sin servidor ni .env.
import { build } from 'esbuild';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const from = 'app/globals.css';
// LEGACY-WOMPI | FASE 12 | INICIO
// Sustituir la entrada fija por selección local. Regresión en check.mjs y admin-check.mjs.
/*
const styles = (await readFile(from, 'utf8')).replace('@import "tailwindcss";',
  '@import "tailwindcss" source(none);\n@source "../tests/payments/preview/Checkout.tsx";');
const { css } = await postcss([tailwind()]).process(styles, { from });
const bundle = await build({ entryPoints: ['tests/payments/preview/Checkout.tsx'], bundle: true,
  jsx: 'automatic', minify: true, write: false, platform: 'browser' });
const output = join(tmpdir(), 'soft-lingerie-fase11.html');
*/
// LEGACY-WOMPI | FASE 12 | FIN
const admin = process.argv[2] === 'admin';
const entry = 'tests/payments/preview/' + (admin ? 'Admin' : 'Checkout') + '.tsx';
const styles = (await readFile(from, 'utf8')).replace('@import "tailwindcss";',
  `@import "tailwindcss" source(none);\n@source "../${entry}";`);
const { css } = await postcss([tailwind()]).process(styles, { from });
const bundle = await build({ entryPoints: [entry], bundle: true, jsx: 'automatic',
  minify: true, write: false, platform: 'browser' });
const output = join(tmpdir(), admin ? 'soft-lingerie-fase12.html' : 'soft-lingerie-fase11.html');
await writeFile(output, `<!doctype html><html lang="es-CO"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'">
<title>Soft Lingerie · Simulación DaviPay</title><style>${css}
body{background:#fdf8f6;font-family:system-ui}button,label,select{cursor:pointer}input{accent-color:#4a1d44}
:focus-visible{outline:3px solid #64435a;outline-offset:3px}</style></head>
<body><div id="root"></div><script>${bundle.outputFiles[0].text}</script></body></html>`);
console.log(output);
