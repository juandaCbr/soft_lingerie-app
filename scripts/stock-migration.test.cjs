/* eslint-disable @typescript-eslint/no-require-imports */
// PostgreSQL local en WASM, sin conexiones a Supabase ni a Wompi.
// Motor temporal: npm install --prefix <carpeta-temporal>/soft-lingerie-sql-tests --no-save --package-lock=false @electric-sql/pglite
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { PGlite } = require(path.join(os.tmpdir(), 'soft-lingerie-sql-tests/node_modules/@electric-sql/pglite'));
const original = fs.readFileSync(path.join(__dirname, 'fixtures/descontar-stock-pedido-original.sql'), 'utf8');
const migration = fs.readFileSync(path.join(__dirname, 'sql/2026-12-04-stock-venta-atomico.sql'), 'utf8');
const db = new PGlite();
const id = '00000000-0000-0000-0000-000000000001';
const line = (quantity = 2) => ({ id: 1, talla_id: 1, quantity });
async function order(detail = [line()], state = 'APROBADO') {
  await db.query('insert into ventas_realizadas values ($1,$2,false,$3::jsonb)', [id, state, JSON.stringify(detail)]);
}
async function run() { return db.query('select public.descontar_stock_venta($1)', [id]); }
async function snapshot() {
  return (await db.query(`select
    (select stock from productos where id=1) as stock,
    (select stock_talla from producto_tallas where producto_id=1 and talla_id=1) as talla,
    (select stock_descontado from ventas_realizadas where id=$1) as descontado`, [id])).rows[0];
}
before(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table productos(id integer primary key, stock integer);
    create table producto_tallas(producto_id integer, talla_id integer, stock_talla integer, primary key(producto_id,talla_id));
    create table ventas_realizadas(id uuid primary key, estado_pago text, stock_descontado boolean, detalle_compra jsonb);`);
  await db.exec(original);
  await db.exec(migration);
});
beforeEach(async () => {
  await db.exec(`truncate ventas_realizadas, producto_tallas, productos;
    insert into productos values (1,10),(2,10);
    insert into producto_tallas values (1,1,3),(1,2,7),(2,1,1);`);
});
after(async () => { await db.close(); });

test('reproduce la falsa aprobación del RPC original cuando falta stock de talla', async () => {
  const result = await db.query('select * from descontar_stock_pedido($1::jsonb)', [JSON.stringify([line(4)])]);
  assert.equal(result.rows[0].exito, true);
  assert.deepEqual(await snapshot(), { stock: 6, talla: 3, descontado: null });
});
test('migración descuenta ambas existencias y marca flag; reintento no descuenta otra vez', async () => {
  await order();
  await run();
  assert.deepEqual(await snapshot(), { stock: 8, talla: 1, descontado: true });
  const retry = await run();
  assert.equal(retry.rows[0].descontar_stock_venta.duplicado, true);
  assert.deepEqual(await snapshot(), { stock: 8, talla: 1, descontado: true });
});
test('talla insuficiente no descuenta stock general ni marca flag', async () => {
  await order([line(4)]);
  await assert.rejects(run, /Talla sin stock/);
  assert.deepEqual(await snapshot(), { stock: 10, talla: 3, descontado: false });
});
test('talla eliminada no se cobra contra stock general', async () => {
  await order([{ ...line(), talla_id: 99 }]);
  await assert.rejects(run, /Talla sin stock/);
  assert.deepEqual(await snapshot(), { stock: 10, talla: 3, descontado: false });
});
test('agrupa cantidades de líneas repetidas de la misma talla', async () => {
  await order([line(2), line(2)]);
  await assert.rejects(run, /Talla sin stock/);
  assert.deepEqual(await snapshot(), { stock: 10, talla: 3, descontado: false });
});
test('agrupa cantidades de un producto entre tallas', async () => {
  await db.exec('update productos set stock=2 where id=1');
  await order([line(2), { ...line(1), talla_id: 2 }]);
  await assert.rejects(run, /Stock insuficiente/);
  assert.deepEqual(await snapshot(), { stock: 2, talla: 3, descontado: false });
});
test('fallo de otra línea conserva el inventario completo del pedido', async () => {
  await order([line(1), { id: 2, talla_id: 1, quantity: 2 }]);
  await assert.rejects(run, /Talla sin stock/);
  assert.deepEqual(await snapshot(), { stock: 10, talla: 3, descontado: false });
  assert.equal((await db.query('select stock from productos where id=2')).rows[0].stock, 10);
});
test('admite talla.id y detalle histórico guardado como string JSON', async () => {
  await order(JSON.stringify([{ id: 1, talla: { id: 1 }, quantity: 2 }]));
  await run();
  assert.deepEqual(await snapshot(), { stock: 8, talla: 1, descontado: true });
});
test('línea de envío no afecta inventario y producto sin talla conserva soporte', async () => {
  await order([{ id: 1, quantity: 2 }, { es_envio: true, precio: 6000, quantity: 1 }]);
  await run();
  assert.deepEqual(await snapshot(), { stock: 8, talla: 3, descontado: true });
});
test('no descuenta pedidos pendientes', async () => {
  await order([line()], 'PENDIENTE');
  await assert.rejects(run, /no está aprobado/);
  assert.deepEqual(await snapshot(), { stock: 10, talla: 3, descontado: false });
});
test('rechaza cantidades inválidas y pedidos sin artículos', async () => {
  for (const detail of [[line(0)], [line(-1)], [], [{ es_envio: true }], null]) {
    await db.exec('truncate ventas_realizadas');
    await order(detail);
    await assert.rejects(run);
    assert.deepEqual(await snapshot(), { stock: 10, talla: 3, descontado: false });
  }
});
test('error posterior a un UPDATE del RPC base revierte stock y flag juntos', async () => {
  await order();
  try {
    await db.exec(`create or replace function public.descontar_stock_pedido(p_detalle jsonb)
      returns table(producto_id integer,talla_id integer,descontado integer,exito boolean)
      language plpgsql as $$ begin
        update public.productos set stock=stock-1 where id=1;
        raise exception 'fallo intermedio simulado';
      end $$;`);
    await assert.rejects(run, /fallo intermedio/);
    assert.deepEqual(await snapshot(), { stock: 10, talla: 3, descontado: false });
  } finally { await db.exec(original); }
});
test('RPCs de stock no son ejecutables por usuarios anónimos ni autenticados', async () => {
  for (const fn of ['public.descontar_stock_venta(text)', 'public.descontar_stock_pedido(jsonb)']) {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      const result = await db.query("select has_function_privilege($1,$2,'EXECUTE') as allowed", [role, fn]);
      assert.equal(result.rows[0].allowed, role === 'service_role');
    }
  }
});
