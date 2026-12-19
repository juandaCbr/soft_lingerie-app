// Fases 7.3 y 7.4. Probar catálogo y despachos Next.js con esbuild, sesión y Supabase simulados. Sin credenciales ni red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { resolveDir:process.cwd(),contents:`
    export * from './app/api/admin/transportadoras/route';
    export * as dispatch from './app/api/admin/despachos/route';
    export {mock} from '@/app/lib/admin-auth';
  ` },
  plugins:[{name:'auth',setup(builder) {
    builder.onResolve({filter:/admin-auth$/},()=>({path:'auth',namespace:'mock'}));
    builder.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:`
      export const mock = { status:401,calls:0,values:null,result:{} };
      export const assertAdminSession = async () => ({ ok:mock.status===200,status:mock.status });
      export function getServiceClient() {
        mock.calls++;
        const query = {
          from(name){ this.table=name; return this },
          insert(values){ mock.values=values; return this },
          update(values){ mock.values=values; return this },
          eq(...args){ mock.filters?.push(args); return this },
          gt(...args){ mock.filters?.push(args); return this },
          is(...args){ mock.filters?.push(args); return this },
          or(filter){ mock.filters?.push(filter); return this },
          select(){ return this }, order(){ return this }, limit(){ return mock.result },
          range(){ return mock.result }, maybeSingle(){ return this.table==='ventas_realizadas' ? mock.sale : mock.result }
        };
        return query;
      }
    `}));
  }}],
  bundle:true,format:'esm',write:false,platform:'node',minify:false,
});
const api = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const { mock } = api;
const call = (method,body) => api[method](new Request('https://panel.invalid/api/admin/transportadoras',{
  method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
}));
const input = {nombre:'  Empresa   demo ',activa:true,url_rastreo:null};
const version = '2026-12-19T00:00:00Z';

test('deniega acceso antes de obtener el cliente privilegiado',async()=>{
  for (const status of [401,403]) {
    mock.status=status;
    for(const method of ['GET','POST','PATCH']) assert.equal((await call(method)).status,status);
    for(const method of ['GET','POST']) assert.equal((await api.dispatch[method](new Request('https://panel.invalid',{method}))).status,status);
  }
  assert.equal(mock.calls,0);
});

test('protege el domicilio, valida URL y restringe columnas',async()=>{
  mock.status=200;
  assert.equal((await call('PATCH',{...input,id:0,actualizado_en:version})).status,403);
  for(const extra of [{nombre:'Domicilio Local'},{nombre:'Otro'},{id:1},{activa:'false'},
    ...['http://example.org','javascript:alert(1)','https://a:b@example.org','https:///example.org',
      'https://127.0.0.1','https://example.org/ a'].map(url_rastreo=>({url_rastreo}))]) {
    assert.equal((await call('POST',{...input,...extra})).status,400);
  }
  assert.equal(mock.values,null);
});

test('alta, duplicados, cambio concurrente y desactivación',async()=>{
  mock.status=200;
  mock.result={data:{id:1}};
  assert.equal((await call('POST',input)).status,201);
  assert.deepEqual(mock.values,{...input,nombre:'Empresa demo'});
  mock.result={error:{code:'23505',message:'detalle interno'}};
  const duplicate=await call('POST',input);
  assert.equal(duplicate.status,409);
  assert.doesNotMatch(await duplicate.text(),/detalle interno/);
  const edit={...input,id:1,actualizado_en:version,activa:false,url_rastreo:'https://EXAMPLE.org'};
  mock.result={data:null};
  assert.equal((await call('PATCH',edit)).status,409);
  mock.result={data:{id:1}};
  assert.equal((await call('PATCH',edit)).status,200);
  assert.deepEqual(mock.values,{nombre:'Empresa demo',activa:false,url_rastreo:'https://example.org/'});
});

const ship = body => api.dispatch.POST(new Request('https://panel.invalid',{method:'POST',
  headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
const national = { ventaId:1,modalidad:'nacional',transportadoraId:8,guia:' 001-ABC ' };

test('selector comercial, guía válida, empresa vigente y escritura condicional',async()=>{
  mock.status=200;
  mock.filters=[];
  mock.values=null;
  mock.result={data:[{id:8,nombre:'Demo'}]};
  const list=await api.dispatch.GET(new Request('https://panel.invalid'));
  assert.deepEqual(await list.json(),mock.result.data);
  assert.deepEqual(mock.filters,[['activa',true],['id',0]]);
  for(const fields of [{guia:' '},{guia:'DOMICILIO-1'},{guia:'<abc>'},{transportadoraId:0},
    {transportadoraId:'8'},{modalidad:'local'},{ventaId:null},{transportadoraId:-1}]) {
    assert.equal((await ship({...national,...fields})).status,400);
  }
  mock.result={data:null};
  assert.equal((await ship(national)).status,409);
  assert.equal(mock.values,null);
  mock.filters=[];
  mock.result={data:{nombre:'Demo'}};
  mock.sale={data:{id:1}};
  assert.equal((await ship({...national,empresa_envio:'Otro'})).status,200);
  assert.deepEqual(mock.values,{transportadora_id:8,empresa_envio:'Demo',numero_guia:'001-ABC',estado_logistico:'ENVIADO'});
  assert.deepEqual(mock.filters,[['id',8],['activa',true],['id','1'],['estado_pago','APROBADO'],
    ['transportadora_id',null],['numero_guia',null],'estado_logistico.eq.PREPARANDO,estado_logistico.is.null']);
  mock.sale={data:null};
  assert.equal((await ship(national)).status,409);
});

test('domicilio con ID cero y guía generada solo en servidor',async()=>{
  const local={ventaId:2,modalidad:'local',transportadoraId:0};
  mock.status=200;
  mock.result={data:{nombre:'Domicilio Local'}};
  mock.sale={data:{id:2}};
  assert.equal((await ship({...local,guia:'ABC'})).status,400);
  const result=await ship(local);
  assert.deepEqual(await result.json(),{ok:true});
  assert.equal(mock.values.transportadora_id,0);
  assert.match(mock.values.numero_guia,/^DOMICILIO-/);
  mock.sale={error:{code:'P0001'}};
  assert.equal((await ship(local)).status,409);
});
