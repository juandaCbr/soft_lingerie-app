// Fase 14.10. Prueba la coordinación local en Node con adaptadores ficticios. Sin BD ni red.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { localSimulation } from '../../scripts/davipay-simulation';
import { enableLocalSimulation } from './simulation-mode';

enableLocalSimulation();
const scenarios = {aprobado:'APPROVED',rechazado:'DECLINED',error:'FAILED',cancelado:'CANCELLED',
  espera:'PENDING','sin-respuesta':'PENDING'};

for (const channel of ['CARD','PSE','NEQUI','DAVIPLATA']) {
  test('Resultados y confirmaciones simultáneas de '+channel, async () => {
    const run = localSimulation(35000);
    for (const [scenario,status] of Object.entries(scenarios)) {
      const id = randomUUID();
      const start = {id,op:'start',channel,scenario,shipping:'national'};
      const action = await run(start);
      assert.deepEqual(action,{status:'ACTION_REQUIRED',total:54900});
      await assert.rejects(run({id,op:'check'}));
      await assert.rejects(run({...start,shipping:'local'}));
      const confirm = {op:'confirm',id};
      const [a,b] = await Promise.all([run(confirm),run(confirm)]);
      assert.deepEqual(a,b);
      assert.equal(a.status,status);
      assert.deepEqual(await run(start),a);
      if (status==='PENDING') {
        assert.equal(a.reason,scenario==='espera'?'PROCESSING':'VERIFICATION_REQUIRED');
        const result = await run({op:'check',id});
        assert.equal(result.status,'APPROVED');
        assert.deepEqual(await run(confirm),result);
      } else await assert.rejects(run({id,op:'check'}));
    }
  });
}
test('Solo se admite la selección local sin importe, secretos ni datos de tarjeta',async()=>{
  const run = localSimulation(35000);
  const start = {id:randomUUID(),op:'start',channel:'CARD',scenario:'aprobado',shipping:'local'};
  for (const extra of [{amount:1},{token:'sim_local'},{otp:'001234'},{channel:'BRE_B'},
    {scenario:'live'},{shipping:'otro'},{id:'otro'}]) await assert.rejects(run({...start,...extra}));
  await assert.rejects(run({id:start.id,op:'confirm'}));
  assert.equal((await run(start)).total,41000);
});
