// Fase 14.1. Activar solo simulaciones locales en el proceso de pruebas, sin leer .env.
import { enableLocalSimulation } from './simulation-mode';
enableLocalSimulation();
// Fase 7. Contrato DaviPlata con datos sintéticos y callbacks locales. Nunca se consulta el banco.
import test from 'node:test';
import assert from 'node:assert/strict';
import { daviplataTestCreator } from '../../modules/payments/adapters/davipay/daviplata';
import { cop } from '../../modules/payments/core/money';
import { pendingVerification } from '../../modules/payments/core/outcome';

const attempt = { provider:'davipay', environment:'test', merchantId:'demo', method:'DAVIPLATA',
  orderReference:'pedido', attemptReference:'intento', amount:cop(75000) } as const;
const payer = { docType:'CC', document:'12345678', name:'Prueba', phone:'3000000000', city:'Valledupar', address:'Ejemplo' };
const tx = { refPayco:12345, invoice:'intento', value:75000, currency:'COP', franchise:'DP',
  estatus:'Pendiente', testMode:'1', idSessionToken:'sesion-privada' };
function fixture(change = {}, fail = '') {
  let starts = 0;
  let confirmations = 0;
  let correct = false;
  const bank = daviplataTestCreator({
    merchantId:'demo',
    async create(path, body) {
      starts++;
      if (fail === 'create') throw new Error('sin respuesta');
      if (path !== '/payment/process/daviplata' || body.value !== '75000' || body.invoice !== 'intento' ||
          body.currency !== 'COP' || body.testMode !== true || body.indCountry !== 'CO') throw new Error('Solicitud incorrecta');
      return { success:true, data:{transaction:{...tx,...change}} };
    },
    async confirm(path, body) {
      confirmations++;
      correct = path === '/payment/confirm/daviplata' && body.otp === '001234' &&
        body.refPayco === '12345' && body.idSessionToken === tx.idSessionToken;
      if (fail === 'confirm') throw new Error('sin respuesta');
      return {success:true,data:{refPayco:'12345',status:'Aprobado'}};
    },
  });
  async function start() {
    const result = await bank.createPayment(attempt,payer);
    assert.doesNotMatch(JSON.stringify(result),/sesion-privada|3000000000/);
    assert.equal(result.outcome.status,'ACTION_REQUIRED');
    assert.equal(result.outcome.action.type,'AUTHENTICATE');
    return result.outcome.action.challengeId;
  }
  return {bank,start,counts:()=>({starts,confirmations,correct})};
}

for (const fail of ['','confirm']) test('OTP consumido una sola vez y pago por verificar ' + (fail ? 'tras desconexión' : 'tras aprobación'), async () => {
  const { bank,start,counts } = fixture({},fail);
  const id = await start();
  const first = bank.confirmOtp(id,'001234');
  await assert.rejects(bank.confirmOtp(id,'001234'),/inválido/);
  const result = await first;
  assert.deepEqual(result.outcome,pendingVerification);
  assert.equal(result.transactionId,'12345');
  assert.doesNotMatch(JSON.stringify(result),/001234|sesion-privada/);
  assert.deepEqual(counts(),{starts:1,confirmations:1,correct:true});
});

test('sin sesión no se solicita código, pero se conserva la referencia verificada', async () => {
  const {bank} = fixture({idSessionToken:null});
  const result = await bank.createPayment(attempt,payer);
  assert.deepEqual(result.outcome,pendingVerification);
  assert.equal(result.transactionId,'12345');
});

test('DaviPlata no acepta una respuesta de otra factura, monto, ambiente o método', async () => {
  for (const change of [{invoice:'otro'},{value:1},{currency:'USD'},{testMode:false},{franchise:'DPA'},{refPayco:null}]) {
    const {bank} = fixture(change);
    const result = await bank.createPayment(attempt,payer);
    assert.deepEqual(result.outcome,pendingVerification);
    assert.equal(result.transactionId,undefined);
  }
});

test('un fallo de creación no habilita un segundo envío', async () => {
  const {bank,counts} = fixture({},'create');
  const first = bank.createPayment(attempt,payer);
  await assert.rejects(bank.createPayment(attempt,payer));
  assert.deepEqual((await first).outcome,pendingVerification);
  assert.equal(counts().starts,1);
});

test('un desafío ajeno, vacío o cerrado no confirma', async () => {
  const {bank,start,counts} = fixture();
  const id = await start();
  await assert.rejects(bank.confirmOtp('otro','001234'));
  await assert.rejects(bank.confirmOtp(id,''));
  bank.dispose();
  await assert.rejects(bank.confirmOtp(id,'001234'));
  assert.equal(counts().confirmations,0);
});

test('deshabilitar el modo durante el desafío impide confirmar el código', async () => {
  const { bank, start, counts } = fixture();
  const id = await start();
  try {
    process.env.DAVIPAY_PAYMENT_MODE = 'live';
    await assert.rejects(bank.confirmOtp(id, '001234'), /deshabilitada/);
    assert.equal(counts().confirmations, 0);
  } finally {
    process.env.DAVIPAY_PAYMENT_MODE = 'simulation';
  }
});

test('bloquea ambiente real, comercio ajeno y conversiones con pérdida', async () => {
  const {bank,counts} = fixture();
  await assert.rejects(bank.createPayment({...attempt,environment:'live'},payer));
  await assert.rejects(bank.createPayment({...attempt,merchantId:'otro'},payer));
  await assert.rejects(bank.createPayment(attempt,{...payer,document:'012345'}));
  assert.equal(counts().starts,0);
});
