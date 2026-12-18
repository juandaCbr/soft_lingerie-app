// L2. Comprobar el proxy y la pausa con Smart Checkout ficticio, sin credenciales reales.
// SC1. Probar el plazo del piloto y el bloqueo de visitantes sin llamadas externas.
// SC1. Probar la pausa con sesiones y credenciales ficticias. Sin tráfico a Supabase ni a DaviPay.
// Fase 14.8. Simular configuración local de pagos y verificar el proxy sin tráfico externo.
/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function harness(options = {}) {
  const state = { row: { mantenimiento: false, actualizado_en: '2026-12-15T12:00:00Z' }, reads: 0, writes: 0, authReads: 0,
    auth: { ok: true }, user: null, admin: false, ...options };
  const cache = new Map();
  const env = { NEXT_PUBLIC_SUPABASE_URL: 'https://db.example', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'public', SUPABASE_SERVICE_ROLE_KEY: 'private', NEXT_PUBLIC_SITE_URL: 'https://tienda.example' };
  Object.assign(env,{PAYMENT_PROVIDER:'davipay-smart', DAVIPAY_PAYMENT_MODE:'test',
    DAVIPAY_CUSTOMER_ID:'123', DAVIPAY_P_KEY:'demo', DAVIPAY_PRIVATE_KEY:'demo',
    DAVIPAY_PUBLIC_KEY:'demo', CHECKOUT_SESSION_SECRET:'a'.repeat(32)},options.env);
  const db = { from(table) {
    let update;
    const query = new Proxy({}, { get(_, method) {
      if (method === 'then') return resolve => {
        state.reads++;
        if (update && !state.dbError && state.row) { state.writes++; state.row = update; }
        resolve({ data: table === 'perfiles' ? { es_admin: state.admin } : state.row, error: state.dbError || null });
      };
      return (...args) => { if (method === 'update') update = args[0]; return query; };
    } });
    return query;
  } };
  const cookies = () => {
    const entries = new Map();
    return { getAll: () => [...entries].map(([name, value]) => ({ name, value })), set(name, value) {
      if (typeof name === 'object') entries.set(name.name, name.value); else entries.set(name, value);
    } };
  };
  const nextResponse = (status = 200, location) => {
    const response = new Response(null, { status, headers: location ? { Location: String(location) } : undefined });
    response.cookies = cookies(); return response;
  };
  function load(relative) {
    const file = path.resolve(__dirname, '..', relative);
    if (cache.has(file)) return cache.get(file);
    const mod = { exports: {} }; cache.set(file, mod.exports);
    const req = id => {
      if (id === 'server-only') return {};
      if (id === '@supabase/supabase-js') return { createClient: () => db };
      if (id === '@supabase/ssr') return { createServerClient: (_url, _key, options) => ({ ...db, auth: { getUser: async () => {
        state.authReads++;
        if (state.refresh) options.cookies.setAll([{ name: 'sb-test-auth-token', value: 'refreshed', options: {} }]);
        return { data: { user: state.user } };
      } } }) };
      if (id === '@/app/lib/admin-auth') return { assertAdminSession: async () => state.auth, getServiceClient: () => db };
      if (id === 'next/server') return { NextResponse: {
        json: (body, init) => Response.json(body, init), next: () => nextResponse(), redirect: (url, status = 307) => nextResponse(status, url),
      } };
      if (id.startsWith('@/')) return load(id.slice(2) + '.ts');
      if (id.startsWith('.')) return load(path.relative(path.resolve(__dirname, '..'), path.resolve(path.dirname(file), id + '.ts')));
      return require(id);
    };
    const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
    vm.runInThisContext('(function(require,module,exports,process){' + source + '\n})', { filename: file })(req, mod, mod.exports, { env });
    return mod.exports;
  }
  return { state, load };
}
const request = (body, origin = 'https://tienda.example') => new Request('https://tienda.example/api/admin/maintenance', {
  method: 'PATCH', headers: { 'Content-Type': 'application/json', origin }, body: JSON.stringify(body),
});
function pageRequest(pathname, session = false) {
  const nextUrl = new URL('https://tienda.example' + pathname);
  nextUrl.clone = () => new URL(nextUrl);
  return { nextUrl, url: nextUrl.href, headers: new Headers(), cookies: { getAll: () => session ? [{ name: 'sb-project-auth-token', value: 'session' }] : [], set() {} } };
}

test('SC1 exigir admin y configuración de prueba o autorización real temporal durante la pausa', async () => {
  const live={NODE_ENV:'production',NEXT_PUBLIC_SITE_URL:'https://soft-lingerie.com',
    DAVIPAY_QUEUE_ENABLED:'true',DAVIPAY_PAYMENT_MODE:'live',DAVIPAY_PILOT_UNTIL:String(Date.now()+60000)};
  const env = { NODE_ENV:'production', PAYMENT_PROVIDER:'davipay-smart', DAVIPAY_ADMIN_PREVIEW:'true',
    DAVIPAY_PAYMENT_MODE:'test', DAVIPAY_CUSTOMER_ID:'123', DAVIPAY_P_KEY:'demo',
    DAVIPAY_PRIVATE_KEY:'demo', DAVIPAY_PUBLIC_KEY:'demo', CHECKOUT_SESSION_SECRET:'a'.repeat(32) };
  for (const [admin, override, allowed] of [
    [true, {}, true], [false, {}, false], [null, {}, false],
    [true, { DAVIPAY_ADMIN_PREVIEW:undefined }, false],
    [true, { DAVIPAY_PAYMENT_MODE:'live' }, false],
    [true, live, true], [false,live,false], [null,live,false],
    [true, {...live,DAVIPAY_PILOT_UNTIL:'1'}, false],
    [true, {...live,DAVIPAY_QUEUE_ENABLED:'false'}, false],
    [true, { DAVIPAY_PRIVATE_KEY:'' }, false],
    [true, { PAYMENT_PROVIDER:'blocked' }, false],
  ]) {
    const h = harness({ row:{mantenimiento:true}, env:{...env,...override},
      user:admin === null ? null : { id:'demo' }, admin, refresh:true,
      auth:admin ? {ok:true} : {ok:false,status:admin === null ? 401 : 403} });
    const {proxy} = h.load('proxy.ts');
    const {GET} = h.load('app/api/site-status/route.ts');
    const {maintenancePurchaseGuard} = h.load('app/lib/maintenance.ts');
    for (const page of ['/', '/productos','/carrito','/checkout','/gracias']) {
      const response = await proxy(pageRequest(page, admin !== null));
      assert.equal(response.status, allowed ? 200 : 307);
      assert.equal(response.headers.get('cache-control'),'private, no-store');
      if (allowed) assert.equal(response.cookies.getAll()[0].value,'refreshed');
    }
    assert.equal((await (await GET()).json()).enabled,!allowed);
    assert.equal((await maintenancePurchaseGuard())?.status,allowed ? undefined : 503);
    if (allowed) {
      // La revocación rige incluso si otro visitante acaba de consultar el monitor.
      h.state.admin = false;
      h.state.auth = {ok:false,status:403};
      assert.equal((await proxy(pageRequest('/checkout',true))).status,307);
      assert.equal((await (await GET()).json()).enabled,true);
      assert.equal((await maintenancePurchaseGuard()).status,503);
    }
  }
});

test('sin migración, la tienda conserva su funcionamiento normal', async () => {
  for (const opts of [{ row: null }, { row: null, dbError: { code: '42P01' } }, { row: null, dbError: { code: 'PGRST205' } }]) {
    const h = harness(opts);
    const state = await h.load('app/lib/maintenance.ts').getMaintenanceState(true);
    assert.equal(state.enabled, false); assert.equal(state.configured, false);
    assert.equal(await h.load('app/lib/maintenance.ts').maintenancePurchaseGuard(), null);
  }
});
test('un error de configuración bloquea nuevos cobros sin fingir que la tienda está abierta', async () => {
  const h = harness({ dbError: { code: 'XX000' } });
  assert.equal((await h.load('app/lib/maintenance.ts').maintenancePurchaseGuard()).status, 503);
});
test('el control de compras lee fresco aunque navegación tenga caché de tienda abierta', async () => {
  const h = harness(); const mod = h.load('app/lib/maintenance.ts');
  await mod.getMaintenanceState();
  h.state.row = { mantenimiento: true };
  const response = await mod.maintenancePurchaseGuard();
  assert.equal(response.status, 503); assert.equal((await response.json()).redirect, '/mantenimiento');
});
test('activar y desactivar persiste el estado y limpia la caché', async () => {
  const h = harness(); const { PATCH } = h.load('app/api/admin/maintenance/route.ts');
  await h.load('app/lib/maintenance.ts').getMaintenanceState();
  for (const enabled of [true, false]) {
    const response = await PATCH(request({ enabled }));
    assert.equal(response.status, 200); assert.equal((await response.json()).enabled, enabled);
    assert.equal((await h.load('app/lib/maintenance.ts').getMaintenanceState()).enabled, enabled);
  }
  assert.equal(h.state.writes, 2);
});
test('el API admin requiere sesión y perfil de administrador para leer y modificar', async () => {
  for (const status of [401, 403]) {
    const h = harness({ auth: { ok: false, status } }); const route = h.load('app/api/admin/maintenance/route.ts');
    assert.equal((await route.GET()).status, status);
    assert.equal((await route.PATCH(request({ enabled: true }))).status, status);
    assert.equal(h.state.writes, 0);
  }
});
test('el API rechaza orígenes externos y estados inválidos', async () => {
  const h = harness(); const { PATCH } = h.load('app/api/admin/maintenance/route.ts');
  assert.equal((await PATCH(request({ enabled: true }, 'https://other.example'))).status, 403);
  for (const body of [null, {}, { enabled: 'true' }, { enabled: 1 }]) assert.equal((await PATCH(request(body))).status, 400);
  assert.equal(h.state.writes, 0);
});
test('el API no anuncia éxito si la base de datos no guardó el cambio', async () => {
  const h = harness({ dbError: { code: '42P01' }, row: null });
  assert.equal((await h.load('app/api/admin/maintenance/route.ts').PATCH(request({ enabled: true }))).status, 503);
  assert.equal(h.state.writes, 0);
});
test('el estado público no expone datos de configuración privados', async () => {
  const h = harness({ row: { mantenimiento: true, actualizado_en: 'date', secret: 'hidden' } });
  const response = await h.load('app/api/site-status/route.ts').GET();
  assert.deepEqual(await response.json(), { enabled: true, configured: true });
  assert.equal(response.headers.get('cache-control'), 'no-store');
});
const publicPages = ['/', '/productos', '/productos/123?color=2', '/carrito', '/checkout', '/tallas', '/tallas/M/pdf',
  '/registro', '/contacto', '/rastreo?ref=pedido', '/verificar', '/gracias?id=tx-1', '/pagina-futura',
  '/politicas/privacidad', '/productos/oferta.html', '/api-publica', '/administrator', '/images-ofertas'];

test('el matcher real de Next ejecuta el proxy para todas las páginas, incluidas rutas futuras', () => {
  const { unstable_doesMiddlewareMatch } = require('next/experimental/testing/server');
  const { config } = harness().load('proxy.ts');
  for (const route of [...publicPages, '/admin', '/admin/pedidos', '/login', '/mantenimiento']) {
    assert.equal(unstable_doesMiddlewareMatch({ config, url: 'https://tienda.example' + route }), true, route);
  }
});

test('todas las páginas públicas y las rutas futuras redirigen a mantenimiento', async () => {
  const h = harness({ row: { mantenimiento: true } }); const { proxy } = h.load('proxy.ts');
  for (const route of publicPages) {
    const response = await proxy(pageRequest(route));
    assert.equal(response.status, 307); assert.equal(response.headers.get('location'), 'https://tienda.example/mantenimiento');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
  assert.equal(h.state.authReads, 0);
});
test('mantenimiento, login administrativo, assets y APIs siguen disponibles sin bucles', async () => {
  const h = harness({ row: { mantenimiento: true } }); const { proxy } = h.load('proxy.ts');
  for (const route of ['/mantenimiento', '/mantenimiento/', '/mantenimiento?vista=previa', '/login', '/login/',
    '/api/davipay/confirmation', '/api/davipay/status', '/api/site-status', '/api/admin/maintenance', '/uploads/productos/a.webp',
    '/_next/image', '/_next/static/main.js', '/images/maintenance/bloom.webp', '/logo.jpg', '/icon.png', '/favicon.ico',
    '/.well-known/acme-challenge/token', '/robots.txt', '/sitemap.xml', '/google63e057e8b4079ab1.html']) {
    assert.equal((await proxy(pageRequest(route))).status, 200);
  }
  assert.equal(h.state.reads, 0);
});

test('sin mantenimiento todas las páginas públicas conservan su respuesta normal', async () => {
  const h = harness();
  for (const route of publicPages) assert.equal((await h.load('proxy.ts').proxy(pageRequest(route))).status, 200);
});
test('mantenimiento bloquea inicio y catálogo incluso con sesión de administrador', async () => {
  for (const admin of [false, true]) {
    const h = harness({ row: { mantenimiento: true }, user: { id: 'user' }, admin });
    for (const route of [...publicPages, '/?vista=previa']) {
      const response = await h.load('proxy.ts').proxy(pageRequest(route, true));
      assert.equal(response.status, 307);
      assert.equal(response.headers.get('location'), 'https://tienda.example/mantenimiento');
    }
    assert.equal(h.state.authReads, 0);
  }
});

test('activar mantenimiento bloquea la siguiente navegación aunque hubiera caché de tienda abierta', async () => {
  const h = harness();
  await h.load('app/lib/maintenance.ts').getMaintenanceState();
  h.state.row = { mantenimiento: true };
  assert.equal((await h.load('proxy.ts').proxy(pageRequest('/'))).status, 307);
  h.state.row = { mantenimiento: false };
  assert.equal((await h.load('proxy.ts').proxy(pageRequest('/'))).status, 200);
});
test('la protección del panel admin se conserva con mantenimiento activado o desactivado', async () => {
  for (const mantenimiento of [false, true]) {
    const h = harness({ row: { mantenimiento } }); const response = await h.load('proxy.ts').proxy(pageRequest('/admin'));
    assert.equal(response.headers.get('location'), 'https://tienda.example/login');
    h.state.user = { id: 'user' }; h.state.admin = false;
    assert.equal((await h.load('proxy.ts').proxy(pageRequest('/admin', true))).headers.get('location'), 'https://tienda.example/');
    h.state.admin = true;
    assert.equal((await h.load('proxy.ts').proxy(pageRequest('/admin', true))).status, 200);
  }
});
test('las cookies renovadas se conservan al redirigir al login durante mantenimiento', async () => {
  const h = harness({ row: { mantenimiento: true }, refresh: true });
  const response = await h.load('proxy.ts').proxy(pageRequest('/admin', true));
  assert.equal(response.headers.get('location'), 'https://tienda.example/login');
  assert.equal(response.cookies.getAll()[0].value, 'refreshed');
});

test('14.8 el proxy aísla el checkout simulado antes de cualquier lectura de Supabase', async () => {
  const h = harness({env:{ NODE_ENV:'development', PAYMENT_PROVIDER:'davipay',
    DAVIPAY_PAYMENT_MODE:'simulation', NEXT_PUBLIC_SITE_URL:'http://localhost:3000' }});
  const {proxy} = h.load('proxy.ts');
  const run = pathname => {
    const req = new Request('http://localhost:3000'+pathname);
    req.nextUrl = new URL(req.url);
    return proxy(req);
  };
  const checkout = await run('/checkout?provider=wompi');
  assert.equal(checkout.status,307);
  assert.equal(checkout.headers.get('location'),'http://localhost:3000/api/checkout/provider');
  assert.equal((await run('/api/checkout/provider')).status,200);
  for (const path of ['/api/pagos','/api/checkout/order','/api/wompi/status','/api/wompi/confirm',
    '/api/wompi/acceptance','/api/wompi/webhook']) assert.equal((await run(path)).status,403);
  assert.equal(h.state.reads,0);
  assert.equal(h.state.authReads,0);
});
