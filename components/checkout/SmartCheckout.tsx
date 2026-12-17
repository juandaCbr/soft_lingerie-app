// SC1. Botón del checkout alojado. Usa el SDK v2 oficial y la sesión privada del pedido.
// Nunca recibe tarjetas ni toma la respuesta del navegador como aprobación.
'use client';
import Script from 'next/script';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

type Session = {sessionId:string;test:boolean};
type SDK = { checkout:{configure(options:Session & {type:'onpage'}):{
  setHooks(hooks:{onResponse:(value:unknown)=>void;onClosed:()=>void;onErrors:()=>void}):void;
  open():void;
}}};

export function SmartCheckout({reference,total,city,edit}:{reference:string;total:number;city:string;edit:()=>void}) {
  const router = useRouter();
  const active = useRef(false);
  const session = useRef<Session|null>(null);
  const [ready,setReady] = useState(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [started,setStarted] = useState(false);
  const destination = '/gracias?smart=1&ref='+encodeURIComponent(reference)+'&city='+encodeURIComponent(city);
  async function pay() {
    if (active.current) return;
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
          body:JSON.stringify({reference}),signal:AbortSignal.timeout(30000)});
        const body = await response.json();
        if (body.maintenance) {router.replace('/mantenimiento');return;}
        if (!response.ok || !body.sessionId || typeof body.test!=='boolean') {
          setMessage(body.error || 'No se pudo preparar el pago. Consulta tu pedido.');
          close();return;
        }
        session.current={sessionId:body.sessionId,test:body.test};
      }
      const checkout = sdk.checkout.configure({...session.current,type:'onpage'});
      checkout.setHooks({
        onResponse(value) {
          const data = value as {ref_payco?:unknown;x_ref_payco?:unknown}|null;
          const ref = String(data?.ref_payco??data?.x_ref_payco??'');
          router.replace(destination+(/^[\w-]{1,128}$/.test(ref)?'&ref_payco='+encodeURIComponent(ref):''));
        },
        onClosed:close,
        onErrors(){close();setMessage('DaviPay no completó el proceso. Consulta el estado antes de volver a pagar.');},
      });
      checkout.open();
    } catch {
      close();
      setMessage('No pudimos abrir DaviPay. Si autorizaste el pago, verifica el pedido antes de reintentar.');
    }
  }
  return <section className="space-y-6">
    <Script src="https://checkout.epayco.co/checkout-v2.js" strategy="afterInteractive"
      onReady={()=>setReady(true)} onError={()=>setMessage('No se pudo cargar DaviPay. Recarga la página.')}/>
    <h2 className="text-2xl font-bold">Paga con DaviPay</h2>
    <p>Elige tu medio de pago en la ventana segura de DaviPay.</p>
    <button disabled={!ready||busy} onClick={pay} className="w-full rounded-full bg-ink p-4 font-bold text-white disabled:opacity-50">
      {busy?'Abriendo DaviPay…':'Pagar $'+total.toLocaleString('es-CO')+' COP'}</button>
    {message && <p role="alert">{message}</p>}
    {started ? <a href={destination} className="block underline">Verificar mi pago</a> :
      <button onClick={edit} className="underline">Editar envío</button>}
    <p className="break-all text-sm">Pedido {reference}</p>
  </section>;
}
