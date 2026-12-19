// Conciliación DaviPay · Integración SC1 en el clúster UUID temporal de pruebas. Sin red ni SMTP.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export async function verificarConciliacion(run) {
  const sql = dir => readFileSync('scripts/sql/'+dir+'2026-12-19-conciliacion-davipay.sql','utf8');
  const server = statement => run('set role service_role; '+statement);
  const count = () => run("select count(*) from notificaciones_cola where datos->>'referencia'='demo-conciliar'");
  await run(sql(''));
  await run(sql('rollback/'));
  assert.equal(await run("select to_regclass('public.conciliaciones_davipay') is null"),'t');
  await run(`
    insert into productos values (91,2);
    insert into producto_tallas values (91,1,2);
    insert into ventas_realizadas(referencia_pedido,estado_pago,estado_logistico,monto_total,email_cliente,detalle_compra)
    values ('demo-conciliar','PENDIENTE','PREPARANDO',7500,'demo@example.invalid',
      '[{"id":91,"talla_id":1,"nombre":"Ejemplo","quantity":1,"precio":7500}]'),
      ('demo-otro','PENDIENTE','PREPARANDO',7500,null,'[]');
    insert into transacciones_pago(referencia_pedido,referencia_intento,proveedor,comercio,ambiente,metodo,monto_cop)
      values ('demo-conciliar','demo-a','davipay-smart','demo','live','HOSTED',7500),
             ('demo-otro','demo-b','davipay-smart','demo','live','HOSTED',7500);
    select registrar_evento_pago('demo-a',1,'PENDING','inicial','VERIFICATION_REQUIRED',null);
    insert into verificaciones_davipay(intento_id,referencia_pago,transaccion,estado,proxima,consultas,avisada)
      select id,'123456',tx,'revision',null,4,now() from transacciones_pago cross join
        (values ('inicial'),('final')) avisos(tx) where referencia_intento='demo-a';
  `);
  await run(sql(''));
  const id = await run("select id from transacciones_pago where referencia_intento='demo-a'");
  assert.match(id,/^\d+$/);
  const report = () => run(readFileSync('scripts/sql/2026-12-19-verificar-conciliacion.sql','utf8')
    .replace('null::bigint',id+'::bigint'));
  assert.equal(await report(),'PENDING|2|f|PENDIENTE|f|t|1|1|0||2|1|2|2|0|1');
  const resolve = `select conciliar_davipay(${id},2,'demo-a','demo',7500,'123456','inicial','final')`;
  const close = `select cerrar_conciliacion_davipay(${id})`;
  for (const role of ['anon','authenticated']) {
    for (const stmt of [resolve,close,'select * from identidades_davipay','select * from conciliaciones_davipay'])
      await assert.rejects(run('set role '+role+'; '+stmt),/permission denied/);
  }
  for (const bad of [resolve.replace('7500','7501'),resolve.replace('demo-a','demo-b'),resolve.replace('123456','123457'),
      resolve.replace('inicial','final'),resolve.replace(',2,',',3,')]) await assert.rejects(server(bad),/incompatible/);
  await assert.rejects(run("begin; update transacciones_pago set id_externo='final' where referencia_intento='demo-b'; "+resolve),/duplicate|reservado/);
  await assert.rejects(run("begin; update verificaciones_davipay set estado='pendiente' where intento_id="+id+'; '+resolve),/Avisos/);
  // Un caso ya registrado en revisión se puede resolver solo si concuerda con B.
  assert.equal(await server("begin; select registrar_evento_pago('demo-a',2,'APPROVED','final',null,'TRANSACTION'); "+
    resolve.replace(',2,',',3,')+'; rollback').then(x=>x.trim().split(/\s+/).at(-1)),'4');
  await assert.rejects(server("begin; select registrar_evento_pago('demo-a',2,'APPROVED','final',null,'AMOUNT'); "+
    resolve.replace(',2,',',3,')),/Historial/);
  const pair = await Promise.allSettled([server(resolve),server(resolve)]);
  assert.equal(pair.filter(x=>x.status==='fulfilled' && x.value==='3').length,1);
  assert.equal(await count(),'0');
  await assert.rejects(server(close));
  await assert.rejects(server("select registrar_evento_pago('demo-b',1,'PENDING','inicial','VERIFICATION_REQUIRED',null)"),/reservado/);
  const approve = "select aprobar_venta_pago('demo-a')->>'primera'";
  assert.deepEqual((await Promise.all([server(approve),server(approve)])).sort(),['false','true']);
  await assert.rejects(server(close));
  const discount = "select descontar_stock_venta(id::text)->>'duplicado' from ventas_realizadas where referencia_pedido='demo-conciliar'";
  assert.equal(await server(discount),'false');
  assert.equal(await server(discount),'true');
  assert.equal(await count(),'1');
  assert.equal(await run('select stock_talla from producto_tallas where producto_id=91'),'1');
  assert.equal(await server(close),'t');
  assert.equal(await server(close),'t');
  assert.equal(await report(),'APPROVED|3|f|APROBADO|t|t|1|2|1|PENDIENTE|2|1|2|0|2|1');
  await server("select encolar_davipay('demo-a','123456','inicial',7500,'demo','live')");
  assert.equal(await run("select count(*) from verificaciones_davipay where estado='resuelta' and intento_id="+id),'2');
  await run(sql('rollback/'));
  await assert.rejects(server(resolve),/permission denied/);
  assert.equal(await run('select count(*) from identidades_davipay where intento_id='+id),'2');
  assert.equal(await count(),'1');
}
