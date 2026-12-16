// Fase 3. Comprueba también la aprobación exclusiva del motor y la reversión en la misma base aislada.
// Fase 2. Pruebas de persistencia en PostgreSQL temporal (PGlite), sin Supabase ni red.
/* eslint-disable @typescript-eslint/no-require-imports */
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { PGlite } = require(join(tmpdir(), 'soft-lingerie-sql-tests/node_modules/@electric-sql/pglite'));
const sql = folder => readFileSync(join(__dirname, '../../scripts/sql', folder, '2026-12-15-historial-pagos.sql'), 'utf8');
const db = new PGlite();
const row = async (query, params) => (await db.query(query, params)).rows[0];
const start = (attempt = 'a', order = 'pedido', amount = 7500, env = 'live') =>
  row("select iniciar_intento_pago($1,$2,'demo','comercio',$3,'PSE',$4)", [order, attempt, env, amount]);
const event = (version, status, external = null, reason = null, review = null, attempt = 'a') =>
  row('select registrar_evento_pago($1,$2,$3,$4,$5,$6) as version', [attempt, version, status, external, reason, review]);
const current = () => row("select * from transacciones_pago where referencia_intento='a'");
const edit = "update ventas_realizadas set detalle_compra='[2]' where referencia_pedido='pedido'";
const approve = "update ventas_realizadas set estado_pago='APROBADO' where referencia_pedido='pedido'";

before(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create table ventas_realizadas(id bigint generated always as identity primary key, referencia_wompi text,
      monto_total numeric, estado_pago text default 'PENDIENTE', detalle_compra jsonb default '[1]',
      stock_descontado boolean default false, estado_logistico text);
    grant select,update,delete on ventas_realizadas to service_role;
    insert into ventas_realizadas(referencia_wompi,estado_pago) values ('SOFT-1 (ID: 123)','APROBADO'),('SOFT-2','PENDIENTE');`);
  await db.exec(sql(''));
});
after(() => db.close());
beforeEach(async () => {
  await db.exec(`reset role; truncate eventos_pago, transacciones_pago;
    delete from ventas_realizadas where referencia_pedido is not null;
    insert into ventas_realizadas(referencia_pedido,monto_total) values ('pedido',7500),('otro',7500);
    set role service_role;`);
});

test('conserva ventas anteriores, admite el flujo vigente y revierte una instalación vacía', async () => {
  await db.exec("reset role; delete from ventas_realizadas where referencia_pedido is not null");
  await db.exec(sql('rollback'));
  assert.equal((await row("select count(*)::int n from ventas_realizadas")).n, 2);
  await db.exec(sql(''));
  await db.exec("update ventas_realizadas set referencia_wompi='SOFT-2 (ID: admin)' where estado_pago='PENDIENTE'");
  assert.equal((await row("select referencia_wompi from ventas_realizadas where estado_pago='APROBADO'")).referencia_wompi, 'SOFT-1 (ID: 123)');
  assert.equal((await row('select count(*)::int n from transacciones_pago')).n, 0);
});
test('reversión bloqueada con referencias o historial', async () => {
  for (const used of [false,true]) {
    if (used) await start();
    await db.exec('reset role');
    await assert.rejects(db.exec(sql('rollback')), /Reversión bloqueada/);
    await db.exec('rollback');
    assert.equal((await row('select count(*)::int n from eventos_pago')).n, Number(used));
  }
});
test('clientes sin acceso al historial y servidor sin escritura directa', async () => {
  await start();
  for (const role of ['anon','authenticated','service_role']) {
    await db.exec('set role ' + role);
    for (const table of ['transacciones_pago','eventos_pago']) {
      if (role !== 'service_role') await assert.rejects(db.exec('select * from ' + table), /permission denied/);
      for (const query of ['delete from ' + table, 'insert into ' + table + ' default values', 'update ' + table + ' set version=3']) {
        await assert.rejects(db.exec(query), /permission denied/);
      }
    }
    if (role !== 'service_role') {
      await assert.rejects(start(), /permission denied/);
      await assert.rejects(event(1,'FAILED'), /permission denied/);
    }
  }
});
test('rechaza montos distintos, fracciones, cero y desbordamiento sin crear intentos', async () => {
  await assert.rejects(start('a','pedido',1), /importe/);
  for (const amount of ['1.5','0','9007199254740992']) {
    await db.exec('update ventas_realizadas set monto_total=' + amount);
    await assert.rejects(start('a','pedido',amount), /check constraint/);
  }
  assert.equal((await row('select count(*)::int n from eventos_pago')).n, 0);
});
test('un intento abierto bloquea cobro, edición por el mismo monto, aprobación y borrado', async () => {
  await start();
  await event(1,'ACTION_REQUIRED');
  await event(2,'PENDING',null,'VERIFICATION_REQUIRED');
  await assert.rejects(start('b'), /otro intento/);
  await assert.rejects(db.exec(edit), /protegido/);
  await assert.rejects(db.exec(approve), /sin confirmar/);
  await assert.rejects(db.exec("delete from ventas_realizadas where referencia_pedido='pedido'"), /foreign key/);
  assert.equal((await current()).motivo_pendiente,'VERIFICATION_REQUIRED');
});
test('rechazo permite corregir y volver a intentar conservando el importe anterior', async () => {
  await start();
  await event(1,'DECLINED','tx1');
  await db.exec(edit);
  await db.exec("update ventas_realizadas set monto_total=8500 where referencia_pedido='pedido'");
  await assert.rejects(start('a','pedido',8500), /unique/);
  await start('b','pedido',8500);
  assert.equal(Number((await current()).monto_cop),7500);
  await assert.rejects(db.exec("delete from ventas_realizadas where referencia_pedido='pedido'"), /foreign key/);
});
test('consultas repetidas no generan filas y una versión obsoleta no sobrescribe un resultado', async () => {
  await start();
  await event(1,'PENDING','tx','PROCESSING');
  assert.equal((await event(2,'PENDING','tx','PROCESSING')).version,2);
  await event(2,'APPROVED','tx');
  await assert.rejects(event(2,'DECLINED','tx'), /desactualizada/);
  assert.equal((await event(3,'APPROVED','tx')).version,3);
  assert.equal((await row('select count(*)::int n from eventos_pago')).n,3);
  await assert.rejects(start('b'), /otro intento/);
  await db.exec(approve);
  await db.exec("update ventas_realizadas set estado_logistico='ENVIADO' where referencia_pedido='pedido'");
});
test('segundo cobro en el mismo intento se registra una vez, sin modificar venta ni inventario', async () => {
  await start();
  await event(1,'APPROVED','tx1');
  await event(2,'APPROVED','tx2',null,'TRANSACTION');
  await event(3,'APPROVED','tx2',null,'TRANSACTION');
  assert.equal((await current()).id_externo,'tx1');
  assert.equal((await current()).en_revision,true);
  assert.deepEqual(await row("select revision,id_externo from eventos_pago where version=3"),{revision:'DUPLICATE',id_externo:'tx2'});
  assert.deepEqual(await row("select estado_pago,stock_descontado from ventas_realizadas where referencia_pedido='pedido'"),
    {estado_pago:'PENDIENTE',stock_descontado:false});
  await assert.rejects(db.exec(approve), /revisión/);
});
test('aprobación tardía de otro intento exige conciliación y conserva los dos identificadores', async () => {
  await start();
  await event(1,'EXPIRED');
  await start('b');
  await event(1,'APPROVED','tx2',null,null,'b');
  await event(2,'APPROVED','tx1',null,'CONFLICT');
  assert.equal((await current()).en_revision,true);
  assert.equal((await row("select count(distinct id_externo)::int n from eventos_pago where estado_observado='APPROVED'")).n,2);
});
test('un ID externo no se reasigna entre pedidos y un fallo revierte el evento completo', async () => {
  await start();
  await start('b','otro');
  await event(1,'APPROVED','tx');
  await assert.rejects(event(1,'APPROVED',null,null,null,'b'), /sin ID/);
  await assert.rejects(event(1,'PENDING',null,null,null,'b'), /check constraint/);
  assert.equal((await row('select count(*)::int n from eventos_pago')).n,3);
  await event(1,'APPROVED','tx',null,null,'b');
  assert.deepEqual(await row("select id_externo,en_revision from transacciones_pago where referencia_intento='b'"),
    {id_externo:null,en_revision:true});
});
test('una prueba no permite aprobar la venta y su ID es independiente del ambiente real', async () => {
  await start('a','pedido',7500,'test');
  await event(1,'APPROVED','tx');
  await assert.rejects(db.exec(approve), /sin confirmar/);
  await start('b','otro');
  await event(1,'APPROVED','tx',null,null,'b');
});
test('un aviso tardío congela un intento cerrado aunque no haya otra aprobación', async () => {
  await start();
  await event(1,'DECLINED');
  await event(2,'APPROVED','tarde',null,'CONFLICT');
  await assert.rejects(start('b'), /otro intento/);
  await assert.rejects(db.exec(edit), /protegido/);
  assert.equal((await current()).estado,'DECLINED');
});
test('la marca de descuento no puede volver a falso tras una aprobación', async () => {
  await start();
  await event(1,'APPROVED','tx');
  await db.exec(approve);
  await db.exec("update ventas_realizadas set stock_descontado=true where referencia_pedido='pedido'");
  await assert.rejects(db.exec("update ventas_realizadas set stock_descontado=false where referencia_pedido='pedido'"), /inventario/);
});

test('fase 3 protege la aprobación manual y solo aplica el intento real verificado una vez', async () => {
  const migration = folder => readFileSync(join(__dirname, '../../scripts/sql', folder, '2026-12-16-aprobacion-pagos.sql'), 'utf8');
  await db.exec('reset role');
  await db.exec(migration(''));
  const apply = id => row('select aprobar_venta_pago($1) as result', [id]);
  for (const role of ['anon','authenticated']) {
    await db.exec('set role ' + role);
    await assert.rejects(apply('a'), /permission denied/);
  }
  await db.exec('set role service_role');
  await start();
  await assert.rejects(apply('a'), /no apto/);
  await event(1,'DECLINED','tx');
  await assert.rejects(db.exec(approve), /manual/);
  await start('b');
  await event(1,'APPROVED','tx2',null,null,'b');
  await assert.rejects(db.exec(approve), /manual/);
  await assert.rejects(apply('a'), /no apto/);
  const { result } = await apply('b');
  assert.equal(result.primera,true);
  assert.equal(result.descontado,false);
  assert.equal((await apply('b')).result.primera,false);
  await event(2,'APPROVED','tx3',null,'TRANSACTION','b');
  await assert.rejects(apply('b'), /no apto/);
  await start('c','otro',7500,'test');
  await event(1,'APPROVED','tx4',null,null,'c');
  await assert.rejects(apply('c'), /no apto/);
  await db.exec('reset role');
  await assert.rejects(db.exec(migration('rollback')), /Conservar/);
  await db.exec('rollback; truncate eventos_pago,transacciones_pago; delete from ventas_realizadas where referencia_pedido is not null');
  await db.exec(migration('rollback'));
});

// Muestra opcional de almacenamiento. Usa inserciones masivas sobre datos ficticios en memoria.
if (process.env.MEDIR_HISTORIAL === '1') test('tamaño de 10.000 intentos y 40.000 eventos con índices', async t => {
  await db.exec(`reset role;
    insert into ventas_realizadas(referencia_pedido,monto_total)
      select 'SOFT-' || gen_random_uuid(),7500 from generate_series(1,10000);
    insert into transacciones_pago(referencia_pedido,referencia_intento,proveedor,comercio,ambiente,metodo,
      monto_cop,id_externo,estado,version)
      select referencia_pedido,gen_random_uuid()::text,'demo','12345678','live','PSE',7500,
        gen_random_uuid()::text,'APPROVED',4 from ventas_realizadas where referencia_pedido like 'SOFT-%';
    insert into eventos_pago(intento_id,version,estado_observado,id_externo,motivo_pendiente)
      select id,n,(array['CREATED','ACTION_REQUIRED','PENDING','APPROVED'])[n],
        case when n>1 then id_externo end,case when n=3 then 'PROCESSING' end
      from transacciones_pago cross join generate_series(1,4) n;`);
  t.diagnostic(JSON.stringify(await row(`select pg_total_relation_size('transacciones_pago')::int intentos,
    pg_total_relation_size('eventos_pago')::int eventos,pg_relation_size('ventas_referencia_pedido')::int indice,
    sum(pg_column_size(referencia_pedido))::int referencias from ventas_realizadas where referencia_pedido like 'SOFT-%'`)));
});
