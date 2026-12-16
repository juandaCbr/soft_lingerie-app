// Fase 14.1. Activar solo simulaciones locales en el proceso de pruebas, sin leer .env.
import { enableLocalSimulation } from './simulation-mode';
enableLocalSimulation();
// Fase 6. Pruebas locales del catálogo y la creación PSE sin llaves, solicitudes reales ni datos personales.
import test from 'node:test';
import assert from 'node:assert/strict';
import { listPseBanks } from '../../modules/payments/adapters/davipay/banks';
import { pseTestCreator } from '../../modules/payments/adapters/davipay/pse';
import { cop } from '../../modules/payments/core/money';

const attempt = { provider:'davipay', environment:'test', merchantId:'demo', method:'PSE',
  orderReference:'pedido', attemptReference:'intento', amount:cop(75000) } as const;
const payer = { bank:'1234', docType:'CC', docNumber:'12345678', name:'Persona', lastName:'Prueba',
  email:'demo@example.test', cellPhone:'3000000000', ip:'192.0.2.2' };
const options = { merchantId:'demo', urlResponse:'https://example.test/volver', urlConfirmation:'https://example.test/confirmar',
  bankOrigins:['https://bank.example.test'], banks:async () => [{code:'1234',name:'NEQUI'}] };
const data = { factura:'intento', moneda:'COP', valor:75000, estado:'Pendiente', urlbanco:'https://bank.example.test/pse' };

test('PSE vuelve a comprobar la habilitación después de consultar el catálogo', async () => {
  let calls = 0;
  const creator = pseTestCreator({ ...options, async banks() {
    process.env.DAVIPAY_PAYMENT_MODE = 'disabled';
    return options.banks();
  }, simulate: async () => calls++ });
  try {
    await assert.rejects(creator.createPayment(attempt, payer), /deshabilitada/);
    await assert.rejects(creator.getPaymentMethods(), /deshabilitada/);
    assert.equal(calls, 0);
  } finally {
    process.env.DAVIPAY_PAYMENT_MODE = 'simulation';
  }
});

test('PSE lista Nequi con el código vigente sin exponer campos extra', async () => {
  const banks = await listPseBanks('demo',async (url,init) => {
    assert.equal(url,'https://apify.epayco.co/payment/pse/banks');
    assert.equal(init?.method,'GET');
    assert.equal(init?.redirect,'error');
    assert.equal(new Headers(init?.headers).get('authorization'),'Bearer demo');
    return Response.json({success:true,data:[{bankCode:'0'},{bankCode:'1234',bankName:' NEQUI ',otro:true}]});
  });
  assert.deepEqual(banks,await options.banks());
});
test('PSE rechaza catálogos vacíos, ambiguos y errores HTTP', async () => {
  const row = {bankCode:'1',bankName:'Banco'};
  for (const data of [null,[],[row,row],[{...row,bankCode:'x'}]]) {
    await assert.rejects(listPseBanks('demo',async () => Response.json({success:true,data})),/lista/);
  }
  await assert.rejects(listPseBanks('demo',async () => new Response('privado',{status:401})),/lista/);
});
test('PSE envía el importe exacto y el intento, sin aprobar al abrir el banco', async () => {
  let sent: unknown;
  const creator = pseTestCreator({...options,simulate:async (path,payload) => {
    sent = {path,payload};
    return {success:true,data};
  }});
  assert.deepEqual(await creator.getPaymentMethods(),['PSE']);
  const result = await creator.createPayment(attempt,payer);
  assert.deepEqual(sent,{path:'/payment/process/pse',payload:{...payer,invoice:'intento',value:'75000',testMode:true,
    methodConfirmation:'POST',urlResponse:options.urlResponse,urlConfirmation:options.urlConfirmation}});
  assert.deepEqual(result.outcome,{status:'ACTION_REQUIRED',action:{type:'REDIRECT',url:data.urlbanco}});
  assert.equal('email' in result,false);
});
test('PSE bloquea producción, cuenta ajena, banco retirado y pagador inválido antes del envío', async () => {
  let calls = 0;
  const creator = pseTestCreator({...options,simulate:async () => calls++});
  await assert.rejects(creator.createPayment({...attempt,environment:'live'},payer));
  await assert.rejects(creator.createPayment({...attempt,merchantId:'otro'},payer));
  await assert.rejects(creator.createPayment(attempt,{...payer,bank:'0'}));
  await assert.rejects(creator.createPayment(attempt,{...payer,ip:''}));
  assert.equal(calls,0);
});
test('PSE exige verificación ante discrepancias o pérdida de respuesta y nunca reenvía', async () => {
  for (const change of [null,{factura:'otra'},{valor:1},{moneda:'USD'},{estado:'Aprobada'},{urlbanco:'https://otro.test/'}]) {
    let calls = 0;
    const creator = pseTestCreator({...options,simulate:async () => {
      calls++;
      if (!change) throw new Error('timeout');
      return {success:true,data:{...data,...change}};
    }});
    assert.deepEqual((await creator.createPayment(attempt,payer)).outcome,{status:'PENDING',reason:'VERIFICATION_REQUIRED'});
    assert.equal(calls,1);
  }
});
