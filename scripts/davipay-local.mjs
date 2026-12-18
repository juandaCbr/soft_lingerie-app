// Posmigración DaviPay. Verificar limpieza y pago tardío solo en PostgreSQL temporal, con reversión.
// L4. Retirar bloques históricos sin cambiar el flujo activo.
// Fase 14.12. Contrastar las compras de Edge con PostgreSQL temporal. Sin escrituras externas.
// Fase 14.11. Registrar operaciones ficticias y servir el panel de solo lectura dentro del clúster temporal.
import {localOrders} from './davipay-orders.mjs';
// Fase 14.10. Cargar el simulador con esbuild solo en Node. POST limitado al mismo origen, sin cobros ni escrituras.
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import { checkoutDocument } from './davipay-checkout.mjs';
// Fase 14.8. Arranque aislado de Next y PostgreSQL 17 en Windows. Solo localhost.
// Cada ejecución crea su propio clúster. Sin restaurar copias, usar Supabase ni publicar llaves.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const host = '127.0.0.1';
const check = process.argv.includes('--check');
const scripts = dirname(fileURLToPath(import.meta.url));
process.chdir(dirname(scripts));
const base = realpathSync(tmpdir());
const root = mkdtempSync(join(base, 'soft-davipay-'));
const data = join(root, 'data');
const secret = join(root, 'init.pw');
const key = () => randomBytes(32).toString('hex');
const admin = key();
const local = key();
const bin = name => join('C:/Program Files/PostgreSQL/17/bin',name+'.exe');
const env = { SystemRoot:process.env.SystemRoot, TEMP:base, TMP:base, PGCLIENTENCODING:'UTF8' };
const options = { env, windowsHide:true, timeout:30000, encoding:'utf8', stdio:'pipe' };
const ctl = (...args) => execFileSync(bin('pg_ctl'),['-D',data,'-w','-t','20',...args],
  {...options,stdio:'ignore'});
const file = name => readFileSync(join(scripts,name),'utf8');
let pgPort;
let started = false;
let app;
let handler, renderCheckout, simulate, orders;
async function handleSimulation(req,res,origin) {
  res.setHeader('Cache-Control','no-store');
  if (!simulate || req.headers.origin!==origin || req.headers['content-type']!=='application/json') {
    return res.writeHead(403).end();
  }
  try {
    let body = '';
    for await (const chunk of req) {
      if (body.length+chunk.length>512) return res.writeHead(413).end();
      body+=chunk;
    }
    const status = await fetch(origin+'/api/checkout/provider',{redirect:'error',signal:AbortSignal.timeout(8000)});
    const state = await status.json();
    if (!status.ok || state.provider!=='davipay' || !state.simulation || !state.database) return res.writeHead(503).end();
    const input = JSON.parse(body);
    const result = await simulate(input);
    const receipt = orders.record(input,result);
    if (receipt.unavailable) return res.writeHead(409).end();
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({...result,...receipt}));
  } catch (error) {
    if (check) console.error(error.stderr?.toString().split('\n')[0] ?? error.name);
    res.writeHead(400).end();
  }
}
let stopping = false;
const server = createServer((req,res) => {
  const address = host+':'+server.address().port;
  if (req.headers.host===address && req.method==='POST' && req.url==='/simulation') {
    return handleSimulation(req,res,'http://'+address);
  }
  if (req.headers.host===address && req.method==='GET' && req.url==='/admin' && orders) {
    try { return orders.admin(res); }
    catch { return res.writeHead(503).end('Panel local no disponible.'); }
  }
  // El resto de las rutas conserva el aislamiento de 14.8.
  if (req.headers.host !== host+':'+server.address().port || req.method !== 'GET' ||
      !['/checkout','/api/checkout/provider'].includes(req.url)) {
    res.writeHead(403).end('Ruta fuera de la simulación local.');
    return;
  }
  if (!handler) return res.writeHead(503).end();
  if (req.url === '/checkout') {
    // Verificar el estado en cada visita. La solicitud interna siempre va al propio puerto de loopback.
    const unavailable = () => res.writeHead(503,{'Cache-Control':'no-store'}).end('Simulación no disponible.');
    return fetch('http://'+host+':'+server.address().port+'/api/checkout/provider',
      {redirect:'error',signal:AbortSignal.timeout(8000)}).then(async response => {
      if (!response.ok) return unavailable();
      const state = await response.json();
      if (!renderCheckout || state.provider !== 'davipay' || !state.simulation || !state.database) return unavailable();
      renderCheckout(res);
    }).catch(unavailable);
  }
  return handler(req,res);
});

function query(sql, role = 'soft_owner') {
  return execFileSync(bin('psql'),['-XqAt','-v','ON_ERROR_STOP=1','-h',host,'-p',pgPort,
    '-U',role,'-d','postgres','-f','-'],{...options,input:sql+'\n',
    env:{...env,PGPASSWORD:role === 'soft_owner' ? admin : local}}).trim();
}

function cleanup() {
  if (started) {
    ctl('stop','-m','fast');
    started = false;
  }
  // Solo borrar el directorio generado aquí, nunca una ruta de configuración.
  assert.equal(dirname(realpathSync(root)),base);
  assert.ok(root.startsWith(join(base,'soft-davipay-')));
  rmSync(root,{recursive:true,maxRetries:3});
}
async function stop(code) {
  if (stopping) return;
  stopping = true;
  server.close();
  server.closeAllConnections();
  try { await app?.close(); } finally {
    cleanup();
    process.exit(code);
  }
}
try {
  server.listen(check ? 0 : 3000,host);
  await once(server,'listening');
  const port = server.address().port;
  const origin = 'http://'+host+':'+port;
  const probe = createServer();
  probe.listen(0,host);
  await once(probe,'listening');
  pgPort = String(probe.address().port);
  probe.close();
  writeFileSync(secret,admin+'\n',{flag:'wx'});
  execFileSync(bin('initdb'),['-D',data,'-U','soft_owner','-A','scram-sha-256',
    '--pwfile='+secret,'--no-locale','-E','UTF8'],options);
  writeFileSync(secret,'');
  ctl('start','-l',join(root,'server.log'),'-o','-h '+host+' -p '+pgPort);
  started = true;
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>stop(0));
  for (const path of ['fixtures/davipay-local.sql','fixtures/descontar-stock-pedido-original.sql',
    'sql/2026-12-04-stock-venta-atomico.sql','sql/2026-12-15-historial-pagos.sql',
    'sql/2026-12-16-aprobacion-pagos.sql','sql/2026-12-16-inicio-pago-verificado.sql']) query(file(path));
  query(`alter role service_role login password '${local}';
    insert into ventas_realizadas(referencia_pedido,monto_total,ciudad,nombre_cliente,email_cliente,detalle_compra)
    values ('SOFT-1796396400000-local',41000,'Valledupar','Prueba Local','local@example.invalid',
    '[{"id":1,"talla_id":1,"quantity":1,"precio":35000},{"es_envio":true,"precio":6000,"metodo":"INCLUIDO"}]');`);
  assert.equal(query(`select (select count(*) from productos),(select sum(stock_talla) from producto_tallas),
    (select count(*) from ventas_realizadas where estado_pago='PENDIENTE' and not stock_descontado),
    (select count(*) from transacciones_pago)`,'service_role'),'2|12|1|0');

  query(file('sql/2026-12-18-pendientes.sql'));
  if (check) {
    // La prueba usa el pedido inicial y revierte incluso los permisos de la base temporal.
    assert.equal(query(`begin;
      grant update, delete on ventas_realizadas to service_role;
      insert into transacciones_pago(referencia_pedido,referencia_intento,proveedor,comercio,ambiente,metodo,monto_cop)
        select referencia_pedido,'intento-local','davipay','local','test','PSE',41000 from ventas_realizadas;
      set local role service_role;
      select limpiar_pedido_pendiente(id) from ventas_realizadas;
      select count(*) from ventas_realizadas where archivado_admin_en is null or estado_pago <> 'PENDIENTE';
      do $$ begin
        begin
          update ventas_realizadas set monto_total=1;
          raise exception 'Monto desprotegido';
        exception when raise_exception then
          if sqlerrm <> 'Pedido protegido por un pago' then raise; end if;
        end;
        begin
          update ventas_realizadas set estado_pago='APROBADO';
          raise exception 'Aprobación desprotegida';
        exception when raise_exception then
          if sqlerrm not in ('Pago sin confirmar o en revisión','No se permite aprobación manual con historial de pagos') then raise; end if;
        end;
      end $$;
      reset role;
      update transacciones_pago set ambiente='live', estado='APPROVED', id_externo='simulado';
      set local role service_role;
      do $$ begin perform aprobar_venta_pago('intento-local'); end $$;
      select count(*) from ventas_realizadas join transacciones_pago using(referencia_pedido)
        where archivado_admin_en is null or estado_pago <> 'PENDIENTE';
      select limpiar_pedido_pendiente(id) from ventas_realizadas;
      rollback;`).replaceAll('\r',''), 'archivado\n0\n1\nconflicto');
    assert.equal(query(`begin;
      grant update, delete on ventas_realizadas to service_role;
      set local role service_role;
      select limpiar_pedido_pendiente(id) from ventas_realizadas;
      select count(*) from ventas_realizadas;
      rollback;`).replaceAll('\r',''), 'eliminado\n0');
  }

  // Sustituir secretos antes de cargar Next. El proceso original y el .env permanecen intactos.
  for (const name of Object.keys(process.env)) {
    if (/^(PG|NEXT_PUBLIC_|SUPABASE_|WOMPI_|DAVIPAY_|PUSHOVER_|NTFY_|CRON_)/i.test(name)) process.env[name]='';
  }
  Object.assign(process.env,{
    NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1',NEXT_PUBLIC_SITE_URL:origin,
    NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:1',NEXT_PUBLIC_SUPABASE_ANON_KEY:'local',
    SUPABASE_SERVICE_ROLE_KEY:'',
    DAVIPAY_PUBLIC_KEY:'',DAVIPAY_PRIVATE_KEY:'',NEXT_PUBLIC_DAVIPAY_TOKENIZATION_KEY:'',
    PUSHOVER_USER_KEY:'',PUSHOVER_API_TOKEN:'',NEXT_PUBLIC_GA_ID:'',UPLOAD_DIR:join(root,'uploads'),
    PAYMENT_PROVIDER:'davipay',DAVIPAY_PAYMENT_MODE:'simulation',CHECKOUT_SESSION_SECRET:key(),
    LOCAL_CARD_PG_PORT:pgPort,LOCAL_CARD_PG_PASSWORD:local,
  });
  const {default:next} = await import('next');
  app = next({dev:true,hostname:host,port,webpack:true});
  await app.prepare();
  handler = app.getRequestHandler();
  const status = await fetch(origin+'/api/checkout/provider');
  assert.deepEqual(await status.json(),{provider:'davipay',simulation:true,database:{products:2,units:12,orders:1}});
  const item = JSON.parse(query(`select json_build_object('nombre',p.nombre,'precio',p.precio,
    'quantity',(v.detalle_compra->0->>'quantity')::int) from ventas_realizadas v
    join productos p on p.id=(v.detalle_compra->0->>'id')::int
    where v.referencia_pedido='SOFT-1796396400000-local'`,'service_role'));
  query(file('fixtures/davipay-orders.sql'));
  const modulePath = join(root,'simulator.cjs');
  await build({entryPoints:['scripts/davipay-simulation.ts'],bundle:true,platform:'node',outfile:modulePath});
  const engine = createRequire(import.meta.url)(modulePath);
  simulate = engine.localSimulation(item.precio*item.quantity);
  orders = localOrders(query,engine.paymentSummary);
  renderCheckout = await checkoutDocument(item);
  const page = await fetch(origin+'/checkout',{headers:{accept:'text/html'}});
  assert.equal(page.status,200);
  assert.match(await page.text(),/Conjunto de prueba/);
  assert.match(page.headers.get('content-security-policy'),/form-action 'none'/);
  assert.equal((await fetch(origin+'/simulation',{method:'POST',headers:{'Content-Type':'application/json',
    Origin:'https://example.invalid'},body:'{}'})).status,403);
  if (process.argv.includes('--browser-check') && check) {
    const { verifyCheckout } = await import('../tests/payments/preview/local-checkout.mjs');
    await verifyCheckout(origin).catch(error=>{
      console.error(error.message.slice(0,300),error.stack?.split('\n').find(line=>line.includes('local-checkout.mjs')));
      throw error;
    });
    const soldOut = await fetch(origin+'/simulation',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
      body:JSON.stringify({id:crypto.randomUUID(),op:'start',shipping:'national',scenario:'aprobado',channel:'CARD'})});
    assert.equal(soldOut.status,409);
    assert.equal(query(`select count(*),count(*) filter(where estado_pago='APROBADO'),
      count(*) filter(where stock_descontado),count(distinct referencia_intento)
      from ventas_realizadas join transacciones_pago using(referencia_pedido)`,'service_role'),'10|5|5|10');
    assert.equal(query(`select sum(monto_total) filter(where stock_descontado),
      count(*) filter(where monto_total=41000), count(*) filter(where monto_total=54900),
      count(*) filter(where stock_descontado is distinct from (estado='APPROVED') or monto_cop<>monto_total or en_revision)
      from ventas_realizadas join transacciones_pago using(referencia_pedido)`,'service_role'),'232800|5|5|0');
    assert.equal(query(`select string_agg(stock_talla::text,',' order by producto_id,talla_id)
      from producto_tallas`,'service_role'),'0,3,4');
    assert.equal(query('select sum(stock_talla) from producto_tallas','service_role'),'7');
    assert.equal(query('select stock from productos where id=1','service_role'),'3');
    assert.equal(query('select count(*) from ventas_realizadas','service_role'),'11');
    assert.equal(query('select count(*) from eventos_pago','service_role'),'33');
  }
  for (const path of ['/api/checkout/order','/api/pagos','/api/wompi/confirm','/admin']) {
    assert.equal((await fetch(origin+path,{method:'POST'})).status,403);
  }
  console.log('DaviPay local · 2 productos, 12 unidades, 1 pedido ficticio · '+origin+'/checkout');
  if (check) {
    ctl('stop','-m','fast');
    started = false;
    // Una desconexión nunca deriva hacia Supabase ni devuelve estadísticas obsoletas.
    assert.equal((await fetch(origin+'/api/checkout/provider')).status,503);
    assert.equal((await fetch(origin+'/checkout')).status,503);
    await stop(0);
  }
  console.log('Ctrl+C detiene la simulación y descarta los datos temporales.');
} catch (error) {
  console.error('No se pudo iniciar la simulación local.',error.code ?? error.name);
  if (check && error.stderr) console.error(error.stderr.toString().split('\n')[0]);
  if (check && (error.name === 'TimeoutError' || error.name === 'AssertionError')) console.error(error.message.slice(0,350));
  await stop(1);
}
