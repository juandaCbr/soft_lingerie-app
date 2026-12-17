// Fase 14.11. Exponer el resumen administrativo al lanzador local sin cargar otro paquete.
export { paymentSummary } from '../modules/payments/admin/summary';
// Fase 14.10. Orquestación exclusiva del lanzador local. Los adaptadores ensayan los desafíos
// y el simulador de Node resuelve el resultado. Sin datos personales, red externa ni escrituras.
import { simulator } from '../tests/payments/simulator/provider';
import { assertSimulation } from '../modules/payments/adapters/davipay/policy';
import { cardTestCreator } from '../modules/payments/adapters/davipay/card';
import { pseTestCreator } from '../modules/payments/adapters/davipay/pse';
import { daviplataTestCreator } from '../modules/payments/adapters/davipay/daviplata';
import { cop } from '../modules/payments/core/money';
import { CHECKOUT_ENVIO } from '../app/lib/checkout-config';
import type { PaymentAttempt } from '../modules/payments/core/attempt';

const channels = ['CARD','PSE','NEQUI','DAVIPLATA'] as const;
const cases = ['aprobado','rechazado','espera','sin-respuesta','error','cancelado'] as const;
type Channel = typeof channels[number];
type Scenario = typeof cases[number];
type Selection = {channel:Channel; scenario:Scenario; shipping:'local'|'national'};
type Result = { status:string; total:number; reason?:string };
type Attempt = { signature:string; start:Promise<Result>; confirm?:Promise<Result>; check?:Promise<Result> };

async function challenge(attempt:PaymentAttempt, channel:Channel) {
  const {merchantId} = attempt;
  if (channel==='CARD') {
    const card = cardTestCreator({merchantId,
      async process({invoice,value,currency,testMode}) {
        return {success:true,data:{transaction:{data:{invoice,value,currency,testMode,
          franquicia:'VISA','3DS':'sim_demo',ref_payco:'101',cc_network_response:'sim_local'}}}};
      },
      async validate3ds() { return {}; },
    });
    const {outcome} = await card.createPayment(attempt,{token:card.tokenize('success')});
    if (outcome.status!=='ACTION_REQUIRED' || outcome.action.type!=='AUTHENTICATE') throw Error();
    const id = outcome.action.challengeId;
    return () => card.authenticate(id);
  }
  if (channel==='DAVIPLATA') {
    const wallet = daviplataTestCreator({merchantId,
      async create(_,body) {
        return {success:true,data:{transaction:{refPayco:'102',invoice:body.invoice,value:Number(body.value),
          currency:'COP',franchise:'DP',estatus:'Pendiente',testMode:true,idSessionToken:'sim_local'}}};
      },
      async confirm() { return {}; },
    });
    const {outcome} = await wallet.createPayment(attempt,{docType:'CC',document:'12345678',
      name:'Prueba',phone:'3000000000',city:'Valledupar',address:'Ejemplo'});
    if (outcome.status!=='ACTION_REQUIRED' || outcome.action.type!=='AUTHENTICATE') throw Error();
    const id = outcome.action.challengeId;
    return () => wallet.confirmOtp(id,'001234');
  }
  const pse = pseTestCreator({merchantId,bankOrigins:['https://bank.example.test'],
    urlResponse:'https://example.test/volver',urlConfirmation:'https://example.test/confirmar',
    banks:async()=>[{code:'1234',name:'NEQUI'},{code:'5678',name:'Banco de prueba'}],
    async simulate(_,body) {
      return {success:true,data:{factura:body.invoice,moneda:'COP',valor:Number(body.value),
        estado:'Pendiente',urlbanco:'https://bank.example.test/pse'}};
    },
  });
  const {outcome} = await pse.createPayment(attempt,{bank:channel==='NEQUI'?'1234':'5678',
    docType:'CC',docNumber:'12345678',name:'Persona',lastName:'Prueba',
    email:'demo@example.test',cellPhone:'3000000000',ip:'192.0.2.2'});
  if (outcome.status!=='ACTION_REQUIRED' || outcome.action.type!=='REDIRECT') throw Error();
  // El portal ficticio se representa dentro del checkout. Nunca devolver la URL del banco.
  return async () => undefined;
}

function createAttempt(id:string, selection:Selection, subtotal:number) {
  const {channel,scenario,shipping} = selection;
  const total = cop(subtotal+(shipping==='local'?CHECKOUT_ENVIO.costoCiudadLocal:CHECKOUT_ENVIO.costoNacional)).pesos;
  const flow = simulator(scenario);
  const attempt: PaymentAttempt = {provider:'davipay',environment:'test',merchantId:'demo',
    method:channel==='NEQUI'?'PSE':channel,orderReference:'demo-order-'+id,attemptReference:'demo-'+id,amount:cop(total)};
  const key = {...flow.provider.account,attemptReference:attempt.attemptReference};
  const action = challenge(attempt,channel);
  const state:Attempt = {signature:JSON.stringify([channel,scenario,shipping]),
    start:action.then(()=>({status:'ACTION_REQUIRED',total}))};
  async function read() {
    const {outcome} = await flow.provider.getPaymentStatus(key);
    return {status:outcome.status,total,reason:outcome.status==='PENDING'?outcome.reason:undefined};
  }
  return {state, async finish() {
    await (await action)();
    // Un desafío completado no implica aprobación. Consultar el mismo intento ficticio.
    await flow.provider.createPayment({...attempt,...flow.provider.account},undefined);
    return read();
  }, async advance() {
    flow.advance();
    return read();
  }};
}

export function localSimulation(subtotal:number) {
  assertSimulation();
  const attempts = new Map<string,ReturnType<typeof createAttempt>>();
  return async (input:unknown):Promise<Result> => {
    assertSimulation();
    if (!input || typeof input!=='object' || Array.isArray(input)) throw Error();
    const {id,op,channel,scenario,shipping} = input as Partial<Selection> & {id?:string;op?:string};
    if (typeof id!=='string'|| !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) throw Error();
    let run = attempts.get(id);
    if (op==='start') {
      if (Object.keys(input).length!==5 || !channel || !channels.includes(channel) ||
          !scenario || !cases.includes(scenario) || (shipping!=='local' && shipping!=='national')) throw Error();
      if (!run) {
        if (attempts.size>=500) throw Error();
        run = createAttempt(id,{channel,scenario,shipping},subtotal);
        attempts.set(id,run);
      }
      if (run.state.signature!==JSON.stringify([channel,scenario,shipping])) throw Error();
      return run.state.check ?? run.state.confirm ?? run.state.start;
    }
    if (!run || Object.keys(input).length!==2) throw Error();
    const {state} = run;
    // Compartir la promesa incluso si se reciben dos confirmaciones simultáneas.
    if (op==='confirm') return state.check ?? (state.confirm ??= run.finish());
    if (op==='check' && state.confirm && (await state.confirm).status==='PENDING') return state.check ??= run.advance();
    throw Error();
  };
}
