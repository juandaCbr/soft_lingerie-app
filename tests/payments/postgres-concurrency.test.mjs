// Conciliación DaviPay. Probar SC1, inventario y cola en PostgreSQL 17 temporal. Sin SMTP ni datos reales.
import { verificarConciliacion } from './conciliacion.mjs';
import { verifyMailEvents } from '../notifications/events.mjs';
// SC1. Comprobar que dos pedidos distintos no pueden consumir la misma autorización real. Solo SQL temporal.
// SC1. Verificar reservas, permisos y calendario de la cola en PostgreSQL temporal. Sin datos externos.
// SC1. Ensayar también la instalación Supabase UUID en otra base del clúster temporal de psql.
// SC1. Probar el método alojado en PostgreSQL temporal con identificadores ficticios. Sin red externa.
// Fase 14.7. Prueba opcional con Edge y SDK temporal. Solo clúster local, esbuild y psql sin red externa.
import { build } from 'esbuild';
// Fase 14. Verifica el borrado condicional frente a una aprobación en otra sesión del clúster temporal.
/**
 * Fase 13. Prueba RPC en sesiones PostgreSQL 17 independientes sobre un clúster desechable.
 * Solo Windows, localhost y datos sintéticos. No heredar PGHOST, PGDATA ni credenciales externas.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

const bin = name => join('C:/Program Files/PostgreSQL/17/bin', name + '.exe');
const host = '127.0.0.1';
async function freePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => socket.once('error', reject).listen(0, host, resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return String(port);
}

test('PostgreSQL temporal: concurrencia, permisos y recuperación', async t => {
  const port = await freePort();
  const base = realpathSync(tmpdir());
  const root = mkdtempSync(join(base, 'soft-pg13-'));
  const data = join(root, 'data');
  const password = randomBytes(32).toString('hex');
  const secret = join(root, 'init.pw');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^PG/i.test(k)));
  const options = { env, windowsHide: true, encoding: 'utf8', timeout: 30000 };
  // En Windows el servidor hereda las tuberías de pg_ctl. Su registro ya va a un archivo propio.
  const ctl = (...args) => execFileSync(bin('pg_ctl'), ['-D', data, '-w', '-t', '20', ...args],
    { ...options, stdio: 'ignore' });
  function query(sql, name = 'observer') {
    return new Promise((resolve, reject) => {
      const child = execFile(bin('psql'), ['-XqAt', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', port,
        '-U', 'phase13', '-d', 'postgres', '-f', '-'], { ...options,
        env: { ...env, PGAPPNAME: name, PGPASSWORD: password, PGCLIENTENCODING: 'UTF8' } },
      (error, stdout, stderr) => error ? reject(new Error(stderr || 'Falló psql')) : resolve(stdout.trim()));
      child.stdin.on('error', () => {});
      child.stdin.end(sql + '\n');
    });
  }
  // Mantener abierta la primera transacción hasta observar el bloqueo real de la segunda.
  async function race(first, second) {
    const lock = execFile(bin('psql'), ['-XqAt', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', port,
      '-U', 'phase13', '-d', 'postgres', '-f', '-'], { ...options,
      env: { ...env, PGPASSWORD: password, PGAPPNAME: 'holder', PGCLIENTENCODING: 'UTF8' } });
    let output = '';
    lock.stdout.on('data', chunk => { output += chunk; });
    lock.stderr.on('data', chunk => { output += chunk; });
    const done = new Promise(resolve => lock.on('close', resolve));
    lock.stdin.write('begin; set role service_role; ' + first + ';\n');
    async function waitFor(condition) {
      for (let i = 0; i < 40; i++) {
        if (await query('select exists(select from pg_stat_activity where ' + condition + ')') === 't') return;
        await delay(50);
      }
      assert.fail('No se observó el bloqueo esperado: ' + output);
    }
    let result;
    try {
      await waitFor("application_name='holder' and state='idle in transaction'");
      result = query('set role service_role; ' + second, 'waiter').catch(error => error);
      await waitFor("application_name='waiter' and cardinality(pg_blocking_pids(pid))>0");
    } finally {
      lock.stdin.end('commit;\n');
      assert.equal(await done, 0, output);
    }
    return [output.trim(), await result];
  }

  let starting = false;
  try {
    writeFileSync(secret, password + '\n', { flag: 'wx' });
    execFileSync(bin('initdb'), ['-D', data, '-U', 'phase13', '-A', 'scram-sha-256',
      '--pwfile=' + secret, '--no-locale', '-E', 'UTF8'], options);
    writeFileSync(secret, '');
    starting = true;
    ctl('start', '-l', join(root, 'server.log'), '-o', '-h ' + host + ' -p ' + port);
    await query(`create role anon; create role authenticated; create role service_role bypassrls;
      create table productos(id integer primary key, stock integer);
      create table producto_tallas(producto_id integer, talla_id integer, stock_talla integer, primary key(producto_id,talla_id));
      create table ventas_realizadas(id integer primary key, monto_total numeric, estado_pago text default 'PENDIENTE',
        stock_descontado boolean default false, detalle_compra jsonb);
      grant select,update on ventas_realizadas to service_role;`);
    for (const file of ['fixtures/descontar-stock-pedido-original.sql','sql/2026-12-04-stock-venta-atomico.sql',
      'sql/2026-12-15-historial-pagos.sql','sql/2026-12-16-aprobacion-pagos.sql']) {
      await query(readFileSync(join('scripts', file), 'utf8'));
    }
    const migration = readFileSync('scripts/sql/2026-12-16-inicio-pago-verificado.sql', 'utf8');
    const rollback = readFileSync('scripts/sql/rollback/2026-12-16-inicio-pago-verificado.sql', 'utf8');
    await query(`alter table ventas_realizadas add column email_cliente text, add column nombre_cliente text,
      add column telefono_cliente text, add column documento_cliente text, add column direccion_envio text,
      add column ciudad text default 'Valledupar';`);
    await t.test('la reversión sin uso restablece el permiso anterior', async () => {
      await query(migration);
      await query(rollback);
      assert.equal(await query("select has_function_privilege('service_role','iniciar_intento_pago(text,text,text,text,text,text,numeric)','execute')"), 't');
    });
    await query(`insert into productos values (1,3); insert into producto_tallas values (1,1,3);
      insert into ventas_realizadas(id,referencia_pedido,monto_total,detalle_compra)
      select i,'p'||i,7500,'[{"id":1,"talla_id":1,"quantity":2}]'::jsonb from generate_series(1,5) i;`);
    // 'live' es una etiqueta sintética para probar la RPC de aprobación en la base aislada.
    const start = (n,id) => "select iniciar_intento_pago('p"+n+"','"+id+"','demo','demo','live','PSE',7500)";
    const event = id => "select registrar_evento_pago('"+id+"',1,'APPROVED','tx-"+id+"',null,null)";
    const approve = "select aprobar_venta_pago('a')->>'primera'";
    const stock = "select descontar_stock_venta('1')->>'duplicado'";
    const snapshot = "select stock,stock_talla,estado_pago,stock_descontado from productos,producto_tallas,ventas_realizadas v where v.id=1";
    await t.test('solo el servidor puede iniciar y aprobar', async () => {
      for (const role of ['anon','authenticated']) for (const sql of [start(1,'x'),approve,stock]) {
        await assert.rejects(query('set role '+role+'; '+sql), /permission denied/);
      }
    });
    await t.test('dos inicios concurrentes dejan un solo intento', async () => {
      const [, second] = await race(start(1,'a'), start(1,'b'));
      assert.match(second.message, /otro intento/);
      assert.equal(await query('select count(*) from transacciones_pago'), '1');
    });
    await t.test('dos avisos con igual versión no duplican el evento', async () => {
      const [, second] = await race(event('a'), event('a'));
      assert.match(second.message, /desactualizada/);
      assert.equal(await query('select count(*) from eventos_pago'), '2');
    });
    await t.test('solo una sesión realiza la primera aprobación', async () => {
      assert.deepEqual(await race(approve, approve), ['true','false']);
      assert.equal(await query(snapshot), '3|3|APROBADO|f');
    });
    await t.test('dos recuperaciones descuentan una sola vez', async () => {
      const [, second] = await race(stock, stock);
      assert.equal(second, 'true');
      assert.equal(await query(snapshot), '1|1|APROBADO|t');
    });
    await t.test('falta de stock conserva la venta y permite recuperación tras reposición', async () => {
      await query("set role service_role; "+start(2,'c')+'; '+event('c')+"; select aprobar_venta_pago('c')");
      const retry = "set role service_role; select descontar_stock_venta('2')";
      await assert.rejects(query(retry), /Stock insuficiente/);
      assert.equal(await query(snapshot.replace('v.id=1','v.id=2')), '1|1|APROBADO|f');
      await query('update productos set stock=2; update producto_tallas set stock_talla=2');
      await query(retry);
      assert.equal(await query(snapshot.replace('v.id=1','v.id=2')), '0|0|APROBADO|t');
    });
    await t.test('iniciar un intento impide una aprobación manual simultánea', async () => {
      const [, second] = await race(start(3,'d'), "update ventas_realizadas set estado_pago='APROBADO' where id=3");
      assert.match(second.message, /manual|confirmar/);
      assert.equal(await query("select estado_pago from ventas_realizadas where id=3"), 'PENDIENTE');
    });
    await t.test('un cambio de importe invalida el inicio que esperaba el bloqueo', async () => {
      const [, result] = await race('update ventas_realizadas set monto_total=9000 where id=4', start(4,'e'));
      assert.match(result.message, /importe/);
      assert.equal(await query("select count(*) from transacciones_pago where referencia_pedido='p4'"), '0');
    });
    await t.test('comparar el detalle bajo bloqueo detecta una sustitución del mismo importe', async context => {
      const change = `update ventas_realizadas set detalle_compra='[{"id":2,"talla_id":1,"quantity":2}]'`;
      // Diagnóstico del contrato anterior. El resultado de esta llamada no habilita ningún envío.
      const [, unguarded] = await race(change + ' where id=4', start(4,'f').replace('7500','9000'));
      if (!(unguarded instanceof Error)) context.diagnostic('La RPC actual admite el cambio de artículos a igual importe.');
      // Probar la precondición propuesta dentro de la misma transacción, sin cambiar la RPC real.
      const guarded = `begin;
        select iniciar_intento_pago('p5','g','demo','demo','live','PSE',7500)
        from (select detalle_compra from ventas_realizadas where id=5 for update) locked
        where detalle_compra='[{"id":1,"talla_id":1,"quantity":2}]'::jsonb;
        commit;`;
      const [, result] = await race(change + ' where id=5', guarded);
      assert.equal(result, '');
      assert.equal(await query("select count(*) from transacciones_pago where referencia_pedido='p5'"), '0');
    });
    await t.test('el borrado pendiente espera la aprobación y conserva la venta pagada', async () => {
      await query("grant delete on ventas_realizadas to service_role; insert into ventas_realizadas(id,monto_total) values (6,7500)");
      const [, removed] = await race("update ventas_realizadas set estado_pago='APROBADO' where id=6",
        "delete from ventas_realizadas where id=6 and estado_pago='PENDIENTE' returning id");
      assert.equal(removed, '');
      assert.equal(await query('select estado_pago from ventas_realizadas where id=6'), 'APROBADO');
    });
    await query(migration);
    const version = () => query("select to_jsonb(v)-'referencia_pedido'-'stock_descontado' from ventas_realizadas v where id=5");
    const verified = (value, id = 'h') =>
      `select iniciar_intento_pago_verificado('p5','${id}','demo','demo','live','PSE',7500,${value})`;
    await t.test('la ruta anterior queda cerrada y solo el servidor accede a la nueva', async () => {
      await assert.rejects(query('set role service_role; '+start(5,'x')), /permission denied/);
      for (const role of ['anon','authenticated']) {
        await assert.rejects(query('set role '+role+'; '+verified('null')), /permission denied/);
      }
      for (const value of ['null', "'{}'", "'null'"]) {
        await assert.rejects(query('set role service_role; '+verified(value)), /Pedido modificado/);
      }
    });
    await t.test('la RPC verificada rechaza cambios de artículos y dirección tras la lectura firmada', async () => {
      for (const edit of [`detalle_compra='[{"id":3,"talla_id":1,"quantity":2}]'`, "direccion_envio='Dirección de prueba'"]) {
        const previous = await version();
        const [, result] = await race('update ventas_realizadas set '+edit+' where id=5', verified("'"+previous+"'"));
        assert.match(result.message, /Pedido modificado/);
        assert.equal(await query("select count(*) from transacciones_pago where referencia_pedido='p5'"), '0');
      }
    });
    await t.test('la versión vigente conserva la exclusión de intentos y bloquea la reversión con historial', async () => {
      const value = "'"+await version()+"'";
      const [first, second] = await race(verified(value), verified(value,'i'));
      assert.ok(Number(first) > 0);
      assert.match(second.message, /otro intento/);
      await assert.rejects(query(rollback), /preservar/);
      assert.equal(await query("select count(*) from transacciones_pago where referencia_pedido='p5'"), '1');
    });
    await t.test('SC1 dos aperturas alojadas dejan una factura y una aprobación idempotente', async () => {
      await query('alter table ventas_realizadas add column referencia_wompi text');
      await query(readFileSync('scripts/sql/2026-12-17-smart-checkout.sql','utf8'));
      await query("insert into ventas_realizadas(id,referencia_pedido,monto_total) values(7,'smart',7500)");
      const row = await query("select to_jsonb(v)-array['referencia_pedido','stock_descontado','referencia_wompi'] from ventas_realizadas v where id=7");
      const open = id => `select iniciar_intento_pago_verificado('smart','${id}','davipay-smart','demo','live','HOSTED',7500,'${row}')`;
      const [,other] = await race(open('sc1'),open('sc2'));
      assert.match(other.message,/otro intento/);
      await query("set role service_role; "+event('sc1'));
      const apply = "select aprobar_venta_pago('sc1')->>'primera'";
      assert.deepEqual(await race(apply,apply),['true','false']);
    });
    await t.test('SC1 una sola factura incluso entre pedidos distintos y después de un rechazo',async()=>{
      await query("insert into ventas_realizadas(id,referencia_pedido,monto_total) values(8001,'u1',7500),(8002,'u2',7500)");
      const row = await query("select to_jsonb(v)-array['referencia_pedido','stock_descontado','referencia_wompi'] from ventas_realizadas v where id=8001");
      const open = (id,n) => "select iniciar_intento_pago_verificado('u"+n+"','pilot','davipay-smart','demo','live','HOSTED',7500,'"+row.replace('8001',String(id))+"')";
      const [,other] = await race(open(8001,1),open(8002,2));
      assert.match(other.message,/duplicate key/);
      await query("set role service_role; select registrar_evento_pago('pilot',1,'DECLINED','tx-pilot',null,null)");
      await assert.rejects(query('set role service_role; '+open(8002,2)),/duplicate key/);
    });
    const worker = join(root, 'card.cjs');
    await build({ entryPoints:['tests/payments/postgres-card-worker.mjs'], platform:'node',
      bundle:true, outfile:worker, plugins:[{ name:'server-test', setup(builder) {
        builder.onResolve({filter:/^server-only$/}, () => ({path:'server-only', namespace:'local'}));
        builder.onLoad({filter:/.*/, namespace:'local'}, () => ({contents:''}));
      } }] });
    function launch(mode, ref, input) {
      return new Promise((resolve, reject) => {
        const child = execFile(process.execPath,[worker, mode, ref], { ...options, env:{
          SystemRoot:process.env.SystemRoot, PGPORT:port, PGPASSWORD:password, PGCLIENTENCODING:'UTF8',
          NODE_ENV:'test', DAVIPAY_PAYMENT_MODE:'simulation', CHECKOUT_SESSION_SECRET:password,
        } }, (error,out,err) => {
          if (error) return reject(new Error(error.code === 42 ? 'Caída simulada' : err || error.message));
          try { resolve(JSON.parse(out)); } catch (failure) { reject(failure); }
        });
        if (input) child.stdin.end(JSON.stringify(input));
      });
    }
    // Dejar existencias disponibles para detectar cualquier descuento indebido.
    await query('update productos set stock=5; update producto_tallas set stock_talla=5');
    if (process.env.TEST_CARD_BROWSER === '1') {
      await t.test('14.7 formulario, cookie HttpOnly, reserva y recuperación tras recarga', async () => {
        const { checkCardSdk } = await import('./preview/sdk-check.mjs');
        const reference = 'SOFT-1796396400000-browser';
        await query(`insert into ventas_realizadas(id,referencia_pedido,monto_total,detalle_compra)
          values (9,'${reference}',7500,'[{"id":1,"talla_id":1,"quantity":1}]')`);
        const session = (await launch('session',reference)).result;
        let sends = 0;
        let attempt;
        await checkCardSdk({reference, session, async submit(input) {
          const post = data => launch('browser',reference,data);
          await assert.rejects(post({...input,cookie:''}), /Pedido no autorizado/);
          await assert.rejects(post({...input,body:{...input.body,amount:1}}), /Solicitud de tarjeta inválida/);
          const first = await post(input);
          const replay = await post(input);
          sends = first.sends + replay.sends;
          attempt = first.result.attemptReference;
          assert.equal(replay.result.attemptReference,attempt);
          assert.equal(replay.sends,0);
          return first.result;
        }});
        assert.equal(sends,1);
        const snapshot = `select referencia_intento,estado,version from transacciones_pago
          where referencia_pedido='${reference}'`;
        assert.equal(await query(snapshot),attempt+'|PENDING|2');
        assert.deepEqual(await launch('recover','903'), {result:['RECORDED'],sends:0});
        assert.equal(await query(snapshot),attempt+'|APPROVED|3');
        assert.equal(await query(`select estado_pago,stock_descontado,stock_talla
          from ventas_realizadas,producto_tallas where referencia_pedido='${reference}'`),'PENDIENTE|f|5');
        assert.equal(await query(`select count(*) from eventos_pago e join transacciones_pago t on t.id=e.intento_id
          where t.referencia_pedido='${reference}' and (row_to_json(e)::text || row_to_json(t)::text)
          ~ 'sim_result|4242424242424242|test@example.com|soft_checkout_'`),'0');
      });
    }
    for (const [i,mode] of ['parallel','timeout','crash','lost'].entries()) {
      await t.test('14.6 reserva y recuperación en procesos distintos: '+mode, async () => {
        const ref = 'SOFT-1796396400000-'+mode;
        await query(`insert into ventas_realizadas(id,referencia_pedido,monto_total,detalle_compra)
          values (${10+i},'${ref}',7500,'[{"id":1,"talla_id":1,"quantity":1}]')`);
        const check = `select estado,coalesce(motivo_pendiente,'-'),version from transacciones_pago
          where referencia_pedido='${ref}'`;
        if (mode === 'parallel') {
          const [a,b] = await Promise.all([launch(mode,ref), launch(mode,ref)]);
          assert.equal(a.sends+b.sends,1);
          assert.equal(a.result.attemptReference,b.result.attemptReference);
          assert.equal(await query(check),'PENDING|PROCESSING|2');
        } else if (mode === 'timeout') {
          assert.equal((await launch(mode,ref)).sends,1);
          assert.equal(await query(check),'PENDING|VERIFICATION_REQUIRED|2');
        } else {
          if (mode === 'crash') await assert.rejects(launch(mode,ref), /Caída simulada/);
          else assert.deepEqual(await launch(mode,ref),{result:'UNKNOWN',sends:0});
          assert.equal(await query(check),'CREATED|-|1');
        }
        assert.equal((await launch('retry',ref)).sends,0);
        if (mode === 'lost') {
          // La reserva se confirmó pero no hubo envío. Nunca inventar una aprobación.
          assert.deepEqual(await launch('recover','unknown'),{result:['RETRY'],sends:0});
          assert.equal(await query(check),'CREATED|-|1');
          assert.equal((await launch('retry',ref)).sends,0);
        } else {
          assert.deepEqual(await launch('recover',String(910+i)),{result:['RECORDED'],sends:0});
          assert.deepEqual(await launch('recover','999'),{result:[],sends:0});
          assert.equal(await query(check),'APPROVED|-|'+(i<2 ? 3 : 2));
          await assert.rejects(launch('retry',ref), /Reserva sin confirmar/);
        }
        assert.equal(await query(`select count(*),bool_or(stock_descontado),min(estado_pago)
          from ventas_realizadas where referencia_pedido='${ref}'`),'1|f|PENDIENTE');
        assert.equal(await query('select stock,stock_talla from productos,producto_tallas'),'5|5');
      });
    }
    await t.test('SC1 UUID: reversión, historial, RLS y descuento único', async () => {
      await query('create database smart_uuid');
      const run = sql => query('\\connect smart_uuid\n' + sql);
      const install = readFileSync('scripts/sql/instalacion/SC1-supabase.sql', 'utf8');
      await run( `
        create schema auth;
        create function auth.uid() returns uuid language sql as $$
          select current_setting('request.jwt.claim.sub',true)::uuid $$;
        grant usage on schema auth to anon, authenticated;
        create table perfiles(id uuid primary key, es_admin boolean);
        insert into perfiles values ('00000000-0000-0000-0000-000000000001',true);
        grant select on perfiles to anon, authenticated;
        create table productos(id integer primary key, stock integer);
        create table producto_tallas(producto_id integer, talla_id integer, stock_talla integer, primary key(producto_id,talla_id));
        create function recalcular_stock_producto(integer) returns void language sql as 'select 1';
        create table ventas_realizadas(id uuid primary key default gen_random_uuid(), fecha timestamptz not null default now(),
          ciudad text, estado_pago text, monto_total numeric, numero_guia text, email_cliente text, empresa_envio text,
          detalle_compra jsonb, nombre_cliente text, direccion_envio text, estado_logistico text, referencia_wompi text,
          stock_descontado boolean not null default false, telefono_cliente text, documento_cliente text);
        alter table ventas_realizadas enable row level security;
        create policy anterior on ventas_realizadas for all using(true) with check(true);
        grant select,insert,update,delete on ventas_realizadas to anon, authenticated, service_role;
        insert into ventas_realizadas(referencia_wompi,estado_pago) values ('historico','ENTREGADO');
        insert into productos values(1,3);
        insert into producto_tallas values(1,1,3);`);
      for (const file of ['fixtures/descontar-stock-pedido-original.sql','sql/2026-12-04-stock-venta-atomico.sql']) {
        await run(readFileSync(join('scripts',file),'utf8'));
      }
      const history = "select to_jsonb(v)-'referencia_pedido' from ventas_realizadas v where referencia_wompi='historico'";
      const before = await run(history);
      await assert.rejects(run(install.replace(/^commit;/m,'select 1/0;')), /division by zero/);
      assert.equal(await run("select to_regclass('transacciones_pago') is null"),'t');
      await run(install);
      await assert.rejects(run(install), /Historial existente/);
      for (const role of ['anon','authenticated']) {
        const prefix = 'set role '+role+'; ';
        await assert.rejects(run(prefix+'insert into ventas_realizadas default values'), /row-level security/);
        assert.equal(await run(prefix+"update ventas_realizadas set ciudad='x' returning id"),'');
        assert.equal(await run(prefix+'delete from ventas_realizadas returning id'),'');
      }
      const server = sql => run('set role service_role; '+sql);
      const uuid = await server(`insert into ventas_realizadas(referencia_pedido,estado_pago,monto_total,detalle_compra)
        values ('sc','PENDIENTE',7500,'[{"id":1,"talla_id":1,"quantity":2}]') returning id`);
      assert.equal(await run(`set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
        update ventas_realizadas set ciudad='Valledupar' where referencia_pedido='sc' returning id`),uuid);
      await server(`select iniciar_intento_pago_verificado('sc','a','davipay-smart','demo','live','HOSTED',7500,to_jsonb(v))
        from (select id,estado_pago,monto_total,email_cliente,nombre_cliente,telefono_cliente,documento_cliente,
          direccion_envio,ciudad,detalle_compra from ventas_realizadas where referencia_pedido='sc') v`);
      await server(event('a'));
      assert.equal(await server("select aprobar_venta_pago('a')->>'ventaId'"),uuid);
      const discount = "select descontar_stock_venta('"+uuid+"')->>'duplicado'";
      assert.equal(await server(discount),'false');
      assert.equal(await server(discount),'true');
      assert.equal(await run('select stock,stock_talla from productos,producto_tallas'),'1|1');
      assert.equal(await run(history),before);
    });
    await t.test('SC1 cola persistente: duplicados, caída, permisos, plazos y alerta', async () => {
      const run = sql => query('\\connect smart_uuid\n'+sql);
      const server = sql => run('set role service_role; '+sql);
      await run(readFileSync('scripts/sql/2026-12-17-cola-davipay.sql','utf8'));
      const enqueue = "select encolar_davipay('a','12345','tx-a',7500,'demo','live')";
      const claim = "select reservar_davipay('demo','live')";
      const due = () => run('update verificaciones_davipay set proxima=now()');
      const finish = (j,result) => server("select finalizar_davipay('"+j.id+"','"+j.lease+"','"+result+"',null)");
      for (const role of ['anon','authenticated']) for (const sql of [enqueue,claim,'select * from verificaciones_davipay']) {
        await assert.rejects(run('set role '+role+'; '+sql),/permission denied/);
      }
      assert.equal(await server(enqueue.replace('7500','7400')),'f');
      assert.deepEqual(await Promise.all([server(enqueue),server(enqueue)]),['t','t']);
      const schedule = 'select extract(epoch from proxima-inicio)::int from verificaciones_davipay';
      assert.equal(await server(schedule),'10');
      assert.equal(await server(claim),'');
      await due();
      assert.equal(await server(claim.replace('live','test')),'');
      const jobs = (await Promise.all([server(claim),server(claim)])).filter(Boolean);
      assert.equal(jobs.length,1);
      const stale = JSON.parse(jobs[0]);
      await run("update verificaciones_davipay set vence=now()-interval '1 second'");
      const first = JSON.parse(await server(claim));
      assert.notEqual(first.lease,stale.lease);
      assert.equal(await finish(stale,'resuelta'),'caducada');
      assert.equal(await finish(first,'reintentar'),'pendiente');
      for (const delay of [30,60,120]) {
        await server(enqueue);
        assert.equal(await server(schedule),String(delay));
        await due();
        const job = JSON.parse(await server(claim));
        assert.equal(job.alert,false);
        assert.equal(await finish(job,'reintentar'),delay===120?'revision':'pendiente');
      }
      const alert = JSON.parse(await server(claim));
      assert.equal(alert.alert,true);
      assert.equal(await finish(alert,'sin_aviso'),'revision');
      assert.equal(await server(claim),'');
      await due();
      assert.equal(await finish(JSON.parse(await server(claim)),'avisada'),'revision');
      await server(enqueue);
      await due();
      assert.equal(await finish(JSON.parse(await server(claim)),'resuelta'),'resuelta');
      await server(enqueue);
      assert.equal(await server("select estado,consultas,proxima is null from verificaciones_davipay"),'resuelta|1|t');
    });
    await t.test('Correos de pedidos: aprobación, despacho y entrega en la transacción de venta',
      () => verifyMailEvents(sql => query('\\connect smart_uuid\n' + sql), event));
    await t.test('Conciliación: permisos, versiones, identidad, concurrencia, efectos y reversión',
      () => verificarConciliacion(sql => query('\\connect smart_uuid\n' + sql)));
  } finally {
    if (starting) ctl('stop', '-m', 'fast');
    // Solo retirar el directorio único de esta ejecución una vez detenido el servidor.
    assert.equal(dirname(realpathSync(root)), base);
    assert.ok(root.startsWith(join(base, 'soft-pg13-')));
    rmSync(root, { recursive: true, maxRetries: 3 });
  }
});
