/* eslint-disable @typescript-eslint/no-require-imports */
// PostgreSQL local en WASM. Usa el mismo motor temporal que stock-migration.test.cjs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { PGlite } = require(path.join(os.tmpdir(), 'soft-lingerie-sql-tests/node_modules/@electric-sql/pglite'));
const sql = fs.readFileSync(path.join(__dirname, 'sql/2026-12-15-modo-mantenimiento.sql'), 'utf8');

test('migración: instalación abierta, estado persistente y escritura exclusiva del servidor', async () => {
  const db = new PGlite();
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
    await db.exec(sql);
    assert.equal((await db.query('select mantenimiento from configuracion_sitio')).rows[0].mantenimiento, false);
    await assert.rejects(db.exec('insert into configuracion_sitio(id) values(2)'), /check constraint/);
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      await assert.rejects(db.exec('select * from configuracion_sitio'), /permission denied/);
      await assert.rejects(db.exec('update configuracion_sitio set mantenimiento=true'), /permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role; update configuracion_sitio set mantenimiento=true where id=1');
    assert.equal((await db.query('select mantenimiento from configuracion_sitio')).rows[0].mantenimiento, true);
    await assert.rejects(db.exec('delete from configuracion_sitio'), /permission denied/);
    await db.exec('reset role');
    await db.exec(sql);
    assert.deepEqual((await db.query('select id,mantenimiento from configuracion_sitio')).rows, [{ id: 1, mantenimiento: true }]);
  } finally { await db.close(); }
});
