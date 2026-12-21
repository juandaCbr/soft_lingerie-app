// Tras fase 7. Numeración visible de pedidos en Supabase. Conservar referencias de pago e historial.
// SC1. Tras una apertura incierta conservar la verificación sin reservar otra sesión desde el botón.
// L2. Enviar la referencia al retorno del SDK sin incluir la ciudad del comprador.
// SC1. Comprobar con el servidor el ambiente de la sesión antes de abrir el SDK.
// SC1. Exigir confirmación para la sesión real y evitar reabrirla. El servidor impone el límite global.
// SC1. Extraer solo la referencia del SDK. Un reintento reutiliza el pedido firmado, nunca la sesión anterior.
// SC1. Botón del checkout alojado. Usa el SDK v2 oficial y la sesión privada del pedido.
// Nunca recibe tarjetas ni toma la respuesta del navegador como aprobación.
'use client';
import Script from 'next/script';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

// El evento no acredita un cobro. Solo permite consultar la referencia en el servidor.
function browserReference(value:unknown):string {
  const candidates:unknown[] = [value];
  if (value && typeof value==='object') {
    const result = value as Record<string,unknown>;
    const data = result.data as Record<string,unknown> | undefined;
    candidates.push(result.ref_payco,data?.ref_payco,result.x_ref_payco,data?.x_ref_payco);
  }
  for (const ref of candidates) {
    if ((typeof ref==='string' || (typeof ref==='number' && Number.isSafeInteger(ref))) &&
        /^[\w-]{1,128}$/.test(String(ref))) return String(ref);
  }
  return '';
}

type Session = {sessionId:string;test:boolean};
type SDK = { checkout:{configure(options:Session & {type:'onpage'}):{
  setHooks(hooks:{onResponse:(value:unknown)=>void;onClosed:()=>void;onErrors:()=>void}):void;
  open():void;
}}};

export function SmartCheckout({numeroPedido,reference,total,edit,pilot=false,live=false}:{numeroPedido?:number|null;live?:boolean;pilot?:boolean;reference:string;total:number;edit?:()=>void}) {
  const router = useRouter();
  const active = useRef(false);
  const session = useRef<Session|null>(null);
  const [ready,setReady] = useState(false);
  const [consumed,setConsumed] = useState(false);
  const [checkOnly,setCheckOnly] = useState(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [started,setStarted] = useState(false);
  const destination = '/gracias?smart=1&ref='+encodeURIComponent(reference);
  async function pay() {
    if (active.current || consumed || checkOnly || (pilot && session.current)) return;
    if (pilot && !window.confirm('Compra real en Soft Lingerie por $7.500 COP con envío. Se permite una sola sesión. ¿Abrir DaviPay para pagar por PSE?')) return;
    active.current=true;
    setBusy(true);
    setStarted(true);
    setMessage('');
    const close = () => {active.current=false;setBusy(false);};
    try {
      const sdk = (window as Window & {ePayco?:SDK}).ePayco;
      if (!sdk?.checkout?.configure) throw Error();
      if (!session.current) {
        const response = await fetch('/api/davipay/session',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(pilot ? {reference,pilotConfirmed:true} : live ? {reference,live:true} : {reference}),signal:AbortSignal.timeout(30000)});
        const body = await response.json();
        if (body.maintenance) {router.replace('/mantenimiento');return;}
        if (!response.ok || !body.sessionId || typeof body.test!=='boolean') {
          if (body.retry===true) setStarted(false);
          else if (response.status===409 || response.status>=500 || response.ok) setCheckOnly(true);
          setMessage(body.error || 'No se pudo preparar el pago. Consulta tu pedido.');
          close();return;
        }
        if (body.test===(pilot || live)) throw Error();
        if (pilot) setConsumed(true);
        session.current={sessionId:body.sessionId,test:body.test};
      }
      const checkout = sdk.checkout.configure({...session.current,type:'onpage'});
      checkout.setHooks({
        onResponse(value) {
          const ref = browserReference(value);
          // Forzar una consulta nueva incluso si el segundo retorno tampoco trae referencia.
          const retry = edit ? '' : '&consulta='+Date.now();
          router.replace(destination+retry+(ref?'&ref_payco='+encodeURIComponent(ref):''));
        },
        onClosed:close,
        onErrors(){close();setMessage('DaviPay no completó el proceso. Consulta el estado antes de volver a pagar.');},
      });
      checkout.open();
    } catch {
      if (!session.current) setCheckOnly(true);
      close();
      setMessage('No pudimos abrir DaviPay. Si autorizaste el pago, verifica el pedido antes de reintentar.');
    }
  }
  return <section className="space-y-6">
    <Script src="https://checkout.epayco.co/checkout-v2.js" strategy="afterInteractive"
      onReady={()=>setReady(true)} onError={()=>setMessage('No se pudo cargar DaviPay. Recarga la página.')}/>
    <h2 className="text-2xl font-bold">Paga con DaviPay</h2>
    {pilot ? <p role="alert" className="font-semibold">Pago real por $7.500 COP con envío. Elige PSE. Si cierras la ventana, verifica el pedido antes de continuar.</p> :
      <p>Elige tu medio de pago en la ventana segura de DaviPay.</p>}
    <button disabled={!ready||busy||consumed||checkOnly} onClick={pay} className="w-full rounded-full bg-ink p-4 font-bold text-white disabled:opacity-50">
      {checkOnly?'Pendiente de verificación':consumed?'Sesión real reservada':busy?'Abriendo DaviPay…':'Pagar $'+total.toLocaleString('es-CO')+' COP'}</button>
    {message && <p role="alert">{message}</p>}
    {started ? <a href={destination} className="block underline">Verificar mi pago</a> :
      edit && <button onClick={edit} className="underline">Editar envío</button>}
    <p className="break-all text-sm">Pedido {numeroPedido ? '#' + numeroPedido : reference}</p>
  </section>;
}
