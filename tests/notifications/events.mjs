// Fase 4. Usar exclusivamente la base UUID temporal de postgres-concurrency. Sin SMTP ni Supabase.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export async function verifyMailEvents(run, event) {
  const server = sql => run('set role service_role; ' + sql);
  const admin = sql => run("set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001'; " + sql);
  for (const file of ['2026-12-18-pendientes','2026-12-18-notificaciones','2026-12-19-eventos-correo']) {
    await run(readFileSync('scripts/sql/' + file + '.sql','utf8'));
  }
  const count = () => run('select count(*) from notificaciones_cola');
  assert.equal(await count(),'0');
  const detail = JSON.stringify([
    { id: 1, talla_id: 1, nombre: 'Prenda', quantity: 1, precio: 1500, talla: { nombre: 'M' },
      color: { nombre: 'Rosa' }, imagenes_locales: [{ thumb: '/uploads/productos/1/prenda-thumb.webp', detail: 'omitida' }] },
    { es_envio: true, precio: 6000, quantity: 1, metodo: 'INCLUIDO' },
  ]);
  await server(`insert into ventas_realizadas(referencia_pedido,estado_pago,monto_total,detalle_compra,
      email_cliente,direccion_envio,ciudad)
    select ref,'PENDIENTE',7500,'${detail}'::jsonb,'test@example.invalid','Dirección ficticia',ciudad
    from (values ('auto','Valledupar'),('manual','Bogotá')) as pedidos(ref,ciudad)`);
  const manual = "update ventas_realizadas set estado_pago='APROBADO' where referencia_pedido='manual'";
  await assert.rejects(admin(manual),/reservada al servidor/);
  await server('begin; '+manual+'; rollback');
  assert.equal(await count(),'0');
  await server(manual+'; '+manual);
  assert.equal(await count(),'1');

  await server(`select iniciar_intento_pago_verificado('auto','correo','davipay-smart','demo','live','HOSTED',7500,to_jsonb(v))
    from (select id,estado_pago,monto_total,email_cliente,nombre_cliente,telefono_cliente,documento_cliente,
      direccion_envio,ciudad,detalle_compra from ventas_realizadas where referencia_pedido='auto') v`);
  assert.equal(await server("select limpiar_pedido_pendiente(id) from ventas_realizadas where referencia_pedido='auto'"),'archivado');
  await server(event('correo'));
  const approve = () => server("select aprobar_venta_pago('correo')->>'primera'");
  assert.deepEqual((await Promise.all([approve(),approve()])).sort(),['false','true']);
  assert.equal(await count(),'2');
  const payload = async (ref,type) => JSON.parse(await run(`select datos from notificaciones_cola
    where datos->>'referencia'='${ref}' and tipo_id=${type}`));
  assert.deepEqual(await payload('auto',1), {
    referencia: 'auto', total: 7500, envio: 6000, direccion: 'Dirección ficticia, Valledupar',
    productos: [{ nombre: 'Prenda', cantidad: 1, precio_unitario: 1500, talla: 'M', color: 'Rosa',
      thumb: '/uploads/productos/1/prenda-thumb.webp' }],
  });
  const stock = "select descontar_stock_venta(id::text)->>'duplicado' from ventas_realizadas where referencia_pedido='auto'";
  assert.equal(await server(stock),'false');
  assert.equal(await server(stock),'true');
  assert.equal(await count(),'2');

  const change = (ref,fields) => admin(`update ventas_realizadas set ${fields} where referencia_pedido='${ref}'`);
  const national = "estado_logistico='ENVIADO',empresa_envio='Empresa',numero_guia='GUIA'";
  await change('manual',national);
  await change('manual',national);
  await change('auto',"estado_logistico='ENVIADO',empresa_envio='Domicilio Local',numero_guia='DOMICILIO-0001'");
  assert.deepEqual(await payload('auto',3),{ referencia: 'auto' });
  assert.deepEqual(await payload('manual',2),{ referencia: 'manual', transportadora: 'Empresa', guia: 'GUIA' });
  await change('auto',"estado_logistico='PREPARANDO'");
  await change('auto',national);
  assert.equal(await count(),'4');
  for (const ref of ['manual','auto','auto']) await change(ref,"estado_logistico='ENTREGADO'");
  assert.equal(await count(),'6');
  assert.deepEqual(await payload('auto',4),{ referencia: 'auto' });
}
