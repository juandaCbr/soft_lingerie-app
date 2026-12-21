// SC1. Clasificar la apertura en Apify sin almacenar cuerpos ni inferir rechazo de un timeout.
// SC1. Contrastar el ambiente de Apify con el registro de pago. Rechazar valores desconocidos.
// SC1. El proceso de la cola usa una sola lectura de Apify por turno. Supabase programa el siguiente.
// SC1. Distinguir respuesta y estado de DaviPay en consultas verificadas. El código 2 solo no acredita cancelación.
// SC1. Reconsultar solo lecturas temporales de Apify. Cancelada exige estado 11 y evidencia coherente.
// SC1. Verificar el aviso con el detalle autenticado de Apify. Sin datos completos no se acredita la venta.
// SC1. Separar la clave de consulta del identificador firmado de DaviPay. Nunca inferir el estado del retorno.
// SC1. Contrastar referencias y estados del proveedor. Un error HTTP o lógico nunca habilita otro pago.
// Smart Checkout SC1. Adaptador de sesiones y comprobación independiente en ePayco.
// Usa autenticación Apify y COP del motor. No registrar respuestas, llaves ni sesiones.
import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { SmartConfig } from '../../server/smart-config';
import { authenticate } from './auth';
import { requestDetail } from './detail-transport';
import { reportVerification, VerificationError } from './verification-error';
import type { PaymentObservation } from '../../core/attempt';
import { cop } from '../../core/money';

const options = () => ({cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)} as const);
export const validPayco = (ref:unknown):ref is string => typeof ref==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(ref);
export const validInvoice = (invoice:string) => /^SC-[0-9a-f]{32}$/.test(invoice);

export class SessionFailure extends Error {
  constructor(readonly reason:'auth'|'validation'|'transport'|'http'|'json'|'invalid', readonly http?:number) {
    super(reason);
  }
}

export async function openSession(config:SmartConfig, invoice:string, order:string, amount:number) {
  if (!validInvoice(invoice)) throw Error('Factura inválida');
  const bearer = await authenticate(config,fetch).catch(()=>{throw new SessionFailure('auth');});
  const response = await fetch('https://apify.epayco.co/payment/session/create',{
    ...options(),method:'POST',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},
    body:JSON.stringify({checkout_version:'2', name:'Soft Lingerie',description:'Compra en Soft Lingerie',
      currency:'COP',amount:cop(amount).pesos,invoice,country:'CO',lang:'ES',uniqueTransactionPerBill:true,
      response:config.origin+'/gracias?smart=1&ref='+encodeURIComponent(order),
      confirmation:config.origin+'/api/davipay/confirmation',method:'GET'}),
  }).catch(()=>{throw new SessionFailure('transport');});
  if (!response.ok && response.status!==400 && response.status!==422) {
    throw new SessionFailure('http',response.status);
  }
  const body = await response.json().catch(()=>{throw new SessionFailure('json',response.status);});
  // Solo aceptar un rechazo explícito sin datos de sesión. Un HTTP aislado no basta.
  if (!response.ok && body?.success===false && body.data==null && body.sessionId==null) {
    throw new SessionFailure('validation',response.status);
  }
  const id = body?.data?.sessionId;
  if (!response.ok || body?.success!==true || !validPayco(id)) throw new SessionFailure('invalid',response.status);
  return {sessionId:id,test:config.test};
}

export function signedNotice(config:SmartConfig, fields:URLSearchParams) {
  for (const key of fields.keys()) if (fields.getAll(key).length!==1) return null;
  const get = (key:string)=>fields.get(key)??'';
  const ref = get('x_ref_payco'), tx = get('x_transaction_id'), amount = get('x_amount');
  const invoice = get('x_id_invoice'), signature = get('x_signature');
  if (!validPayco(ref) || !validPayco(tx) || !validInvoice(invoice) ||
      get('x_cust_id_cliente')!==config.merchantId || get('x_currency_code')!=='COP' ||
      !/^[1-9]\d{0,15}(\.00?)?$/.test(amount) || !/^[a-f0-9]{64}$/i.test(signature)) return null;
  const hash = createHash('sha256').update([config.merchantId,config.signingKey,ref,tx,amount,'COP'].join('^')).digest();
  if (!timingSafeEqual(hash,Buffer.from(signature,'hex'))) return null;
  return {paymentRef:ref,tx,invoice,amount:Number(amount)};
}

// No aceptar estados contradictorios aunque uno de los campos indique éxito.
function verifiedOutcome(d: Record<string, unknown>): PaymentObservation['outcome'] {
  const pending = {status:'PENDING',reason:'VERIFICATION_REQUIRED'} as const;
  const label = d.x_response;
  if (label !== 'Aceptada' && label !== 'Rechazada' && label !== 'Fallida' && label !== 'Cancelada') return pending;
  const stateCode = {Aceptada:'1',Rechazada:'2',Fallida:'4',Cancelada:'11'}[label];
  // La respuesta general 2 puede acompañar tanto a Rechazada (2) como a Cancelada (11).
  // Conservar la variante 11/11 y exigir que los dos alias de respuesta coincidan.
  const response = d.x_cod_response ?? d.x_cod_respuesta;
  if (label === 'Cancelada' && response == null) return pending;
  const responseCode = label === 'Cancelada' && String(response)==='2' ? '2' : stateCode;
  if ((label === 'Cancelada' || d.x_cod_transaction_state != null) &&
      String(d.x_cod_transaction_state) !== stateCode) return pending;
  if ([d.x_cod_response,d.x_cod_respuesta].some(value => value != null && String(value) !== responseCode) ||
      (d.x_respuesta != null && d.x_respuesta !== label) ||
      (d.x_transaction_state != null && d.x_transaction_state !== label && String(d.x_transaction_state) !== stateCode)) {
    return pending;
  }
  if (label === 'Aceptada') return {status:'APPROVED'};
  if (label === 'Cancelada') return {status:'CANCELLED'};
  return {status:label === 'Rechazada' ? 'DECLINED' : 'FAILED'};
}

// El retorno de 24 caracteres localiza la transacción. La consulta puede devolver solo
// x_ref_payco, que identifica el pago y debe coincidir con el aviso cuando está disponible.
function matchesReference(lookup:string, data:Record<string,unknown>, signedRef?:string):boolean {
  const raw = data.x_ref_payco;
  if (typeof raw !== 'string' && !(typeof raw === 'number' && Number.isSafeInteger(raw))) return false;
  const paymentRef = String(raw);
  if (!validPayco(paymentRef) || (signedRef != null && paymentRef !== signedRef)) return false;
  if (paymentRef === lookup) return true;
  if (data.ref_payco != null && data.ref_payco !== '') return data.ref_payco === lookup;
  // Sin eco del localizador, exigir el formato observado y el identificador numérico.
  // reconcile valida además la factura contra el pedido autorizado y el intento en Supabase.
  return /^[a-zA-Z0-9_-]{24}$/.test(lookup) && /^\d+$/.test(paymentRef);
}

// La firma del aviso no cubre estado ni factura. Consultar siempre al proveedor antes de aprobar.
export async function lookupSmart(config:SmartConfig, lookup:string, signedRef?:string):Promise<PaymentObservation> {
  if (!validPayco(lookup)) throw Error('Referencia inválida');
  const response = await fetch('https://secure.epayco.co/validation/v1/reference/'+lookup,{
    ...options(),headers:{Accept:'application/json','Content-Type':'application/json'}});
  if (!response.ok) throw Error('Consulta no disponible');
  const body = await response.json();
  // El proveedor puede responder HTTP 200 con status:false y data.description.
  if (!body || (body.success !== true && body.status !== true) ||
      (body.success != null && body.success !== true) || (body.status != null && body.status !== true)) {
    throw Error('Verificación no disponible');
  }
  return observation(config,body.data,lookup,signedRef);
}

function record(value:unknown):value is Record<string,unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Solo la referencia numérica cubierta por la firma puede iniciar esta consulta privada.
export async function lookupSignedDetail(config:SmartConfig, paymentRef:string, queued=false):Promise<PaymentObservation> {
  const numeric = Number(paymentRef);
  if (!/^[1-9]\d*$/.test(paymentRef) || !Number.isSafeInteger(numeric)) throw new VerificationError('reference');
  // Un único token por aviso. Nunca repetir la creación de sesión, el cobro ni escrituras desde aquí.
  let token:string | undefined;
  const waits = queued ? [] : [500,1500];
  for (let attempt=0; ; attempt++) {
    try {
      if (!token) {
        let http:number | undefined;
        try {
          token = await authenticate(config,async (url,init) => {
            const response = await fetch(url,{...init,signal:AbortSignal.timeout(4000)});
            http = response.status;
            return response;
          });
        } catch {
          throw new VerificationError('auth',http===undefined || http===408 || http===429 || http>=500,http);
        }
      }
      return readDetail(config,paymentRef,await requestDetail(token,numeric));
    } catch (error) {
      if (!(error instanceof VerificationError) || !error.temporary || attempt>=waits.length) throw error;
      reportVerification(error,true);
      await new Promise(resolve=>setTimeout(resolve,waits[attempt]));
    }
  }
}

function readDetail(config:SmartConfig,paymentRef:string,body:unknown):PaymentObservation {
  if (!record(body) || body.success !== true || !record(body.data)) throw new VerificationError('detail',true);
  const detail = body.data;
  if (!record(detail.log) || detail.log.x_cod_response == null) throw new VerificationError('log',true);
  // El resumen y el registro de la transacción deben corresponder al mismo pago y ambiente.
  if (String(detail.referencePayco)!==paymentRef || detail.test!==(config.test?1:2) ||
      detail.currency!=='COP' || !/^[1-9]\d{0,15}(\.00?)?$/.test(String(detail.amount))) throw new VerificationError('summary');
  const result = observation(config,detail.log,paymentRef,paymentRef);
  if (Number(detail.amount)!==result.amount.pesos) throw new VerificationError('amount');
  return result;
}

function observation(config:SmartConfig,d:unknown,lookup:string,signedRef?:string):PaymentObservation {
  if (!record(d) || String(d.x_cust_id_cliente)!==config.merchantId ||
      !matchesReference(lookup,d,signedRef) ||
      typeof d.x_id_invoice!=='string' || !validInvoice(d.x_id_invoice) || d.x_currency_code!=='COP' ||
      String(d.x_test_request).toLowerCase()!==String(config.test) ||
      !/^[1-9]\d{0,15}(\.00?)?$/.test(String(d.x_amount)) ||
      !validPayco(String(d.x_transaction_id??''))) throw new VerificationError('evidence');
  return { provider:'davipay-smart',environment:config.environment,merchantId:config.merchantId,
    attemptReference:d.x_id_invoice,transactionId:String(d.x_transaction_id),amount:cop(Number(d.x_amount)),
    outcome:verifiedOutcome(d) };
}
