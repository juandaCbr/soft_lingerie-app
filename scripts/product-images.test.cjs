/* eslint-disable @typescript-eslint/no-require-imports */
// Pruebas sin red ni BD real. Los handlers usan disco temporal y Auth/PostgREST simulados.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');
const sharp = require('sharp');
const { PDFDocument, PDFName, PDFRawStream } = require('pdf-lib');

const repo = path.resolve(__dirname, '..');

function harness(env, state) {
  const cache = new Map();
  const sharedGlobal = {};
  function load(relative) {
    const filename = path.resolve(repo, relative);
    if (cache.has(filename)) return cache.get(filename);
    const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const mod = { exports: {} };
    const client = {
      auth: { getUser: async () => {
        state.tokenChecked = true;
        return { data: { user: state.authorized ? { id: 'admin' } : null }, error: null };
      } },
      from: (table) => {
        const query = {
          select: () => query,
          eq: () => query,
          single: async () => table === 'perfiles'
            ? { data: { es_admin: state.admin }, error: null }
            : { data: state.dbError ? null : { id: 42, imagenes_locales: state.saved }, error: state.dbError ? { message: 'DB unavailable' } : null },
        };
        return query;
      },
    };
    const req = (id) => {
      if (filename.endsWith('product-image-client.ts') && id === './upload-with-retry') {
        return { fetchImagenesAdmin: async () => state.limitsResponse || Response.json({ success: true, limits: { files: 8, originalBytes: 100 * 1024 * 1024, fileBytes: 5 * 1024 * 1024, requestBytes: 20 * 1024 * 1024 } }) };
      }
      if (id === 'crypto') return { randomBytes: (size) => state.forcedRandom || require('node:crypto').randomBytes(size) };
      if (id === '@supabase/supabase-js') return { createClient: () => client };
      if (id === 'next/server') return { NextResponse: { json: (data, opts = {}) => Response.json(data, opts) } };
      if (id === 'node:fs/promises' || id === 'fs/promises') return {
        ...fsp,
        statfs: state.diskFreeBytes === undefined ? fsp.statfs : async () => ({ bavail: typeof state.diskFreeBytes === 'function' ? state.diskFreeBytes() : state.diskFreeBytes, bsize: 1 }),
        writeFile: async (file, bytes, opts) => {
          if (state.failWrite && file.endsWith('-detail.webp')) {
            throw Object.assign(new Error('EACCES: simulated write failure'), { code: 'EACCES' });
          }
          return fsp.writeFile(file, bytes, opts);
        },
      };
      if (id.startsWith('@/')) return load(id.slice(2) + '.ts');
      if (id.startsWith('.')) return load(path.relative(repo, path.resolve(path.dirname(filename), id + '.ts')));
      return require(id);
    };
    vm.runInThisContext('(function(require,module,exports,process,globalThis,document,Image,URL){' + source + '\n})', { filename })(req, mod, mod.exports, { env }, sharedGlobal, state.browser?.document, state.browser?.Image, state.browser?.URL || URL);
    cache.set(filename, mod.exports);
    return mod.exports;
  }
  return load;
}

const jsonRequest = (route, body, authorized = true) => new Request('http://localhost/' + route, {
  method: 'POST', headers: authorized ? { Authorization: 'Bearer test-token' } : {}, body: JSON.stringify(body),
});

// Ejecuta el handler real del formulario sin navegador, con sus dependencias explícitas.
function submitHandler(file, scope) {
  const text = fs.readFileSync(path.join(repo, file), 'utf8');
  const start = text.indexOf('  const handleSubmit =');
  const end = text.indexOf('\n  };', start) + '\n  };'.length;
  assert(start >= 0 && end > start);
  const source = text.slice(start, end).replace('const handleSubmit =', 'module.exports =');
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { ...scope, module: mod, console: { error() {}, warn() {} }, FormData, URL });
  return mod.exports;
}

test('formularios: no publicar altas incompletas y conservar la selección al editar', async () => {
  for (const mode of ['success', 'validation-error', 'upload-error', 'db-error', 'edit-success', 'edit-validation-error', 'edit-db-error']) {
    const calls = [];
    const old = { thumb: '/uploads/productos/antes-42/a-thumb.webp', detail: '/uploads/productos/antes-42/a-detail.webp' };
    const added = { thumb: '/uploads/productos/42/b-thumb.webp', detail: '/uploads/productos/42/b-detail.webp' };
    let savedUpdate;
    const noOp = () => {};
    const client = {
      from: (table) => {
        let operation;
        const query = {
          insert: (data) => { operation = 'insert'; calls.push([table, 'insert', data]); return query; },
          update: (data) => { operation = 'update'; calls.push([table, 'update', data]); if (table === 'productos') savedUpdate = data; return query; },
          delete: () => query, eq: () => query, select: () => query,
          single: async () => ({ data: { id: 42 }, error: operation === 'update' && mode.includes('db-error') ? { message: 'No se pudo guardar referencia' } : null }),
          then: (resolve) => resolve({ data: [], error: null }),
        };
        return query;
      },
      rpc: async () => ({ error: null }),
    };
    const scope = {
      stocksPorTalla: { 1: 3 }, colorSeleccionado: '1', archivosImagenes: [new File(['test'], 'foto.jpg')],
      formData: { nombre: 'Prueba', descripcion: '', precio: '10000', categoria: '', grupo_id: '', destacado_home: false, solo_catalogo: false },
      soloCatalogoDisponible: true, supabase: client,
      camposSoloCatalogo: ({ solo }) => ({ solo_catalogo: solo }),
      setLoading: noOp, setSaving: noOp, resetFormulario: noOp,
      router: { push: (url) => calls.push(['redirect', url]), refresh: noOp },
      toast: { error: (message) => calls.push(['error', message]), success: noOp },
      validarImagenesProducto: async () => {
        calls.push(['validation']);
        if (mode.includes('validation-error')) throw new Error('La foto supera el tamaño permitido');
      },
      uploadConReintento: async () => {
        calls.push(['upload']);
        return mode === 'upload-error' ? { ok: false, json: { error: 'EACCES al escribir en UPLOAD_DIR' } } : { ok: true, json: { success: true, imagenes_locales: [added] } };
      },
      limpiarImagenesProducto: async (id, images) => calls.push(['cleanup', id, images]),
      fetch: async (url) => { assert.equal(url, '/api/admin/revalidate-display'); return Response.json({}); },
      slugify: (s) => s.toLowerCase(), window: { scrollTo: noOp },
      idProducto: '42', imagenesLocales: [], imagenesGuardadas: [old], nuevasImagenes: [new File(['test'], 'foto.jpg')],
      nombre: 'Nombre cambiado', precio: '10000', categoria: '', descripcion: '', grupoId: '', destacadoHome: false,
      soloCatalogo: false, soloCatalogoAntes: false, previsualizaciones: [],
      normalizeImagenesLocales: (images) => images,
      setNuevasImagenes: noOp, setPrevisualizaciones: noOp, setImagenesGuardadas: noOp, setImagenesLocales: noOp,
    };
    const edit = mode.startsWith('edit-');
    await submitHandler(edit ? 'app/admin/productos/editar/[id]/page.tsx' : 'app/admin/productos/nuevo/page.tsx', scope)({ preventDefault: noOp });
    if (mode.includes('validation-error')) {
      assert(!calls.some(([table]) => ['productos', 'upload'].includes(table)));
      assert(calls.some(([op, message]) => op === 'error' && message.includes('tamaño')));
      continue;
    }
    if (!edit) {
      const insert = calls.find(([table, op]) => table === 'productos' && op === 'insert');
      assert.equal(insert[2][0].activo, false);
      const uploaded = calls.findIndex(([op]) => op === 'upload');
      assert(calls.findIndex(([table]) => table === 'producto_colores') < uploaded);
      assert(calls.findIndex(([table]) => table === 'producto_tallas') < uploaded);
      if (mode === 'upload-error') {
        assert.equal(savedUpdate, undefined);
        assert(calls.some(([op, message]) => op === 'error' && message.includes('EACCES')));
      } else if (mode === 'success') {
        assert.equal(savedUpdate.activo, true);
        assert.deepEqual(savedUpdate.imagenes_locales, [added]);
      }
    } else {
      // La foto retirada no reaparece al cambiar el nombre. Las referencias solo incluyen la nueva.
      assert.deepEqual(Array.from(savedUpdate.imagenes_locales), [added]);
      assert.equal(Object.hasOwn(savedUpdate, 'stock'), false);
      const cleanupCall = calls.find(([op]) => op === 'cleanup');
      assert.deepEqual(Array.from(cleanupCall[2]), mode === 'edit-success' ? [old] : [added]);
    }
    if (mode.includes('db-error')) {
      assert(calls.some(([op, message]) => op === 'error' && message.includes('referencia')));
      assert(calls.some(([op, , images]) => op === 'cleanup' && images[0] === added));
    }
  }
});

test('preparación de fotos: compresión, límites reales y errores sin enviar originales', async (t) => {
  const MB = 1024 * 1024;
  const limits = { files: 8, originalBytes: 100 * MB, fileBytes: 5 * MB, requestBytes: 20 * MB };
  function setup(options = {}) {
    let revoked = 0;
    let draws = 0;
    let conversions = 0;
    const canvas = { width: 0, height: 0,
      getContext: () => options.noContext ? null : { fillRect() {}, drawImage() { draws++; } },
      toBlob: (cb, type) => {
        conversions++;
        if (options.nullBlob) return cb(null);
        cb(new Blob([Buffer.alloc(options.tooLarge || (options.adaptive && conversions === 1) ? 1024 : 128)], { type }));
      },
    };
    const state = { browser: {
      document: { createElement: () => canvas },
      Image: class {
        naturalWidth = 2400; naturalHeight = 1600;
        set src(value) {
          if (!value) return;
          queueMicrotask(() => options.decodeFails ? this.onerror?.() : this.onload?.());
        }
      },
      URL: { createObjectURL: () => 'blob:test', revokeObjectURL: () => { revoked++; } },
    } };
    const client = harness({}, state)('app/lib/product-image-client.ts');
    return { client, state, canvas, counts: () => ({ revoked, draws, conversions }) };
  }
  await t.test('reduce un original pesado antes de validar el tamaño que se enviará', async () => {
    const fixture = setup();
    // El navegador está simulado: comprobar el tamaño de entrada sin reservar 76 MB de RAM.
    const original = { name: 'foto.png', size: 76 * MB, type: 'image/png' };
    const [prepared] = await fixture.client.prepararImagenesProducto([original], []);
    assert.notEqual(prepared, original);
    assert.equal(prepared.name, 'foto.jpg');
    assert.equal(prepared.type, 'image/jpeg');
    assert.equal(prepared.size, 128);
    assert.equal(fixture.canvas.width, 1200);
    assert.equal(fixture.canvas.height, 800);
    assert.equal(fixture.counts().revoked, 1);
  });
  await t.test('rechaza originales de más de 100 MB antes de decodificarlos', async () => {
    const fixture = setup();
    await assert.rejects(fixture.client.optimizarImagenProducto({ name: 'gigante.jpg', size: 101 * MB }, limits.fileBytes, limits.originalBytes), /100.00 MB/);
    assert.equal(fixture.counts().conversions, 0);
  });
  await t.test('el máximo original lo dicta la configuración recibida, sin un tope fijo en el navegador', async () => {
    const small = setup();
    small.state.limitsResponse = Response.json({ success: true, limits: { ...limits, originalBytes: 50 * MB } });
    const original = { name: 'camara.png', size: 76 * MB, type: 'image/png' };
    await assert.rejects(small.client.prepararImagenesProducto([original], []), /76.00 MB.*50.00 MB/);
    assert.equal(small.counts().conversions, 0);
    const larger = setup();
    larger.state.limitsResponse = Response.json({ success: true, limits: { ...limits, originalBytes: 150 * MB } });
    const [prepared] = await larger.client.prepararImagenesProducto([{ ...original, size: 120 * MB }], []);
    assert.equal(prepared.size, 128);
  });
  await t.test('reduce calidad y dimensiones si el primer resultado sigue siendo grande', async () => {
    const fixture = setup({ adaptive: true });
    assert.equal((await fixture.client.optimizarImagenProducto(new File(['x'], 'foto.png'), 512, limits.originalBytes)).size, 128);
    assert.equal(fixture.counts().conversions, 2);
    const failure = setup({ tooLarge: true });
    await assert.rejects(failure.client.optimizarImagenProducto(new File(['x'], 'foto.png'), 512), /foto.png.*límite/);
    assert.equal(failure.counts().draws, 4);
    assert.equal(failure.counts().revoked, 1);
  });
  await t.test('un error de lectura, canvas o blob rechaza la selección sin devolver el original', async () => {
    for (const options of [{ decodeFails: true }, { noContext: true }, { nullBlob: true }]) {
      const fixture = setup(options);
      await assert.rejects(fixture.client.optimizarImagenProducto(new File(['x'], 'fallida.heic'), limits.fileBytes, limits.originalBytes), /fallida.heic/);
      assert.equal(fixture.counts().revoked, 1);
    }
  });
  await t.test('distingue cantidad, peso individual y total; consulta límites configurados', async () => {
    const fixture = setup();
    const file = new File([Buffer.alloc(2 * MB)], 'grande.jpg');
    assert.throws(() => fixture.client.validarLoteImagenes([file], { ...limits, fileBytes: MB }), /grande.jpg.*2.00 MB.*1.00 MB/);
    assert.throws(() => fixture.client.validarLoteImagenes([file, file], { ...limits, requestBytes: 3 * MB }), /suman.*4.00 MB/);
    assert.throws(() => fixture.client.validarLoteImagenes(Array(9).fill(file), limits), /máximo 8/);
    fixture.state.limitsResponse = Response.json({ success: true, limits: { ...limits, files: 1 } });
    await assert.rejects(fixture.client.prepararImagenesProducto([file], [file]), /máximo 1/);
    assert.equal(fixture.counts().conversions, 0);
  });
});

test('imágenes locales: subida, edición, limpieza, lectura y PDF', async (t) => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'soft-product-images-'));
  const env = { UPLOAD_DIR: root, NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test' };
  const state = { authorized: true, admin: true, saved: [], failWrite: false, dbError: false };
  const load = harness(env, state);
  const upload = load('app/api/upload/route.ts');
  const cleanup = load('app/api/upload-cleanup/route.ts');
  const rename = load('app/api/upload-rename/route.ts');
  const paths = load('app/lib/product-image-files.ts');
  const bytes = await sharp({ create: { width: 900, height: 1200, channels: 3, background: '#a53e73' } }).png().toBuffer();
  const uploadRequest = (name = 'Prueba', id = '42', authorized = true) => {
    const fd = new FormData();
    fd.set('nombre_producto', name); fd.set('producto_id', id);
    fd.append('files', new File([bytes], 'foto.png', { type: 'image/png' }));
    return new Request('http://localhost/api/upload', { method: 'POST', headers: authorized ? { Authorization: 'Bearer test-token' } : {}, body: fd });
  };
  let original;
  try {
    await t.test('rechaza llamadas sin sesión, tokens inválidos y perfiles no admin', async () => {
      for (const route of [upload, cleanup, rename]) {
        const req = route === upload ? uploadRequest('Prueba', '42', false) : jsonRequest('api/images', { producto_id: 42 }, false);
        assert.equal((await route.POST(req)).status, 401);
      }
      state.authorized = false;
      assert.equal((await upload.POST(uploadRequest())).status, 401);
      state.authorized = true; state.admin = false;
      assert.equal((await upload.POST(uploadRequest())).status, 403);
      state.admin = true;
    });
    await t.test('sube WebP al volumen absoluto con tamaños previstos', async () => {
      const res = await upload.POST(uploadRequest());
      assert.equal(res.status, 200);
      original = (await res.json()).imagenes_locales[0];
      state.saved = [original];
      assert.match(original.thumb, /^\/uploads\/productos\/42\//);
      assert.equal((await sharp(await fsp.readFile(paths.productImageFile(original.thumb, '42'))).metadata()).width, 250);
      assert.equal((await sharp(await fsp.readFile(paths.productImageFile(original.detail, '42'))).metadata()).width, 700);
      assert((await fsp.stat(paths.productImageFile(original.detail, '42'))).size <= 100 * 1024);
    });
    await t.test('UPLOAD_DIR relativo resuelve el mismo directorio; renombrar no mueve ni recupera fotos', async () => {
      env.UPLOAD_DIR = path.relative(process.cwd(), root);
      assert.equal(paths.uploadRootDir(), root);
      const res = await rename.POST(jsonRequest('api/upload-rename', { producto_id: 42, nombre_anterior: 'Prueba', nombre_nuevo: 'Otro nombre' }));
      assert.equal(res.status, 200);
      assert.equal((await res.json()).changed, false);
      await fsp.access(paths.productImageFile(original.thumb, '42'));
      const next = await upload.POST(uploadRequest('Otro nombre'));
      assert.equal(next.status, 200);
      const image = (await next.json()).imagenes_locales[0];
      assert.match(image.thumb, /^\/uploads\/productos\/42\//);
      assert.notEqual(image.thumb, original.thumb);
      env.UPLOAD_DIR = root;
    });
    await t.test('fallo parcial de escritura conserva las fotos existentes y retira solo su subida', async () => {
      const dir = paths.productImagesDir('42');
      const before = (await fsp.readdir(dir)).sort();
      state.failWrite = true;
      const res = await upload.POST(uploadRequest());
      assert.equal(res.status, 500);
      assert.doesNotMatch(JSON.stringify(await res.json()), /EACCES|soft-product-images|\\Users\\/);
      assert.deepEqual((await fsp.readdir(dir)).sort(), before);
      state.failWrite = false;
    });
    await t.test('una colisión de nombre no sobrescribe ni borra un archivo existente', async () => {
      const before = (await fsp.readdir(paths.productImagesDir('42'))).sort();
      state.forcedRandom = Buffer.from(original.thumb.match(/-([a-f0-9]{24})-thumb/)[1], 'hex');
      const res = await upload.POST(uploadRequest());
      assert.equal(res.status, 500);
      assert.doesNotMatch(JSON.stringify(await res.json()), /EEXIST|soft-product-images|\\Users\\/);
      assert.deepEqual((await fsp.readdir(paths.productImagesDir('42'))).sort(), before);
      await sharp(await fsp.readFile(paths.productImageFile(original.thumb, '42'))).metadata();
      state.forcedRandom = null;
    });
    await t.test('limpieza no borra referencias actuales, listas vacías ni subidas simultáneas', async () => {
      const before = (await fsp.readdir(paths.productImagesDir('42'))).sort();
      for (const images of [[], [original]]) {
        const res = await cleanup.POST(jsonRequest('api/upload-cleanup', { producto_id: 42, imagenes_anteriores: images }));
        assert.equal(res.status, 200); assert.equal((await res.json()).deleted, 0);
      }
      const oldClient = await cleanup.POST(jsonRequest('api/upload-cleanup', { producto_id: 42, imagenes_locales: [] }));
      assert.equal(oldClient.status, 400);
      assert.deepEqual((await fsp.readdir(paths.productImagesDir('42'))).sort(), before);
    });
    await t.test('borra solo fotos retiradas de BD, incluso en carpetas antiguas con otro nombre', async () => {
      const legacy = { thumb: '/uploads/productos/nombre-antiguo-42/a-thumb.webp', detail: '/uploads/productos/nombre-antiguo-42/a-detail.webp' };
      const dir = path.dirname(paths.productImageFile(legacy.thumb, '42'));
      await fsp.mkdir(dir, { recursive: true });
      for (const src of Object.values(legacy)) await fsp.writeFile(paths.productImageFile(src, '42'), bytes);
      assert.equal((await paths.productImageFolders('42')).length, 2);
      const res = await cleanup.POST(jsonRequest('api/upload-cleanup', { producto_id: 42, imagenes_anteriores: [original, legacy] }));
      assert.equal(res.status, 200); assert.equal((await res.json()).deleted, 2);
      await fsp.access(paths.productImageFile(original.detail, '42'));
    });
    await t.test('un error de BD o referencias inválidas nunca permite borrar', async () => {
      state.dbError = true;
      assert.equal((await cleanup.POST(jsonRequest('api/upload-cleanup', { producto_id: 42, imagenes_anteriores: [original] }))).status, 409);
      state.dbError = false;
      for (const id of ['../42', '42/../../fuera', '-1', '0', '42abc']) {
        assert.equal((await upload.POST(uploadRequest('Prueba', id))).status, 400);
      }
      for (const src of ['/uploads/productos/otro-43/a.webp', '/uploads/productos/42/../../a.webp', '/uploads/productos/42/a%2f.webp', '/uploads/productos/42/a\\b.webp']) {
        assert.throws(() => paths.productImageFile(src, '42'));
      }
      env.UPLOAD_DIR = 'https://example.com/uploads';
      assert.throws(() => paths.uploadRootDir(), /ruta de disco/);
      env.UPLOAD_DIR = root;
    });
    await t.test('la ruta pública y el PDF leen los bytes desde el mismo volumen', async () => {
      const route = load('app/uploads/[[...path]]/route.ts');
      const res = await route.GET(new Request('http://localhost' + original.thumb), { params: Promise.resolve({ path: original.thumb.slice('/uploads/'.length).split('/') }) });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('Content-Type'), 'image/webp');
      const { crearPdfCatalogoTalla } = load('app/lib/pdf-catalogo-tallas.ts');
      const pdf = await PDFDocument.load(await crearPdfCatalogoTalla({
        talla: { nombre: 'M', slug: 'm', tallas: ['M'], cantidad: 1 },
        prendas: [{ id: '42', nombre: 'Prueba', precio: 10000, categoria: null, imagen: original.detail, href: null, colores: [], tallas: ['M'] }],
        origen: 'http://no-resuelve.invalid:9999',
      }));
      assert.equal(pdf.context.enumerateIndirectObjects().filter(([, obj]) => obj instanceof PDFRawStream && obj.dict.get(PDFName.of('Subtype'))?.toString() === '/Image').length, 1);
    });
  } finally {
    // mkdtemp generó un directorio exclusivo; comprobar el destino antes de borrarlo recursivamente.
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert(path.basename(root).startsWith('soft-product-images-'));
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test('seguridad de imágenes: límites de abuso sin tocar fotos existentes', async (t) => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'soft-product-security-'));
  const baseEnv = { UPLOAD_DIR: root, NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test' };
  const state = () => ({ authorized: true, admin: true, saved: [] });
  const bytes = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#aa4477' } }).png().toBuffer();
  const request = (files, headers = {}) => {
    const fd = new FormData(); fd.set('nombre_producto', 'Prueba'); fd.set('producto_id', '42');
    for (const file of files) fd.append('files', file);
    return new Request('http://localhost/api/upload', { method: 'POST', headers: { Authorization: 'Bearer test-token', ...headers }, body: fd });
  };
  const image = () => new File([bytes], 'foto.png', { type: 'image/png' });
  try {
    await t.test('publica límites reales solo al admin y respeta el tamaño individual configurado', async () => {
      const load = harness({ ...baseEnv, IMAGE_UPLOAD_MAX_FILE_MB: '1', IMAGE_UPLOAD_MAX_ORIGINAL_MB: '80' }, state());
      const route = load('app/api/upload/route.ts');
      assert.equal((await route.GET(new Request('http://localhost/api/upload'))).status, 401);
      const limitsResponse = await route.GET(new Request('http://localhost/api/upload', { headers: { Authorization: 'Bearer test-token' } }));
      assert.equal(limitsResponse.status, 200);
      assert.equal(limitsResponse.headers.get('Cache-Control'), 'no-store');
      const { limits } = await limitsResponse.json();
      assert.equal(limits.fileBytes, 1024 * 1024);
      assert.equal(limits.originalBytes, 80 * 1024 * 1024);
      const res = await route.POST(request([new File([Buffer.alloc(2 * 1024 * 1024)], 'grande.png', { type: 'image/png' })]));
      assert.equal(res.status, 400);
      assert.match((await res.json()).errors[0].message, /grande.png.*2.00 MB.*1 MB/);
    });
    await t.test('rechaza exceso de archivos, archivo de más de 5 MB y contenido falso', async () => {
      const load = harness({ ...baseEnv }, state());
      const route = load('app/api/upload/route.ts');
      assert.equal((await route.POST(request(Array.from({ length: 9 }, image)))).status, 413);
      const oversized = new File([Buffer.alloc(5 * 1024 * 1024 + 1)], 'grande.png', { type: 'image/png' });
      assert.equal((await route.POST(request([oversized]))).status, 400);
      for (const content of ['console.log("not an image")', '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>']) {
        assert.equal((await route.POST(request([new File([content], 'foto.png', { type: 'image/png' })]))).status, 400);
      }
    });
    await t.test('corta el stream real aunque Content-Length falte o mienta', async () => {
      const security = harness({ ...baseEnv }, state())('app/lib/product-image-security.ts');
      for (const length of [undefined, '1']) {
        let canceled = false;
        const chunks = [new Uint8Array(10), new Uint8Array(10)];
        const stream = new ReadableStream({
          pull(controller) { controller.enqueue(chunks.shift() || new Uint8Array(10)); },
          cancel() { canceled = true; },
        });
        const req = new Request('http://localhost', { method: 'POST', body: stream, duplex: 'half', headers: length ? { 'Content-Length': length } : {} });
        await assert.rejects(security.limitedImageBody(req, 16), (error) => error.status === 413);
        assert(canceled);
      }
      await assert.rejects(security.limitedImageBody(new Request('http://localhost', { method: 'POST', body: 'a', headers: { 'Content-Length': '999' } }), 16), (error) => error.status === 413);
    });
    await t.test('rechaza cuerpos multipart grandes, JSON inválido y listas de limpieza excesivas', async () => {
      const load = harness({ ...baseEnv, IMAGE_UPLOAD_MAX_MB: '1' }, state());
      const upload = load('app/api/upload/route.ts');
      assert.equal((await upload.POST(request([new File([Buffer.alloc(1024 * 1024)], 'foto.png', { type: 'image/png' })]))).status, 413);
      const rename = load('app/api/upload-rename/route.ts');
      const invalid = new Request('http://localhost', { method: 'POST', headers: { Authorization: 'Bearer test-token' }, body: '{' });
      assert.equal((await rename.POST(invalid)).status, 400);
      const cleanup = load('app/api/upload-cleanup/route.ts');
      assert.equal((await cleanup.POST(jsonRequest('api/upload-cleanup', { producto_id: 42, imagenes_anteriores: Array.from({ length: 257 }, () => ({})) }))).status, 413);
    });
    await t.test('limita frecuencia por usuario y devuelve Retry-After', async () => {
      const load = harness({ ...baseEnv, IMAGE_API_REQUESTS_PER_MINUTE: '1' }, state());
      const rename = load('app/api/upload-rename/route.ts');
      assert.equal((await rename.POST(jsonRequest('api/upload-rename', { producto_id: 42 }))).status, 200);
      const rejected = await rename.POST(jsonRequest('api/upload-rename', { producto_id: 42 }));
      assert.equal(rejected.status, 429);
      assert(Number(rejected.headers.get('Retry-After')) > 0);
      const security = load('app/lib/product-image-security.ts');
      assert.doesNotThrow(() => security.limitImageRequests('other-user'));
    });
    await t.test('el límite de subidas y el cupo de concurrencia no se eluden cambiando de producto', async () => {
      const load = harness({ ...baseEnv, IMAGE_UPLOADS_PER_MINUTE: '1' }, state());
      const security = load('app/lib/product-image-security.ts');
      security.limitImageRequests('admin', true);
      const res = await load('app/api/upload/route.ts').POST(request([image()]));
      assert.equal(res.status, 429);
      const release = security.acquireImageUpload();
      assert.throws(() => security.acquireImageUpload(), (error) => error.status === 429);
      release();
      security.acquireImageUpload()();
    });
    await t.test('rechaza demasiados píxeles en metadata y al convertir', async () => {
      const load = harness({ ...baseEnv, IMAGE_UPLOAD_MAX_MEGAPIXELS: '1' }, state());
      const large = await sharp({ create: { width: 1200, height: 1200, channels: 3, background: '#445577' } }).png().toBuffer();
      assert.equal((await load('app/api/upload/route.ts').POST(request([new File([large], 'grande.png', { type: 'image/png' })]))).status, 400);
      await assert.rejects(load('app/lib/product-image-sharp.ts').generarThumbYDetailWebp(large), /pixel limit/i);
    });
    await t.test('si el disco se llena durante un lote, revierte solo los archivos de ese lote', async () => {
      const dir = path.join(root, 'productos', '42');
      await fsp.mkdir(dir, { recursive: true });
      await fsp.writeFile(path.join(dir, 'existente.webp'), bytes);
      let checks = 0;
      const load = harness({ ...baseEnv }, { ...state(), diskFreeBytes: () => ++checks < 3 ? 1024 * 1024 * 1024 : 0 });
      const res = await load('app/api/upload/route.ts').POST(request([image(), image()]));
      assert.equal(res.status, 507);
      assert.deepEqual(await fsp.readdir(dir), ['existente.webp']);
      assert.deepEqual(await fsp.readFile(path.join(dir, 'existente.webp')), bytes);
    });
    await t.test('reserva espacio libre y cuenta archivos huérfanos para la cuota global y por producto', async () => {
      const lowDisk = harness({ ...baseEnv }, { ...state(), diskFreeBytes: 0 });
      assert.equal((await lowDisk('app/api/upload/route.ts').POST(request([image()]))).status, 507);
      const legacyDir = path.join(root, 'productos', 'nombre-anterior-42');
      await fsp.mkdir(legacyDir, { recursive: true });
      const orphan = path.join(legacyDir, 'huerfano.webp');
      await fsp.writeFile(orphan, Buffer.alloc(1024 * 1024 + 1));
      for (const extra of [{ IMAGE_PRODUCT_MAX_MB: '1' }, { IMAGE_STORAGE_MAX_MB: '1' }]) {
        const load = harness({ ...baseEnv, ...extra }, state());
        const res = await load('app/api/upload/route.ts').POST(request([image()]));
        assert.equal(res.status, 507);
        assert.equal((await fsp.stat(orphan)).size, 1024 * 1024 + 1);
      }
    });
  } finally {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert(path.basename(root).startsWith('soft-product-security-'));
    await fsp.rm(root, { recursive: true, force: true });
  }
});
