// SC1. Comprobar los canales de aviso con respuestas simuladas sin enviar mensajes.
// SC1. Validar ventas públicas, avisos tardíos y texto histórico sin tráfico externo.
// SC1. Simular el ambiente numerico de Apify y el envio sin cobros.
// SC1. Simular el único intento real con datos ficticios y sin tráfico hacia la pasarela.
// SC1. Verificar recepción y procesamiento diferido con dobles de Supabase, Apify y notificaciones.
// SC1. Aislar el transporte HTTPS de detalle de Apify para que el arnés nunca contacte al proveedor.
// SC1. Reproducir respuestas de prueba de DaviPay con datos sintéticos. Nunca emitir pagos reales.
// SC1. Verificar que producción tampoco admita una selección explícita de la pasarela retirada.
// SC1. Aislar Smart Checkout con dobles HTTP y Supabase. Sin sesiones ni cobros externos.
// Fase 14.8. Probar el selector privado con el arnés local y sin servicios externos.
// Fase 14.5. Prueba tarjeta con sesión real del servidor y adaptador local del arnés. Sin red ni credenciales reales.
// Fase 14. Simula la eliminación administrativa concurrente con dobles de sesión y Supabase sin red.
// Fase 3. Pruebas aisladas de sesión, inventario y rutas de pago con Supabase y proveedor simulados.
/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');

function harness(options = {}) {
  const state = { calls: [], writes: [], rpcs: [], filters: [], logs: [], ...options };
  const env = { NEXT_PUBLIC_SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'private-test', NEXT_PUBLIC_SITE_URL: 'https://tienda.example', WOMPI_INTEGRITY_SECRET: 'prod_integrity_secret',
    CHECKOUT_SESSION_SECRET: 'a'.repeat(64),
    WOMPI_PRIVATE_KEY: 'prv_prod_test', NEXT_PUBLIC_WOMPI_PUBLIC_KEY: 'pub_prod_test',
    NEXT_PUBLIC_WOMPI_API_URL: 'https://production.wompi.co/v1', WOMPI_EVENTS_SECRET: 'event_secret', ...options.env };
  const cache = new Map();
  const db = { rpc: async (name, args) => { state.rpcs.push({ name, args }); if (state.smartRpc) return state.smartRpc(name,args); return { data: {}, error: state.rpcError || null }; }, from(table) {
    if (state.adminDelete && table === 'ventas_realizadas') return state.adminDelete();
    let write;
    let single = false;
    const query = new Proxy({}, { get(_, method) {
      // LEGACY-WOMPI | FASE 03 | INICIO · Simular el retorno completo para firmar la sesión.
      // if (method === 'then') return (resolve) => resolve({ data: write ? single ? { id: 'order-id' } : [{ id: 'order-id' }] : state[table] ?? null, error: null });
      // LEGACY-WOMPI | FASE 03 | FIN
      if (method === 'then') return (resolve) => resolve({ data: write ? single ? { id: 'order-id', ...write } : [{ id: 'order-id' }] : state[table] ?? null, error: null });
      return (...args) => {
        if (method === 'single') single = true;
        if (method === 'eq') state.filters.push(args);
        if (['insert', 'update'].includes(method)) { write = args[0]; state.writes.push({ table, value: write }); }
        return query;
      };
    } });
    return query;
  } };
  const fetch = async (url, opts = {}) => {
    state.calls.push({ url, opts });
    if (state.smartFetch) return state.smartFetch(url,opts);
    if (String(url).endsWith('/merchants/info')) return Response.json({ data: state.merchant || {
      name: 'Comercio', email: 'private@example.test',
      presigned_acceptance: { acceptance_token: 'terms-token', permalink: 'https://wompi.co/terms.pdf' },
      presigned_personal_data_auth: { acceptance_token: 'data-token', permalink: 'https://wompi.com/data.pdf' },
    } });
    if (String(url).includes('/merchants/')) throw new Error('Endpoint de comercio obsoleto');
    return Response.json(state.wompi || { data: { id: 'tx-1', status: 'PENDING', reference: ref } });
  };
  function load(relative) {
    const filename = path.resolve(__dirname, '..', relative);
    if (cache.has(filename)) return cache.get(filename);
    const mod = { exports: {} };
    cache.set(filename, mod.exports);
    const requireModule = id => {
      if (id === 'next/headers') return { cookies: async () => ({ getAll: () => [] }) };
      if (id === '@supabase/ssr') return { createServerClient: () => ({
        ...db, auth: { getUser: async () => ({ data: { user: { id: 'admin-demo' } } }) },
      }) };
      if (id === 'server-only') return {};
      if (id === './detail-transport') return { requestDetail: (token,reference) => {
        assert.equal(token,'token-test');
        assert.equal(reference,12345);
        return state.detail;
      } };
      if (id === '@supabase/supabase-js') return { createClient: () => db };
      if (id === 'next/server') return { NextResponse: { json(data, init) {
        const res = Response.json(data, init);
        res.cookies = { set(name, value) { res.headers.append('set-cookie', `${name}=${value}; HttpOnly`); } };
        return res;
      } } };
      if (id.startsWith('@/')) return load(`${id.slice(2)}.ts`);
      if (id.startsWith('.')) return load(path.relative(path.resolve(__dirname, '..'), path.resolve(path.dirname(filename), id + '.ts')));
      return require(id);
    };
    const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
    const logger = Object.fromEntries(['info', 'warn', 'error', 'log'].map(method => [method, (...args) => state.logs.push(args)]));
    vm.runInThisContext('(function(require,module,exports,process,fetch,console){' + source + '\n})', { filename })(requireModule, mod, mod.exports, { env }, fetch, logger);
    return mod.exports;
  }
  return { load, state };
}

for (const status of ['PENDIENTE', 'APROBADO', null]) {
  test('eliminar pendiente respeta el estado al borrar: ' + (status ?? 'ya eliminado'), async () => {
    let deleted = false;
    const { load, state } = harness({ perfiles: { es_admin: true }, adminDelete() {
      const filters = {};
      let deleting = false;
      return {
        select() { return this; },
        eq(key, value) { filters[key] = value; return this; },
        delete() { deleting = true; return this; },
        async maybeSingle() {
          if (!deleting) return { data: { id: '123', estado_pago: 'PENDIENTE' } };
          assert.deepEqual(filters, { id: '123', estado_pago: 'PENDIENTE' });
          deleted = status === filters.estado_pago;
          return { data: deleted ? { id: '123' } : null };
        },
      };
    } });
    const { POST } = load('app/api/admin/venta-eliminar-pendiente/route.ts');
    const response = await POST(new Request('https://tienda.example/api/admin/venta-eliminar-pendiente', { method: 'POST', body: JSON.stringify({ ventaId: '123' }) }));
    assert.equal(response.status, status === 'PENDIENTE' ? 200 : 409);
    assert.equal(deleted, status === 'PENDIENTE');
    assert.deepEqual(state.rpcs, []);
  });
}
const ref = 'SOFT-1796396400000-abc';
const form = { nombre: 'MARIA PEREZ', email: 'maria@example.test', telefono: '3001234567', documento_cliente: '12345678', ciudad: 'Valledupar', departamento: 'Cesar', direccion: 'Calle 1', barrio: 'Centro', apartamento: '' };
const product = { id: 1, nombre: 'Producto', precio: 35000, activo: true, producto_tallas: [{ talla_id: 2, stock_talla: 3, tallas: { id: 2, nombre: 'M' } }] };
const line = { id: 1, quantity: 1, talla_id: 2, precio: 35000 };
const order = { estado_pago: 'PENDIENTE', monto_total: 41000, email_cliente: form.email, nombre_cliente: form.nombre, telefono_cliente: form.telefono, ciudad: form.ciudad, detalle_compra: [line] };
function request(body, { origin = 'https://tienda.example', cookie = '' } = {}) {
  return new Request('https://tienda.example/api/pagos', { method: 'POST', headers: { 'content-type': 'application/json', origin, cookie, 'x-real-ip': '203.0.113.8' }, body: JSON.stringify(body) });
}
// LEGACY-WOMPI | FASE 03 | INICIO · La sesión se prueba ahora con su emisor independiente.
// const proof = () => `soft_checkout_${ref}=` + crypto.createHmac('sha256', 'prod_integrity_secret').update(`checkout:${ref}`).digest('hex');
// LEGACY-WOMPI | FASE 03 | FIN
const sessions = harness().load('modules/checkout/server/session.ts');
test('el nuevo motor recupera inventario tras una caída sin iniciar pagos ni repetir una aprobación', async () => {
  const { approveOrder } = harness().load('modules/checkout/server/approval.ts');
  let approvals = 0;
  let discounts = 0;
  const db = { async rpc(name, args) {
    if (name === 'aprobar_venta_pago') {
      assert.equal(args.p_intento,'intento');
      return { data: { ventaId:'v', primera: ++approvals === 1, descontado: discounts === 2 } };
    }
    assert.equal(name,'descontar_stock_venta');
    assert.equal(args.p_venta_id,'v');
    return { error: ++discounts === 1 ? { message:'sin stock' } : null };
  } };
  assert.deepEqual(await approveOrder(db,'intento'), { primera:true, stockPendiente:true });
  assert.deepEqual(await approveOrder(db,'intento'), { primera:false, stockPendiente:false });
  assert.deepEqual(await approveOrder(db,'intento'), { primera:false, stockPendiente:false });
  assert.equal(discounts,2);
});
const proof = () => `soft_checkout_${ref}=` + sessions.issueSession(ref, order);
test('firma independiente de Wompi, vencimiento en servidor y cambio de pedido', t => {
  const session = harness({ env: { WOMPI_INTEGRITY_SECRET: undefined } }).load('modules/checkout/server/session.ts');
  t.mock.timers.enable({ apis: ['Date'], now: 1796396400000 });
  const req = request({}, { cookie: proof() });
  assert.equal(session.readSession(req, ref)(order), true);
  assert.equal(session.readSession(req, ref)({ ...order, ciudad: 'Otra' }), false);
  assert.equal(session.readSession(req, ref + '2'), null);
  t.mock.timers.tick(3600000);
  assert.equal(session.readSession(req, ref), null);
});
test('sin clave propia no se escribe el pedido ni se usa la clave del proveedor', async () => {
  const h = harness({ env: { CHECKOUT_SESSION_SECRET: undefined }, productos: [product] });
  const res = await h.load('app/api/checkout/order/route.ts').POST(request({ formData: form, lines: [line] }));
  assert.equal(res.status, 500);
  assert.equal(h.state.writes.length, 0);
});
test('bloquea talla agotada o eliminada y cambios del mismo valor antes de cobrar', async () => {
  for (const [venta, item] of [
    [order, { ...product, producto_tallas: [{ talla_id: 2, stock_talla: 0 }] }],
    [order, { ...product, producto_tallas: [], stock: 5 }],
    [{ ...order, detalle_compra: [{ ...line, talla_id: 3 }] }, { ...product, producto_tallas: [{ talla_id: 3, stock_talla: 1 }] }],
  ]) {
    const h = harness({ ventas_realizadas: venta, productos: [item] });
    const res = await h.load('app/api/pagos/route.ts').POST(request(payment, { cookie: proof() }));
    assert.equal(res.status,409);
    assert.equal(h.state.calls.length,0);
  }
});
const payment = { metodo: 'NEQUI', paymentData: { phoneNequi: '3001234567' }, referencia: ref, sessionId: 'session-1', monto: 1, email: 'attacker@example.test',
  acceptance: { acceptance_token: 'accepted-terms-token', accept_personal_auth: 'accepted-data-token' } };

test('la cookie emitida pasa al segundo paso y deja de servir al editar la dirección', async () => {
  const h = harness({ productos: [product] });
  const save = h.load('app/api/checkout/order/route.ts').POST;
  const pay = h.load('app/api/pagos/route.ts').POST;
  const original = await save(request({ formData: form, lines: [line] }));
  const { reference } = await original.json();
  const cookie = original.headers.get('set-cookie').split(';')[0];
  h.state.ventas_realizadas = { id:'order-id', ...h.state.writes[0].value };
  const edited = await save(request({ formData: { ...form, direccion:'Calle 2' }, lines:[line], reference }, { cookie }));
  assert.equal(edited.status,200);
  h.state.ventas_realizadas = { id:'order-id', ...h.state.writes[1].value };
  const body = { ...payment, referencia:reference };
  assert.equal((await pay(request(body,{ cookie }))).status,409);
  assert.equal(h.state.calls.length,0);
  const fresh = edited.headers.get('set-cookie').split(';')[0];
  assert.equal((await pay(request(body,{ cookie:fresh }))).status,200);
  assert.equal(h.state.calls.length,1);
});

test('checkout calcula precios y envío desde el servidor y crea cookie HttpOnly', async () => {
  const h = harness({ productos: [product] });
  const res = await h.load('app/api/checkout/order/route.ts').POST(request({ formData: form, lines: [line] }));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).total, 41000);
  assert.match(res.headers.get('set-cookie'), /HttpOnly/);
  assert.equal(h.state.writes[0].value.estado_pago, 'PENDIENTE');
  assert.equal(h.state.calls.length, 0);
});
test('checkout rechaza cantidad negativa, precio manipulado, stock insuficiente y carrito vacío', async () => {
  for (const lines of [[{ ...line, quantity: -1 }], [{ ...line, precio: 1 }], [{ ...line, quantity: 4 }], [], [line, line]]) {
    const h = harness({ productos: [product] });
    const res = await h.load('app/api/checkout/order/route.ts').POST(request({ formData: form, lines }));
    assert.ok([400, 409].includes(res.status));
    assert.equal(h.state.writes.length, 0);
  }
});
test('checkout impide editar un pedido sin su cookie firmada', async () => {
  const h = harness();
  const res = await h.load('app/api/checkout/order/route.ts').POST(request({ formData: form, lines: [line], reference: ref }));
  assert.equal(res.status, 403);
  assert.equal(h.state.writes.length, 0);
});
test('checkout conserva soporte para productos históricos sin tallas', async () => {
  const h = harness({ productos: [{ ...product, producto_tallas: [], stock: 2 }] });
  const res = await h.load('app/api/checkout/order/route.ts').POST(request({ formData: form, lines: [{ ...line, talla_id: null }] }));
  assert.equal(res.status, 200);
});
test('checkout limita creaciones masivas', async () => {
  const h = harness({ productos: [product] });
  const { POST } = h.load('app/api/checkout/order/route.ts');
  for (let i = 0; i < 8; i++) assert.equal((await POST(request({ formData: form, lines: [line] }))).status, 200);
  assert.equal((await POST(request({ formData: form, lines: [line] }))).status, 429);
});
test('pago ignora monto/email del navegador y envía sesión antifraude', async () => {
  const h = harness({ ventas_realizadas: order, productos: [product] });
  const res = await h.load('app/api/pagos/route.ts').POST(request(payment, { cookie: proof() }));
  assert.equal(res.status, 200);
  const payload = JSON.parse(h.state.calls.find(c => c.opts.method === 'POST').opts.body);
  assert.equal(payload.amount_in_cents, 4100000);
  assert.equal(payload.customer_email, form.email);
  assert.equal(payload.session_id, 'session-1');
  assert.equal(payload.ip, '203.0.113.8');
  assert.equal(payload.acceptance_token, 'accepted-terms-token');
  assert.equal(payload.accept_personal_auth, 'accepted-data-token');
  assert.equal(payload.personal_data_auth_token, undefined);
  assert.equal(h.state.calls.length, 1); // No reemplazar los tokens que aceptó el cliente por otros.
  const logs = JSON.stringify(h.state.logs);
  for (const secret of ['session-1', 'accepted-terms-token', 'accepted-data-token', 'prv_prod_test', form.email, form.telefono]) {
    assert.ok(!logs.includes(secret), 'Los logs no deben contener secretos ni datos personales');
  }
});
test('pago rechaza pedidos inexistentes, pagados y totales adulterados antes de llamar Wompi', async () => {
  for (const venta of [null, { ...order, estado_pago: 'APROBADO' }, { ...order, monto_total: 1 }]) {
    const h = harness({ ventas_realizadas: venta, productos: [product] });
    const res = await h.load('app/api/pagos/route.ts').POST(request(payment, { cookie: proof() }));
    assert.equal(res.status, 409);
    assert.equal(h.state.calls.length, 0);
  }
});
test('pago exige cookie, origen válido y sesión Wompi para métodos nativos', async () => {
  for (const [body, opts] of [[payment, {}], [payment, { cookie: proof(), origin: 'https://evil.test' }], [{ ...payment, sessionId: undefined }, { cookie: proof() }]]) {
    const h = harness();
    const res = await h.load('app/api/pagos/route.ts').POST(request(body, opts));
    assert.ok([400, 403].includes(res.status));
    assert.equal(h.state.calls.length, 0);
  }
});
test('PSE conserva hosted y usa monto y redirect propios de la tienda', async () => {
  const h = harness({ ventas_realizadas: order, productos: [product] });
  const res = await h.load('app/api/pagos/route.ts').POST(request({ ...payment, metodo: 'PSE', sessionId: undefined, acceptance: undefined }, { cookie: proof() }));
  const url = new URL((await res.json()).url);
  assert.equal(url.host, 'checkout.wompi.co');
  assert.equal(url.searchParams.get('amount-in-cents'), '4100000');
  assert.match(url.searchParams.get('redirect-url'), /^https:\/\/tienda.example\/gracias/);
  assert.equal(h.state.calls.length, 0); // Hosted recoge su propia aceptación de contratos.
});

test('contratos usan merchants/info y la cabecera pública; no exponen datos del comercio', async () => {
  const h = harness();
  const res = await h.load('app/api/wompi/acceptance/route.ts').GET(request({}));
  assert.equal(res.status, 200);
  const result = await res.json();
  assert.equal(result.terms.acceptance_token, 'terms-token');
  assert.equal(result.personalData.acceptance_token, 'data-token');
  assert.equal(result.email, undefined);
  assert.equal(result.name, undefined);
  assert.equal(h.state.calls[0].url, 'https://production.wompi.co/v1/merchants/info');
  assert.equal(h.state.calls[0].opts.headers['x-merchant-public-key'], 'pub_prod_test');
  assert.equal(h.state.calls[0].opts.headers.Authorization, undefined);
});
test('contratos fallan si Wompi omite uno o devuelve un enlace inseguro', async () => {
  for (const merchant of [
    { presigned_acceptance: { acceptance_token: 'token', permalink: 'https://wompi.co/terms.pdf' } },
    { presigned_acceptance: { acceptance_token: 'token', permalink: 'javascript:alert(1)' },
      presigned_personal_data_auth: { acceptance_token: 'token', permalink: 'https://wompi.com/data.pdf' } },
  ]) {
    const h = harness({ merchant });
    assert.equal((await h.load('app/api/wompi/acceptance/route.ts').GET(request({}))).status, 502);
  }
});
test('pago nativo exige los dos tokens aceptados y no admite el nombre antiguo', async () => {
  for (const acceptance of [undefined, {}, { acceptance_token: 'token' },
    { acceptance_token: 'token', personal_data_auth_token: 'token' },
    { acceptance_token: 'token', accept_personal_auth: ' ' }]) {
    const h = harness({ ventas_realizadas: order, productos: [product] });
    const res = await h.load('app/api/pagos/route.ts').POST(request({ ...payment, acceptance }, { cookie: proof() }));
    assert.equal(res.status, 400);
    assert.equal(h.state.calls.length, 0);
  }
});
test('tarjeta envía solo token/cuotas y ambos contratos con los nombres documentados', async () => {
  const h = harness({ ventas_realizadas: order, productos: [product] });
  const res = await h.load('app/api/pagos/route.ts').POST(request({ ...payment, metodo: 'CARD',
    paymentData: { token: 'tok_prod_test', installments: 3 } }, { cookie: proof() }));
  assert.equal(res.status, 200);
  const payload = JSON.parse(h.state.calls[0].opts.body);
  assert.deepEqual(payload.payment_method, { type: 'CARD', installments: 3, token: 'tok_prod_test' });
  assert.equal(payload.accept_personal_auth, 'accepted-data-token');
});
test('status usa llave privada y devuelve solo estado de la referencia solicitada', async () => {
  const h = harness({ wompi: { data: { id: 'tx-1', reference: ref, status: 'APPROVED', customer_email: form.email } } });
  const res = await h.load('app/api/wompi/status/route.ts').POST(request({ transactionId: 'tx-1', reference: ref }));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).data.customer_email, undefined);
  assert.equal(h.state.calls[0].opts.headers.Authorization, 'Bearer prv_prod_test');
});
test('status no expone una transacción de otro pedido', async () => {
  const h = harness({ wompi: { data: { id: 'tx-1', reference: 'other', status: 'APPROVED' } } });
  assert.equal((await h.load('app/api/wompi/status/route.ts').POST(request({ transactionId: 'tx-1', reference: ref }))).status, 404);
});
test('confirm no aprueba una transacción pendiente ni una referencia distinta', async () => {
  for (const tx of [{ id: 'tx-1', reference: ref, status: 'PENDING' }, { id: 'tx-1', reference: 'other', status: 'APPROVED' }]) {
    const h = harness({ wompi: { data: tx } });
    const res = await h.load('app/api/wompi/confirm/route.ts').POST(request({ transactionId: 'tx-1', reference: ref }));
    assert.ok([202, 400].includes(res.status));
    assert.equal(h.state.writes.length, 0);
  }
});
test('confirm y webhook rechazan pago de monto/moneda incorrectos sin modificar pedido', async () => {
  for (const tx of [{ amount_in_cents: 1, currency: 'COP' }, { amount_in_cents: 4100000, currency: 'USD' }]) {
    const transaction = { id: 'tx-1', reference: ref, status: 'APPROVED', ...tx };
    const h = harness({ ventas_realizadas: order, wompi: { data: transaction } });
    const res = await h.load('app/api/wompi/confirm/route.ts').POST(request({ transactionId: 'tx-1', reference: ref }));
    assert.equal(res.status, 400);
    assert.equal(h.state.writes.length, 0);
  }
});
test('webhook falla cerrado si falta secreto o firma', async () => {
  for (const env of [{ WOMPI_EVENTS_SECRET: '' }, {}]) {
    const h = harness({ env });
    const res = await h.load('app/api/wompi/webhook/route.ts').POST(request({ event: 'transaction.updated', data: { transaction: { status: 'APPROVED' } } }));
    assert.ok([401, 503].includes(res.status));
    assert.equal(h.state.writes.length, 0);
  }
});
test('checksum Wompi detecta manipulación', () => {
  const h = harness();
  const { validarChecksumEventoWompi } = h.load('app/lib/procesar-pedido-wompi-aprobado.ts');
  const data = { transaction: { id: 'tx-1', status: 'APPROVED', amount_in_cents: 4100000 } };
  const properties = ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'];
  const signature = { properties, checksum: crypto.createHash('sha256').update('tx-1APPROVED41000001234secret').digest('hex') };
  assert.equal(validarChecksumEventoWompi(data, signature, 1234, 'secret'), true);
  data.transaction.amount_in_cents = 1;
  assert.equal(validarChecksumEventoWompi(data, signature, 1234, 'secret'), false);
});

test('stock se delega al RPC atómico por venta y no se marca la flag desde JavaScript', async () => {
  const h = harness({ ventas_realizadas: { ...order, id: 'order-id', estado_pago: 'APROBADO', stock_descontado: false } });
  const result = await h.load('app/lib/procesar-pedido-wompi-aprobado.ts').procesarPedidoWompiAprobado(ref, 'tx-1', { reference: ref, amount_in_cents: 4100000, currency: 'COP' });
  assert.equal(result.ok, true);
  assert.equal(h.state.rpcs.length, 1);
  assert.equal(h.state.rpcs[0].name, 'descontar_stock_venta');
  assert.equal(h.state.rpcs[0].args.p_venta_id, 'order-id');
  assert.equal(h.state.writes.length, 0);
});
test('una venta ya descontada no vuelve a invocar descuento', async () => {
  const h = harness({ ventas_realizadas: { ...order, id: 'order-id', estado_pago: 'APROBADO', stock_descontado: true } });
  const result = await h.load('app/lib/procesar-pedido-wompi-aprobado.ts').procesarPedidoWompiAprobado(ref, 'tx-1', { reference: ref, amount_in_cents: 4100000, currency: 'COP' });
  assert.equal(result.duplicado, true);
  assert.equal(h.state.rpcs.length, 0);
});
test('si falla el RPC no se marca stock descontado', async () => {
  const h = harness({ ventas_realizadas: { ...order, id: 'order-id', estado_pago: 'APROBADO', stock_descontado: false }, rpcError: { message: 'stock insuficiente' } });
  const result = await h.load('app/lib/procesar-pedido-wompi-aprobado.ts').procesarPedidoWompiAprobado(ref, 'tx-1', { reference: ref, amount_in_cents: 4100000, currency: 'COP' });
  // LEGACY-WOMPI | FASE 03 | INICIO · Un fallo de inventario no revierte la aprobación.
  // assert.equal(result.ok, false);
  // LEGACY-WOMPI | FASE 03 | FIN
  assert.deepEqual(result, { ok: true, stockPendiente: true });
  assert.equal(h.state.writes.length, 0);
});
test('webhook firmado verifica referencia auténtica con Wompi, ignorando campos no firmados', async () => {
  const transaction = { id: 'tx-1', reference: ref, status: 'APPROVED', amount_in_cents: 4100000, currency: 'COP' };
  const h = harness({ ventas_realizadas: { ...order, estado_pago: 'APROBADO', stock_descontado: true }, wompi: { data: transaction } });
  const body = { event: 'transaction.updated', timestamp: 1234, data: { transaction: { ...transaction, reference: 'attacker-ref' } },
    signature: { properties: ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'], checksum: crypto.createHash('sha256').update('tx-1APPROVED41000001234event_secret').digest('hex') } };
  const res = await h.load('app/api/wompi/webhook/route.ts').POST(request(body));
  assert.equal(res.status, 200);
  assert.ok(h.state.filters.some(([field, value]) => field === 'referencia_wompi' && value === ref));
  assert.equal(h.state.calls[0].opts.headers.Authorization, 'Bearer prv_prod_test');
});

test('mantenimiento bloquea nuevos pedidos y cobros antes de escribir o llamar Wompi', async () => {
  for (const route of ['app/api/checkout/order/route.ts', 'app/api/pagos/route.ts']) {
    const h = harness({ configuracion_sitio: { mantenimiento: true, actualizado_en: '2026-12-15T12:00:00Z' } });
    const response = await h.load(route).POST(request(route.includes('checkout') ? { formData: form, lines: [line] } : payment, { cookie: proof() }));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).maintenance, true);
    assert.equal(h.state.writes.length, 0);
    assert.equal(h.state.rpcs.length, 0);
    assert.equal(h.state.calls.length, 0);
  }
});

test('mantenimiento no bloquea la confirmación de pagos ya aprobados', async () => {
  const h = harness({ configuracion_sitio: { mantenimiento: true },
    ventas_realizadas: { ...order, estado_pago: 'APROBADO', stock_descontado: true },
    wompi: { data: { id: 'tx-1', reference: ref, status: 'APPROVED', amount_in_cents: 4100000, currency: 'COP' } } });
  const response = await h.load('app/api/wompi/confirm/route.ts').POST(request({ transactionId: 'tx-1', reference: ref }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
});


// La proyección se firma completa, incluidos los campos nulos, como en el inicio verificado.
function localCard(reply, changes = {}, mode = 'simulation') {
  const { load, state } = harness({ env: { NODE_ENV: 'test', DAVIPAY_PAYMENT_MODE: mode } });
  const { localCardProcessor } = load('modules/payments/server/local-card.ts');
  const row = { ...order, id: 1, referencia_pedido: ref, documento_cliente: null, direccion_envio: null, ...changes };
  const cookie = 'soft_checkout_' + ref + '=' + sessions.issueSession(ref, row);
  const orders = new Map([[ref, row]]);
  const input = { orderReference: ref, token: 'sim_result' };
  let count = 0;
  const submit = localCardProcessor('tienda', orders, {
    async createPayment(attempt, data) {
      count++;
      assert.deepEqual(data, { token: input.token });
      assert.deepEqual(attempt.amount, { currency: 'COP', pesos: 41000 });
      assert.equal(attempt.method, 'CARD');
      assert.equal(attempt.environment, 'test');
      return reply({ ...attempt, transactionId: '123', outcome: { status: 'APPROVED' } });
    },
  });
  return { state, row, input, count: () => count, send: (body = input, proof = cookie) =>
    submit(request({}, { cookie: proof }), body) };
}

for (const outcome of [{status:'APPROVED'}, {status:'DECLINED'}, {status:'PENDING', reason:'PROCESSING'}]) {
  test('14.5 normaliza sin efectos comerciales ' + outcome.status, async () => {
    const fixture = localCard(value => ({ ...value, outcome: { ...outcome, private: 'sim_result' } }));
    const result = await fixture.send();
    assert.deepEqual(result.outcome, outcome);
    assert.doesNotMatch(JSON.stringify(result), /sim_result/);
    for (const key of ['calls','writes','logs','rpcs']) assert.deepEqual(fixture.state[key], []);
  });
}

test('14.5 bloquea datos ajenos al contrato y sesiones inválidas antes de enviar', async () => {
  assert.throws(() => localCard(null, {}, 'disabled'), /deshabilitada/);
  const f = localCard();
  for (const extra of [{token:'4242424242424242'}, {token:''}, {amount:1}, {cvc:'123'},
    {orderReference:'otra'}, {orderReference:ref+'2'}]) await assert.rejects(f.send({...f.input,...extra}));
  await assert.rejects(f.send(f.input, ''));
  f.row.detalle_compra = [{ ...line, id: 99 }];
  await assert.rejects(f.send());
  assert.equal(f.count(), 0);
  for (const changes of [{monto_total:0}, {monto_total:1.5}, {estado_pago:'APROBADO'},
    {referencia_pedido:'otro'}, {direccion_envio:undefined}]) {
    const invalid = localCard(null, changes);
    await assert.rejects(invalid.send());
    assert.equal(invalid.count(), 0);
  }
});

test('14.5 dos envíos concurrentes con tokens distintos reservan un solo intento', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = localCard(async value => { await gate; return value; });
  const first = f.send();
  const duplicate = await f.send({...f.input, token:'sim_otro'});
  release();
  const result = await first;
  assert.equal(result.outcome.status, 'APPROVED');
  assert.equal(duplicate.attemptReference, result.attemptReference);
  assert.equal(duplicate.outcome.reason, 'VERIFICATION_REQUIRED');
  assert.equal(f.count(), 1);
});

test('14.5 comunicación perdida o evidencia incompatible requiere consulta sin reenvío', async () => {
  for (const change of [null, {merchantId:'otro'}, {environment:'live'}, {provider:'otro'},
    {amount:{currency:'COP',pesos:1}}, {amount:{currency:'USD',pesos:41000}},
    {attemptReference:'otro'}, {transactionId:undefined}, {outcome:null}]) {
    const f = localCard(value => {
      if (!change) throw Error('detalle privado sim_result');
      return {...value,...change};
    });
    const result = await f.send();
    assert.deepEqual(result.outcome, {status:'PENDING',reason:'VERIFICATION_REQUIRED'});
    assert.deepEqual(await f.send(), result);
    assert.equal(f.count(), 1);
    assert.deepEqual(f.state.logs, []);
  }
});

const localEnv = { NODE_ENV:'development', NEXT_PUBLIC_SITE_URL:'http://localhost:3000',
  PAYMENT_PROVIDER:'davipay', DAVIPAY_PAYMENT_MODE:'simulation' };
const localRequest = (headers = {}) => new Request('http://localhost:3000/checkout', {headers});
test('14.8 la simulación local no llega a Wompi ni a la base de la tienda', async () => {
  const {load,state} = harness({env:localEnv});
  const get = load('app/api/checkout/provider/route.ts').GET;
  const response = await get(localRequest());
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(),{provider:'davipay',simulation:true});
  const html = await (await get(localRequest({accept:'text/html'}))).text();
  assert.match(html,/Simulación local/);
  assert.doesNotMatch(html,/script|supabase|private-test|<form/i);
  for (const path of ['app/api/checkout/order/route.ts','app/api/pagos/route.ts']) {
    assert.equal((await load(path).POST(localRequest())).status,403);
  }
  assert.deepEqual(state.calls,[]);
  assert.deepEqual(state.writes,[]);
  assert.deepEqual(state.rpcs,[]);
});
test('14.8 solo acepta configuración local explícita y nunca cambia automáticamente a Wompi', () => {
  function select(env, req = localRequest()) {
    return harness({env}).load('modules/payments/server/checkout-provider.ts').checkoutProvider(req);
  }
  assert.equal(select({}),'wompi');
  assert.equal(select({NODE_ENV:'production',PAYMENT_PROVIDER:'wompi'}),'blocked');
  assert.equal(select({...localEnv,PAYMENT_PROVIDER:'wompi'}),'wompi');
  for (const patch of [{PAYMENT_PROVIDER:''},{PAYMENT_PROVIDER:'otro'},{NODE_ENV:'production'},
    {NEXT_PHASE:'phase-production-build'},{DAVIPAY_PAYMENT_MODE:'disabled'},
    {DAVIPAY_PAYMENT_MODE:'live'},{NEXT_PUBLIC_SITE_URL:'https://tienda.example'}]) {
    assert.equal(select({...localEnv,...patch}),'blocked');
  }
  for (const headers of [{host:'tienda.example'},{origin:'https://tienda.example'}]) {
    assert.equal(select(localEnv,localRequest(headers)),'blocked');
  }
});

test('L1 ntfy distingue la revisión y Pushover conserva los títulos y sonidos al fallar ntfy',async()=>{
  const h=harness({env:{NTFY_TOPIC:'demo',PUSHOVER_USER_KEY:'demo',PUSHOVER_API_TOKEN:'demo'},
    smartFetch:url=>url==='https://ntfy.sh/demo' ? new Response(null,{status:503}) : Response.json({status:1})});
  const {enviarNotificacionAdmin}=h.load('app/lib/notificaciones-venta.ts');
  assert.equal(await enviarNotificacionAdmin('venta'),true);
  assert.equal(await enviarNotificacionAdmin('alerta',{titulo:'Revisar pago DaviPay'}),true);
  const calls=h.state.calls;
  assert.equal(calls.length,4);
  assert.equal(calls[0].opts.headers.Title,'Nueva venta Soft Lingerie');
  assert.equal(calls[2].opts.headers.Title,'Revisar pago DaviPay');
  assert.equal(calls[2].opts.headers.Tags,'warning');
  for(const [i,title,sound,message] of [[1,'¡NUEVA VENTA SOFT LINGERIE! 💖','cashregister','venta'],
    [3,'Revisar pago DaviPay','pushover','alerta']]){
    assert.equal(calls[i].url,'https://api.pushover.net/1/messages.json');
    const body=JSON.parse(calls[i].opts.body);
    assert.deepEqual([body.title,body.sound,body.message],[title,sound,message]);
  }
});
const invoiceSC = 'SC-'+'a'.repeat(32);
const publicEnv={NEXT_PUBLIC_SITE_URL:'https://soft-lingerie.com',DAVIPAY_QUEUE_ENABLED:'true',DAVIPAY_PUBLIC_SALES:'true'};
test('SC1 venta pública usa el precio del servidor y facturas distintas sin permiso de piloto',async()=>{
  const h=smartHarness({},publicEnv);
  const origin=publicEnv.NEXT_PUBLIC_SITE_URL;
  const session=h.load('app/api/davipay/session/route.ts').POST;
  const send=live=>session(request({reference:ref,live},{origin,cookie:proof()}));
  h.state.configuracion_sitio={mantenimiento:true};
  assert.equal((await send(true)).status,503);
  h.state.configuracion_sitio.mantenimiento=false;
  assert.equal((await send(false)).status,403);
  const res=await h.load('app/api/checkout/order/route.ts').POST(request({formData:form,lines:[line]},{origin}));
  const body=await res.json();
  assert.equal(body.live,true);
  assert.equal(body.pilot,false);
  for(let i=0;i<2;i++) assert.equal((await (await send(true)).json()).test,false);
  const sessions=h.state.calls.filter(c=>c.url.endsWith('/session/create')).map(c=>JSON.parse(c.opts.body));
  assert.equal(sessions.length,2);
  assert.notEqual(sessions[0].invoice,sessions[1].invoice);
  assert.equal(sessions[0].amount,41000);
  assert.equal(sessions[0].uniqueTransactionPerBill,true);
});
test('SC1 el aviso firmado usa el ambiente persistido incluso si llega una prueba antigua',async()=>{
  for(const ambiente of ['test','live']){
    const h=smartHarness({},publicEnv);
    h.state.transacciones_pago.ambiente=ambiente;
    h.state.smartRpc=()=>({data:true});
    assert.equal((await h.load('app/api/davipay/confirmation/route.ts').POST(noticeSC())).status,200);
    assert.equal(h.state.rpcs[0].args.p_ambiente,ambiente);
  }
});
test('SC1 una venta notifica una vez con el título y detalle originales sin incluir envío',async()=>{
  const h=smartHarness({},{NTFY_TOPIC:'demo'});
  h.state.ventas_realizadas={...order,detalle_compra:[{nombre:'Producto',talla:{nombre:'M'},quantity:1},{es_envio:true}]};
  const notify=h.load('app/api/davipay/confirmation/route.ts').POST;
  for(let i=0;i<2;i++) assert.equal((await notify(noticeSC())).status,200);
  const sent=h.state.calls.filter(c=>c.url==='https://ntfy.sh/demo');
  assert.equal(sent.length,1);
  assert.equal(sent[0].opts.headers.Title,'Nueva venta Soft Lingerie');
  assert.equal(sent[0].opts.body,'¡Se ha realizado una venta por $41.000!\n\nCliente: MARIA PEREZ\nCiudad: Valledupar\n\nArtículos:\n• Producto (Talla: M) x1\n');
});
const envSC = {NODE_ENV:'production',PAYMENT_PROVIDER:'davipay-smart',DAVIPAY_PAYMENT_MODE:'live',
  DAVIPAY_PUBLIC_KEY:'public-demo',DAVIPAY_PRIVATE_KEY:'private-demo',DAVIPAY_P_KEY:'sign-demo',DAVIPAY_CUSTOMER_ID:'123'};
const txSC = {x_cust_id_cliente:'123',x_id_invoice:invoiceSC,x_ref_payco:'12345',x_transaction_id:'tx-123',
  x_amount:'41000.00',x_currency_code:'COP',x_test_request:'false',x_response:'Aceptada',x_cod_response:1};
const signatureSC = crypto.createHash('sha256').update('123^sign-demo^12345^tx-123^41000.00^COP').digest('hex');
function noticeSC(change={}) {
  return new Request('https://tienda.example/api/davipay/confirmation',{method:'POST',
    body:new URLSearchParams({...txSC,x_signature:signatureSC,...change})});
}
function smartHarness(change={},env={},mode=env.DAVIPAY_PAYMENT_MODE==='test'?1:2) {
  const attempt = {referencia_pedido:ref,referencia_intento:invoiceSC,metodo:'HOSTED',version:1,estado:'CREATED',
    comercio:'123',ambiente:'live',proveedor:'davipay-smart',monto_cop:41000};
  let applied=false;
  return harness({env:{...envSC,...env},productos:[product],ventas_realizadas:order,transacciones_pago:attempt,
    detail:{success:true,data:{referencePayco:12345,amount:41000,currency:'COP',
      test:mode,log:{...txSC,...change}}},
    smartRpc(name,args) {
      if (name==='registrar_evento_pago') {
        attempt.estado=args.p_estado;attempt.id_externo=args.p_externo;attempt.version++;
      }
      if (name==='aprobar_venta_pago') {
        const primera=!applied;applied=true;
        return {data:{ventaId:'1',primera,descontado:!primera}};
      }
      return {data:1};
    },
    smartFetch(url) {
      if(url==='https://ntfy.sh/demo') return Response.json({});
      if(url==='https://apify.epayco.co/login') return Response.json({token:'token-test'});
      if(url==='https://apify.epayco.co/payment/session/create') return Response.json({success:true,data:{sessionId:'session-test'}});
      if(url==='https://secure.epayco.co/validation/v1/reference/12345') return Response.json({success:true,data:{...txSC,...change}});
      throw Error('Destino inesperado');
    }});
}
const checkSC = (h,refPayco) => h.load('app/api/davipay/status/route.ts').POST(
  request({reference:ref,refPayco},{cookie:proof()}));
test('SC1 el webhook con cola solo confirma tras persistir el aviso firmado',async()=>{
  const h=smartHarness({},{DAVIPAY_QUEUE_ENABLED:'true'});
  const notify=h.load('app/api/davipay/confirmation/route.ts').POST;
  assert.equal((await notify(noticeSC({x_signature:'a'.repeat(64)}))).status,401);
  assert.equal(h.state.rpcs.length,0);
  for(const data of [false,null,true]) {
    h.state.smartRpc=()=>({data});
    assert.equal((await notify(noticeSC())).status,data?200:503);
  }
  assert.deepEqual(h.state.rpcs[0],{name:'encolar_davipay',args:{
    p_factura:invoiceSC,p_tx:'tx-123',p_ref:'12345',p_comercio:'123',p_monto:41000,p_ambiente:'live'
  }});
  assert.equal(h.state.calls.length,0);
});
test('SC1 la cola recupera log tardío y no vuelve a aprobar ni descontar al reanudar',async()=>{
  const h=smartHarness();
  const {processNext}=h.load('modules/payments/server/davipay-queue.ts');
  const db=h.load('modules/payments/server/smart-checkout.ts').dbClient();
  const config=h.load('modules/payments/server/smart-config.ts').smartConfig();
  const original=h.state.smartRpc;
  const job={id:'id',lease:'lease',alert:false,invoice:invoiceSC,paymentRef:'12345',tx:'tx-123',amount:41000};
  h.state.smartRpc=(name,args)=>name==='reservar_davipay'?{data:job}:original(name,args);
  const log=h.state.detail.data.log;
  h.state.detail.data.log=null;
  await processNext(db,config);
  assert.equal(h.state.rpcs.at(-1).args.p_motivo,'log');
  assert.equal(h.state.rpcs.at(-1).args.p_resultado,'reintentar');
  h.state.detail.data.log=log;
  await processNext(db,config);
  await processNext(db,config);
  assert.equal(h.state.rpcs.at(-1).args.p_resultado,'resuelta');
  for (const name of ['registrar_evento_pago','descontar_stock_venta']) {
    assert.equal(h.state.rpcs.filter(r=>r.name===name).length,1);
  }
  job.alert=true;
  const before=h.state.calls.length;
  await processNext(db,config);
  assert.equal(h.state.rpcs.at(-1).args.p_resultado,'sin_aviso');
  assert.equal(h.state.calls.length,before);
});
const rejectedSC = {...txSC,x_response:'Rechazada',x_cod_response:'2',x_transaction_state:'Rechazada',
  x_cod_transaction_state:'2',x_errorcode:'04',x_test_request:'TRUE'};

test('SC1 un aviso de rechazo firmado y HTTP 200 con status false no liberan la reserva',async()=>{
  const h=smartHarness({},{DAVIPAY_PAYMENT_MODE:'test'});
  h.state.transacciones_pago.ambiente='test';
  h.state.detail={status:false,message:'Error de datos o conexión.',data:{status:'error'}};
  h.state.smartFetch=url=>Response.json(url.endsWith('/login')?{token:'token-test'}:h.state.detail);
  const notice=noticeSC(rejectedSC);
  const res=await h.load('app/api/davipay/confirmation/route.ts').GET(
    new Request(notice.url+'?'+await notice.text()));
  assert.equal(res.status,503);
  assert.equal((await checkSC(h,'12345')).status,202);
  assert.equal(h.state.transacciones_pago.estado,'CREATED');
  assert.equal(h.state.rpcs.length,0);
});
test('SC1 rechazo consultado permite recuperar el mismo pedido sin referencia de retorno',async()=>{
  const h=smartHarness({},{DAVIPAY_PAYMENT_MODE:'test'});
  h.state.transacciones_pago.ambiente='test';
  h.state.detail.data.log=rejectedSC;
  assert.equal((await h.load('app/api/davipay/confirmation/route.ts').POST(noticeSC(rejectedSC))).status,200);
  assert.deepEqual(await (await checkSC(h,null)).json(),{ok:false,status:'DECLINED',test:true,retry:true,total:41000});
  assert.equal(h.state.calls.length,1);
  assert.deepEqual(h.state.rpcs.map(r=>r.name),['registrar_evento_pago']);
  h.state.transacciones_pago.en_revision=true;
  assert.equal((await checkSC(h,null)).status,202);
  Object.assign(h.state.transacciones_pago,{en_revision:false,estado:'CREATED',id_externo:null});
  assert.equal((await checkSC(h,null)).status,202);
});
test('SC1 retorno con referencia alternativa exige coincidencia en la consulta independiente',async()=>{
  const h=smartHarness({},{DAVIPAY_PAYMENT_MODE:'test'});
  h.state.transacciones_pago.ambiente='test';
  h.state.smartFetch=()=>Response.json({success:true,data:{...rejectedSC,ref_payco:'browser'}});
  assert.equal((await checkSC(h,'other')).status,202);
  assert.equal(h.state.rpcs.length,0);
  assert.equal((await (await checkSC(h,'browser')).json()).retry,true);
  assert.equal(h.state.calls.at(-1).url,'https://secure.epayco.co/validation/v1/reference/browser');
});
test('SC1 aprobación textual de prueba nunca acredita venta y las contradicciones no habilitan reintentos',async()=>{
  const h=smartHarness({x_test_request:'TRUE',x_transaction_state:'Aceptada'},{DAVIPAY_PAYMENT_MODE:'test'});
  h.state.transacciones_pago.ambiente='test';
  assert.deepEqual(await (await checkSC(h,'12345')).json(),{ok:false,status:'APPROVED',test:true});
  assert.deepEqual(h.state.rpcs.map(r=>r.name),['registrar_evento_pago']);
  for (const change of [{x_cod_respuesta:2},{x_transaction_state:'Rechazada'},{x_cod_transaction_state:2},
    {x_response:'Rechazada',x_cod_response:2,x_transaction_state:'Aceptada'}]) {
    const f=smartHarness(change);
    assert.equal((await checkSC(f,'12345')).status,202);
    assert.equal(f.state.transacciones_pago.estado,'PENDING');
  }
});
test('SC1 el pedido usa referencia neutral y el servidor decide importe y factura sin Wompi',async()=>{
  const h=smartHarness({},{DAVIPAY_PAYMENT_MODE:'test'});
  const saved=await h.load('app/api/checkout/order/route.ts').POST(request({formData:form,lines:[line]}));
  assert.equal(saved.status,200);
  assert.ok(h.state.writes[0].value.referencia_pedido);
  assert.equal(h.state.writes[0].value.referencia_wompi,undefined);
  const session=h.load('app/api/davipay/session/route.ts').POST;
  assert.equal((await session(request({reference:ref}))).status,403);
  assert.equal(h.state.calls.length,0);
  const response=await session(request({reference:ref,amount:1,invoice:'fake'},{cookie:proof()}));
  assert.deepEqual(await response.json(),{sessionId:'session-test',test:true});
  const data=JSON.parse(h.state.calls[1].opts.body);
  assert.equal(data.amount,41000);
  assert.equal(data.invoice,h.state.rpcs[0].args.p_intento);
  assert.equal(h.state.rpcs[0].name,'iniciar_intento_pago_verificado');
  assert.equal(data.confirmation,'https://tienda.example/api/davipay/confirmation');
  assert.equal((await h.load('app/api/pagos/route.ts').POST(request({}))).status,403);
});
test('SC1 reserva denegada bloquea la salida y configuración parcial falla cerrada',async()=>{
  const h=smartHarness({},{DAVIPAY_PAYMENT_MODE:'test'});
  h.state.smartRpc=()=>({error:true});
  assert.equal((await h.load('app/api/davipay/session/route.ts').POST(request({reference:ref},{cookie:proof()}))).status,409);
  assert.equal(h.state.calls.length,0);
  const missing=smartHarness({},{DAVIPAY_P_KEY:''});
  assert.equal(missing.load('modules/payments/server/checkout-provider.ts').checkoutProvider(request({})),'blocked');
});
test('SC1 compra real acotada por perfil, pausa, confirmación, importe, plazo y factura irrepetible',async()=>{
  const origin='https://soft-lingerie.com';
  const h=smartHarness({},{NEXT_PUBLIC_SITE_URL:origin,DAVIPAY_QUEUE_ENABLED:'true',
    DAVIPAY_ADMIN_PREVIEW:'true',DAVIPAY_PILOT_UNTIL:String(Date.now()+600000)});
  h.state.perfiles={es_admin:true};
  h.state.configuracion_sitio={mantenimiento:true};
  const session=h.load('app/api/davipay/session/route.ts').POST;
  const orderRoute=h.load('app/api/checkout/order/route.ts').POST;
  const send=(id,confirmed=true)=>{
    const req=request({reference:id,pilotConfirmed:confirmed},{
      origin,cookie:'soft_checkout_'+id+'='+sessions.issueSession(id,h.state.ventas_realizadas)});
    // Simular dos clientes detrás de IP distintas para aislar la unicidad del límite por IP.
    if (id!==ref) req.headers.set('x-real-ip','203.0.113.9');
    return session(req);
  };
  assert.equal((await orderRoute(request({formData:form,lines:[line]},{origin}))).status,409);
  assert.equal((await send(ref)).status,403);
  assert.equal(h.state.writes.length,0);
  h.state.productos=[{...product,precio:1500}];
  h.state.ventas_realizadas={...order,monto_total:7500,detalle_compra:[{...line,precio:1500}]};
  h.state.perfiles.es_admin=false;
  assert.equal((await send(ref)).status,503);
  h.state.perfiles.es_admin=true;
  h.state.configuracion_sitio.mantenimiento=false;
  assert.equal((await send(ref)).status,403);
  h.state.configuracion_sitio.mantenimiento=true;
  assert.equal((await send(ref,false)).status,403);
  assert.equal(h.state.calls.length,0);
  const reserved=new Set();
  h.state.smartRpc=(_,args)=>{
    if(reserved.has(args.p_intento)) return {error:true};
    reserved.add(args.p_intento);
    return {data:1};
  };
  const responses=await Promise.all([send(ref),send(ref+'2')]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  const outgoing=h.state.calls.filter(c=>c.url.endsWith('/session/create'));
  assert.equal(outgoing.length,1);
  const payload=JSON.parse(outgoing[0].opts.body);
  assert.equal(payload.amount,7500);
  assert.equal(payload.uniqueTransactionPerBill,true);
  assert.equal(payload.invoice,h.load('modules/payments/server/smart-config.ts').pilotInvoice);
});
test('SC1 firma inválida o evidencia distinta no aprueba ni descuenta',async()=>{
  for (const mode of [0,1,null]) {
    const wrong=smartHarness({},{},mode);
    assert.equal((await wrong.load('app/api/davipay/confirmation/route.ts').POST(noticeSC())).status,503);
    assert.equal(wrong.state.rpcs.length,0);
  }
  const h=smartHarness();
  const notify=h.load('app/api/davipay/confirmation/route.ts').POST;
  assert.equal((await notify(noticeSC({x_signature:'0'.repeat(64)}))).status,401);
  assert.equal(h.state.calls.length,0);
  assert.equal((await notify(noticeSC({x_id_invoice:'SC-'+'b'.repeat(32)}))).status,503);
  assert.equal(h.state.rpcs.length,0);
  for (const change of [{x_test_request:'true'},{x_amount:1},{x_cust_id_cliente:'999'},{x_currency_code:'USD'},
    {x_transaction_id:'otro'},{x_ref_payco:'otro'}]) {
    const f=smartHarness(change);
    assert.equal((await f.load('app/api/davipay/confirmation/route.ts').POST(noticeSC())).status,503);
    assert.equal(f.state.rpcs.length,0);
  }
});
test('SC1 el retorno y webhook duplicados comparten la aprobación y el descuento',async()=>{
  const h=smartHarness();
  const notify=h.load('app/api/davipay/confirmation/route.ts').POST;
  assert.equal((await notify(noticeSC())).status,200);
  assert.equal((await notify(noticeSC())).status,200);
  const response=await h.load('app/api/davipay/status/route.ts').POST(request({reference:ref,refPayco:'12345'},{cookie:proof()}));
  assert.equal((await response.json()).localDelivery,true);
  assert.equal(h.state.rpcs.filter(r=>r.name==='registrar_evento_pago').length,1);
  assert.equal(h.state.rpcs.filter(r=>r.name==='descontar_stock_venta').length,1);
});
test('SC1 una aprobación de prueba o un aviso con estado manipulado no afecta la venta',async()=>{
  for(const f of [smartHarness({x_response:'Pendiente',x_cod_response:3}),
    smartHarness({x_test_request:true},{DAVIPAY_PAYMENT_MODE:'test'})]) {
    f.state.transacciones_pago.ambiente=f.load('modules/payments/server/smart-config.ts').smartConfig().environment;
    assert.equal((await f.load('app/api/davipay/confirmation/route.ts').POST(noticeSC())).status,200);
    assert.deepEqual(f.state.rpcs.map(r=>r.name),['registrar_evento_pago']);
  }
});
