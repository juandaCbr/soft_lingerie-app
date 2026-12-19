// Fase 5. Verifica cola y administración en PostgreSQL 17 temporal. Solo datos ficticios y localhost.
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

test('PostgreSQL temporal: cola de correo', async () => {
  const port = await freePort();
  const base = realpathSync(tmpdir());
  const root = mkdtempSync(join(base, 'soft-mail-'));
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
    await query('create role anon; create role authenticated; create role service_role bypassrls; create table ventas_realizadas(id uuid primary key);');
    await query(readFileSync('scripts/sql/2026-12-18-notificaciones.sql','utf8'));
    await query(readFileSync('scripts/sql/2026-12-19-admin-correo.sql','utf8'));
    const server = sql => query('set role service_role; ' + sql);
    const reserve = 'select tipo_id from reservar_notificacion()';
    for (const role of ['anon','authenticated']) {
      for (const rpc of ['reintentar_correo(1)','reservar_prueba_correo(80)','consumo_correo()']) {
        await assert.rejects(query('set role '+role+'; select '+rpc), /permission denied/);
      }
      await assert.rejects(query('set role '+role+'; '+reserve), /permission denied/);
      await assert.rejects(query('set role '+role+'; select * from notificaciones_cola'), /permission denied/);
    }
    const [a,b] = (await query('insert into ventas_realizadas select gen_random_uuid() from generate_series(1,2) returning id')).split(/\r?\n/);
    const enqueue = (sale,type) => server(`select encolar_notificacion('${sale}','${type}','test@example.invalid','{}')`);
    const duplicates = await Promise.all([enqueue(a,'COMPRA_CONFIRMADA'),enqueue(a,'COMPRA_CONFIRMADA')]);
    assert.equal(duplicates.filter(Boolean).length,1);
    await enqueue(a,'DESPACHO_LOCAL');
    assert.equal(await enqueue(a,'DESPACHO_NACIONAL'),'');
    await enqueue(b,'PEDIDO_ENTREGADO');
    // Mantener la reserva sin confirmar mientras otra sesión reclama una venta distinta.
    const first = query('begin; set role service_role; '+reserve+'; select pg_sleep(3); commit;', 'reserva');
    for (let i=0; i<40; i++) {
      if (await query("select 1 from pg_stat_activity where application_name='reserva' and wait_event='PgSleep'")) break;
      await delay(30);
    }
    assert.equal(await server("set statement_timeout='1s'; "+reserve),'4');
    assert.equal(await first,'1');
    assert.equal(await server(reserve),'');
    const finish = (type,result,key='bloqueo_id') => server(`select finalizar_notificacion(id,${key},'${result}') from notificaciones_cola where tipo_id=${type}`);
    assert.equal(await finish(1,'ENVIADO','gen_random_uuid()'),'f');
    await query("update notificaciones_cola set bloqueado_hasta=now()-interval '1 second' where tipo_id=4");
    assert.equal(await finish(4,'ENVIADO'),'f');
    assert.equal(await server(reserve),'');
    assert.equal(await server('select estado from notificaciones_cola where tipo_id=4'),'REVISION');
    for (const minutes of [1,5,15,60]) {
      assert.equal(await finish(1,'TEMPORAL'),'t');
      assert.equal(await server("select round(extract(epoch from proximo_intento-now())/60) from notificaciones_cola where tipo_id=1"),String(minutes));
      assert.equal(await server(reserve),'');
      await query('update notificaciones_cola set proximo_intento=now() where tipo_id=1');
      assert.equal(await server(reserve),'1');
    }
    await finish(1,'TEMPORAL');
    assert.equal(await server('select estado from notificaciones_cola where tipo_id=1'),'FALLIDO');
    assert.equal(await server(reserve),'3');
    assert.equal(await finish(3,'ENVIADO'),'t');
    assert.equal(await server('select consumo_correo()'),'1');
    assert.equal(await server('select reservar_prueba_correo(1)'),'f');
    const slot = () => server('select reservar_prueba_correo(80)');
    assert.deepEqual((await Promise.all([slot(),slot()])).sort(),['f','t']);
    assert.equal(await server('select consumo_correo()'),'2');
    await query("update notificaciones_pruebas set reservada_en=now()-interval '25 hours'");
    assert.equal(await server('select consumo_correo()'),'1');
    assert.equal(await server('select bool_or(reintentar_correo(id)) from notificaciones_cola'),'f');
    await server('update notificacion_tipos set prioridad=4,max_intentos=2 where id=1');
    await assert.rejects(server("update notificacion_tipos set codigo='OTRO' where id=1"), /permission denied/);
    await enqueue(a,'PEDIDO_ENTREGADO');
    await query('delete from ventas_realizadas');
    assert.equal(await server(reserve),'');
    assert.equal(await server("select string_agg(estado::text,',' order by id) from notificaciones_cola where venta_id is null"),'FALLIDO,ENVIADO,REVISION,CANCELADO');
    const sale = await query('insert into ventas_realizadas values(gen_random_uuid()) returning id');
    const id = await enqueue(sale,'COMPRA_CONFIRMADA');
    assert.equal(await server(reserve),'1');
    const fail = () => server("select finalizar_notificacion(id,bloqueo_id,'PERMANENTE') from notificaciones_cola where id="+id);
    assert.equal(await fail(),'t');
    const retry = () => server('select reintentar_correo('+id+')');
    assert.deepEqual((await Promise.all([retry(),retry()])).sort(),['f','t']);
    assert.equal(await server(reserve),'1');
    assert.equal(await fail(),'t');
    assert.equal(await retry(),'f');
  } finally {
    if (starting) ctl('stop', '-m', 'fast');
    // Solo retirar el directorio único de esta ejecución una vez detenido el servidor.
    assert.equal(dirname(realpathSync(root)), base);
    assert.ok(root.startsWith(join(base, 'soft-mail-')));
    rmSync(root, { recursive: true, maxRetries: 3 });
  }
});
