// Fase 7.6 y saludo. Verificar la cola, el catálogo y el saludo sobre la base UUID temporal de postgres-concurrency. Sin SMTP ni Supabase.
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

  // El caso anterior fuerza retrocesos y empresas ficticias. Preparar el corte histórico
  // en la base desechable sin cambiar los eventos ya creados ni su contenido.
  const snapshot = () => run(`select jsonb_agg(to_jsonb(c) order by id) from notificaciones_cola c`)
  const history = await snapshot();
  const inventory = () => run('select stock,stock_talla from productos,producto_tallas');
  const initialStock = await inventory();
  const migration = name => run(readFileSync('scripts/sql/2026-12-19-'+name+'.sql','utf8'));
  await run(`
    update ventas_realizadas set estado_logistico='PREPARANDO' where estado_logistico is null;
    update ventas_realizadas set empresa_envio='Interrapidisimo' where referencia_pedido='manual';
    update ventas_realizadas set empresa_envio='Domicilio Local',numero_guia='DOMICILIO-0001'
      where referencia_pedido='auto';
  `);
  await migration('transportadoras.up');
  assert.equal(await snapshot(),history);
  assert.equal(await migration('verificar-transportadoras').then(row=>row.split('|').slice(4).join('|')),'0|t|t|t|t|t|t');
  // Un cliente anterior aún escribe el nombre. El nuevo asigna la FK y envía la guía.
  await server(`insert into ventas_realizadas(referencia_pedido,estado_pago,estado_logistico,ciudad,email_cliente,monto_total,nombre_cliente)
    select ref,'APROBADO','PREPARANDO',ciudad,'test@example.invalid',7500,
      case when ref='sinurl' then 'Emerson Demo' end
    from (values ('anterior','Bogotá'),('nueva','Bogotá'),('local','Valledupar'),('sinurl','Bogotá')) p(ref,ciudad)`);
  await change('anterior',"estado_logistico='ENVIADO',empresa_envio='Envia',numero_guia='ABC'");
  assert.deepEqual(await payload('anterior',2),{ referencia:'anterior',transportadora:'Envía',guia:'ABC' });
  const beforeMail = await snapshot();
  await migration('rastreo-correo.up');
  assert.equal(await snapshot(),beforeMail);
  assert.equal(await migration('verificar-rastreo-correo'),'t|t|t|t|t|t');
  await migration('saludo-correo.up');
  assert.equal(await snapshot(),beforeMail);
  assert.equal(await migration('verificar-saludo-correo'),'t|t|t');
  await assert.rejects(migration('saludo-correo.up'),/Revisar versión/);
  const carrierId = await run("select id from transportadoras where nombre='Envía'");
  assert.match(carrierId,/^[1-9]\d*$/);
  const dispatch = `update ventas_realizadas set estado_logistico='ENVIADO',
    transportadora_id=${carrierId},numero_guia='001-ABC' where referencia_pedido='nueva'
    and estado_pago='APROBADO' and estado_logistico='PREPARANDO' and transportadora_id is null
    and numero_guia is null returning 1`;
  assert.equal(await run('set role anon; '+dispatch),'');
  assert.equal(await run('set role authenticated; '+dispatch),'');
  assert.deepEqual((await Promise.all([server(dispatch),server(dispatch)])).sort(),['','1']);
  await change('local',"estado_logistico='ENVIADO',transportadora_id=0,numero_guia='DOMICILIO-2'");
  assert.deepEqual(await payload('local',3),{referencia:'local'});
  assert.deepEqual(await payload('nueva',2),{referencia:'nueva',transportadora:'Envía',guia:'001-ABC',url_rastreo:'https://envia.co/'});
  // La otra modalidad comparte el índice de despacho. No debe crear un segundo evento.
  await server("select encolar_notificacion(id,'DESPACHO_LOCAL',email_cliente,'{}') from ventas_realizadas where referencia_pedido='nueva'");
  assert.equal(await count(),'9');
  await server("insert into transportadoras(nombre) values ('Prueba sin enlace')");
  await change('sinurl',"estado_logistico='ENVIADO',empresa_envio='Prueba sin enlace',numero_guia='ABC'");
  assert.deepEqual(await payload('sinurl',2),{referencia:'sinurl',cliente:'Emerson Demo',transportadora:'Prueba sin enlace',guia:'ABC'});
  await server("update transportadoras set activa=false where nombre='Prueba sin enlace'");
  await change('sinurl',"estado_logistico='ENTREGADO'");
  assert.equal(await count(),'11');
  assert.equal(await inventory(),initialStock);
  const finalEvents = await snapshot();
  await migration('saludo-correo.down');
  assert.equal(await snapshot(), finalEvents);
  await migration('rastreo-correo.down');
  assert.equal(await snapshot(),finalEvents);
  // 7.2 debe negarse a borrar el catálogo ampliado o sus referencias históricas.
  await assert.rejects(migration('transportadoras.down'),/posteriores/);
  assert.equal(await snapshot(),finalEvents);
}
