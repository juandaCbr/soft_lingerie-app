// Fases 7.2 a 7.5 y saludo. PostgreSQL 17 temporal para catálogo, despacho, rastreo y cola simulada. Solo localhost y datos ficticios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createServer } from 'node:net';


const bin = name => join('C:/Program Files/PostgreSQL/17/bin', name + '.exe');
const host = '127.0.0.1';
async function freePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => socket.once('error', reject).listen(0, host, resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return String(port);
}

test('PostgreSQL temporal: transportadoras', async () => {
  const port = await freePort();
  const base = realpathSync(tmpdir());
  const root = mkdtempSync(join(base, 'soft-envios-'));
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
        '-U', 'correo', '-d', 'postgres', '-f', '-'], { ...options,
        env: { ...env, PGAPPNAME: name, PGPASSWORD: password, PGCLIENTENCODING: 'UTF8' } },
      (error, stdout, stderr) => error ? reject(new Error(stderr || 'Falló psql')) : resolve(stdout.trim()));
      child.stdin.on('error', () => {});
      child.stdin.end(sql + '\n');
    });
  }
  let starting = false;
  try {
    writeFileSync(secret, password + '\n', { flag: 'wx' });
    execFileSync(bin('initdb'), ['-D', data, '-U', 'correo', '-A', 'scram-sha-256',
      '--pwfile=' + secret, '--no-locale', '-E', 'UTF8'], options);
    writeFileSync(secret, '');
    starting = true;
    ctl('start', '-l', join(root, 'server.log'), '-o', '-h ' + host + ' -p ' + port);

    const read = name => readFileSync('scripts/sql/2026-12-19-' + name + '.sql','utf8')
    const up = read('transportadoras.up')
    const down = read('transportadoras.down')
    const previous = readFileSync('scripts/sql/2026-12-18-pendientes.sql','utf8')
    const protect = previous.slice(previous.indexOf('create or replace function'), previous.indexOf('create or replace function public.limpiar'))
    await query(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create table productos(id int,stock int); insert into productos values(1,10);
      create table producto_tallas(producto_id int,talla_id int,stock_talla int);
      insert into producto_tallas values (1,1,10);
      create table transacciones_pago(referencia_pedido text,en_revision boolean,estado text,ambiente text);
      create table ventas_realizadas(id int primary key, referencia_pedido text, estado_pago text,
        estado_logistico text, ciudad text, empresa_envio text, numero_guia text, stock_descontado boolean,
        referencia_wompi text, email_cliente text default 'demo@example.org',detalle_compra jsonb,
        monto_total numeric default 100, direccion_envio text, nombre_cliente text);
      insert into ventas_realizadas
        select n,n::text,case when n<=119 then 'APROBADO' else 'PENDIENTE' end,
          case when n<=23 or n between 31 and 79 then 'ENTREGADO' when n<=119 then 'ENVIADO' else 'PREPARANDO' end,
          case when n<=30 or n between 120 and 131 then 'Valledupar' else 'Bogotá' end,
          case when n<=30 then 'Domicilio Local' else 'Interrapidisimo' end,
          case when n<=30 then 'DOMICILIO-0001' when n<=119 then 'DEMO' end,n<=119
        from generate_series(1,163) n;
      insert into transacciones_pago select referencia_pedido,false,'APPROVED','live' from ventas_realizadas where id<=119;
      ${protect}
      create trigger proteger_pedido_pago before update on ventas_realizadas for each row execute function proteger_pedido_pago();
      create table notificaciones_cola(venta int,tipo text,datos jsonb);
      create function encolar_notificacion(int,text,text,jsonb) returns void language sql as
        'insert into public.notificaciones_cola values ($1,$2,$4)';
      ${read('eventos-correo')}
    `)
    const protection = "select prosrc from pg_proc where proname='proteger_pedido_pago'"
    const before = await query(protection)
    await query("alter table ventas_realizadas alter empresa_envio set default 'Interrapidisimo'")
    await assert.rejects(query(up),/predeterminado/)
    await query("alter table ventas_realizadas alter empresa_envio drop default")
    for (const change of ["empresa_envio='Otro'", "numero_guia=null", "ciudad='Valledupar'"]) {
      await assert.rejects(query('begin; delete from transacciones_pago where referencia_pedido=\'31\'; update ventas_realizadas set '+change+' where id=31; '+up),/conciliar/)
    }
    assert.equal(await query(protection),before)
    // Simular otra sesión con un despacho abierto. La migración debe salir sin cambios.
    const writer = query('begin; lock table ventas_realizadas in row exclusive mode; select pg_sleep(1); rollback;', 'despacho')
    for (let i=0; i<12; i++) {
      if (await query("select count(*) from pg_stat_activity where application_name='despacho' and wait_event='PgSleep'")==='1') break
    }
    await assert.rejects(query(up.replace("'5s'","'50ms'")),/lock timeout|bloqueo/i)
    await writer
    await query(up)
    // La base mínima carece del disparador de aprobación y del índice real de correo.
    assert.equal(await query(read('verificar-transportadoras')), '163|30|89|44|0|t|t|t|f|t|f')
    assert.equal(await query('select count(*) filter(where transportadora_id=0), count(*) filter(where transportadora_id>0),count(*) filter(where transportadora_id is null) from ventas_realizadas'),'30|89|44')
    assert.equal(await query('select count(*) from notificaciones_cola'),'0')
    const eventSource = "select prosrc from pg_proc where proname='encolar_eventos_venta'"
    const previousEvents = await query(eventSource)
    await assert.rejects(query(read('rastreo-correo.up')), /Revisar versión/)
    await query("create unique index notificaciones_evento on notificaciones_cola(venta,tipo)")
    await query(read('rastreo-correo.up'))
    assert.equal(await query(read('verificar-rastreo-correo')),'t|t|t|t|t|t')
    assert.equal(await query('select count(*) from notificaciones_cola'),'0')
    await assert.rejects(query(read('rastreo-correo.up')), /Revisar versión/)
    await query(read('saludo-correo.up'))
    assert.equal(await query(read('verificar-saludo-correo')), 't|t|t')
    await assert.rejects(query(read('saludo-correo.up')), /Revisar versión/)
    await assert.rejects(query(down),/posteriores/)
    for (const role of ['anon','authenticated']) {
      assert.equal(await query('set role '+role+'; select url_rastreo_transportadora(0) is null, url_rastreo_transportadora(-1) is null'),'t|t')
    }
    await assert.rejects(query('update ventas_realizadas set monto_total=9 where id=31'),/protegido/)
    for (const role of ['anon','authenticated']) {
      await assert.rejects(query('set role '+role+'; select * from transportadoras'),/permission denied|permiso denegado/i)
    }
    await assert.rejects(query("update transportadoras set activa=false where id=0"))
    await assert.rejects(query("delete from transportadoras where id=0"),/permanente/)
    await assert.rejects(query("update transportadoras set url_rastreo='http://example.org'"))
    await assert.rejects(query("delete from transportadoras where nombre='Interrapidisimo'"),/foreign key|foránea/i)
    await query("set role service_role; insert into transportadoras(nombre) values ('Demo')")
    await assert.rejects(query(down),/posteriores/)
    await query("delete from transportadoras where nombre='Demo'")
    await assert.rejects(query("begin; update transportadoras set activa=false where nombre='Envía'; insert into ventas_realizadas(id,estado_pago,estado_logistico,ciudad,empresa_envio,numero_guia) values (166,'APROBADO','ENVIADO','Bogotá','Envía','ABC')"),/incompatible/)
    await query("insert into ventas_realizadas(id,referencia_pedido,estado_pago,estado_logistico,ciudad,nombre_cliente) values (164,'164','APROBADO','PREPARANDO','Bogotá','Emerson Demo'),(165,'165','APROBADO','PREPARANDO','Valledupar',null)")
    const ship = "update ventas_realizadas set estado_logistico='ENVIADO',"
    await assert.rejects(query(ship+"empresa_envio='Otro',numero_guia='ABC' where id=164"),/incompatible/)
    await assert.rejects(query(ship+"transportadora_id=0,numero_guia='DOMICILIO-1' where id=164"),/incompatible/)
    await assert.rejects(query(ship+"transportadora_id=(select id from transportadoras where nombre='Envía'),numero_guia='ABC' where id=165"),/incompatible/)
    // Dos confirmaciones del mismo pedido deben producir un solo despacho y un solo evento.
    const dispatch = ship + `transportadora_id=(select id from transportadoras where nombre='Envía'),
      empresa_envio='Nombre anterior',numero_guia='ABC' where id=164 and estado_pago='APROBADO'
      and transportadora_id is null and numero_guia is null
      and (estado_logistico='PREPARANDO' or estado_logistico is null) returning id`
    assert.deepEqual((await Promise.all([query(dispatch),query(dispatch)])).sort(),['','164'])
    assert.equal(await query("select count(*) from notificaciones_cola where venta=164 and tipo='DESPACHO_NACIONAL'"),'1')
    await query(ship+"transportadora_id=0,numero_guia='DOMICILIO-0002' where id=165")
    assert.equal(await query("select datos=jsonb_build_object('referencia','165') from notificaciones_cola where venta=165 and tipo='DESPACHO_LOCAL'"),'t')
    assert.equal(await query("select datos=jsonb_build_object('referencia','164','cliente','Emerson Demo','transportadora','Envía','guia','ABC','url_rastreo','https://envia.co/') from notificaciones_cola where venta=164"),'t')
    const carrier = await query("select transportadora_id from ventas_realizadas where id=164")
    assert.match(carrier,/^\d+$/)
    assert.equal(await query(`
      begin;
      update transportadoras set activa=false,url_rastreo='https://example.org/nuevo' where id=${carrier};
      set local role anon;
      select url_rastreo_transportadora(${carrier});
      reset role;
      select datos->>'url_rastreo' from notificaciones_cola where venta=164;
      rollback;
    `).then(value=>value.replaceAll('\r','')),'https://example.org/nuevo\nhttps://envia.co/')
    assert.equal(await query(`
      begin;
      update transportadoras set url_rastreo=null where id=${carrier};
      insert into ventas_realizadas(id,referencia_pedido,estado_pago,estado_logistico,ciudad)
        values (166,'166','APROBADO','PREPARANDO','Bogotá');
      update ventas_realizadas set estado_logistico='ENVIADO',transportadora_id=${carrier},numero_guia='ABC' where id=166;
      select not (datos ? 'url_rastreo') from notificaciones_cola where venta=166;
      rollback;
    `),'t')
    assert.equal(await query("select nombre from ventas_realizadas join transportadoras t on t.id=transportadora_id where ventas_realizadas.id=164"),'Envía')
    assert.equal(await query("select empresa_envio from ventas_realizadas where id=165"),'Domicilio Local')
    // Ejercitar los permisos reales del rol de servidor y revertir la edición antes de probar el SQL inverso.
    await assert.rejects(query("set role service_role; insert into transportadoras(nombre) values ('INTERRapidISIMO')"),/transportadoras_nombre/)
    await assert.rejects(query("set role service_role; delete from transportadoras where nombre='Envía'"),/permission denied|permiso denegado/i)
    assert.equal(await query(`
      begin;
      set local role service_role;
      update transportadoras set activa=false where nombre='Envía';
      reset role;
      update ventas_realizadas set estado_logistico='ENTREGADO' where id=164;
      select v.empresa_envio,t.activa,v.estado_logistico from ventas_realizadas v
        join transportadoras t on v.transportadora_id=t.id where v.id=164;
      rollback;
    `),'Envía|f|ENTREGADO')
    assert.equal(await query("select count(*) from notificaciones_cola"),'2')
    await query(read('saludo-correo.down'))
    await query(read('rastreo-correo.down'))
    assert.equal(await query(eventSource),previousEvents)
    assert.equal(await query("select datos->>'url_rastreo' from notificaciones_cola where venta=164"),'https://envia.co/')
    await query(down)
    assert.equal(await query(protection),before)
    assert.equal(await query("select count(*) from notificaciones_cola"),'2')
    assert.equal(await query("select column_default is null from information_schema.columns where table_name='ventas_realizadas' and column_name='empresa_envio'"),'t')
  } finally {
    if (starting) ctl('stop', '-m', 'fast');
    // Solo retirar el directorio único de esta ejecución una vez detenido el servidor.
    assert.equal(dirname(realpathSync(root)), base);
    assert.ok(root.startsWith(join(base, 'soft-envios-')));
    rmSync(root, { recursive: true, maxRetries: 3 });
  }
});
