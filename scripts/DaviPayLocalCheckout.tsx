/**
 * Fase 14.9. Checkout de dos pasos exclusivo del lanzador local. Usa el formulario de la tienda,
 * tarifas COP y validación de tarjeta con un doble local. Sin carrito remoto, SDK externo ni cobros.
 */
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, Check, CreditCard, Landmark, Smartphone, ShoppingBag } from 'lucide-react';
import { CheckoutShippingForm } from '@/components/checkout/CheckoutShippingForm';
import type { CheckoutFormData } from '@/components/checkout/checkout-types';
import { COLOMBIA_COMPLETA } from '@/app/lib/colombia';
import { getCostoEnvioCheckout } from '@/app/lib/checkout-config';
import { normalizeDocumentoCliente, normalizeNombreCliente, validarNombreCompleto } from '@/app/lib/utils';
import { DaviPayCardForm } from '@/modules/payments/adapters/davipay/DaviPayCardForm';
import type { PaymentMethod } from '@/modules/payments/core/attempt';

const demo: CheckoutFormData = {
  nombre:'PRUEBA LOCAL', email:'local@example.invalid', telefono:'3000000000', documento_cliente:'00000000',
  departamento:'Cesar', ciudad:'Valledupar', direccion:'Calle de prueba 123', barrio:'Centro', apartamento:'',
};
const methods = [
  { id:'CARD', name:'Tarjeta', icon:CreditCard },
  { id:'PSE', name:'PSE / Nequi', icon:Landmark },
  { id:'DAVIPLATA', name:'DaviPlata', icon:Smartphone },
] as const satisfies readonly {id: PaymentMethod; name:string; icon:typeof CreditCard}[];
const money = (value:number) => '$' + value.toLocaleString('es-CO');
const box = 'rounded-3xl bg-white p-5 shadow-sm ring-1 ring-ink/5 md:p-8';
const control = 'mt-2 block w-full rounded-2xl bg-cream p-4 ring-1 ring-ink/10';
const example = '4242424242424242';
const sdk = {
  setPublicKey() { /* Sin credenciales en la demostración. */ },
  token: { create(form: HTMLFormElement, done: (error: unknown, token?: unknown) => void) {
    const number = form.querySelector<HTMLInputElement>('[data-epayco="card[number]"]');
    if (number?.value !== example) return done(true);
    done(null,'sim_local');
  }},
};

function Payment() {
  const [method,setMethod] = useState<(typeof methods)[number]['id']>('CARD');
  const [ready,setReady] = useState(false);
  return <>
    <h2 className="mb-5 text-2xl font-bold">Medio de pago</h2>
    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Medios de pago">
      {methods.map(({id,name,icon:Icon}) => <button key={id} type="button" aria-pressed={method===id}
        onClick={() => { if (method!==id) {setReady(false); setMethod(id);} }}
        className="grid justify-items-center gap-2 rounded-2xl border border-ink/15 px-1 py-4 text-sm font-semibold aria-pressed:border-ink aria-pressed:bg-brand-accent/50">
        <Icon size={22}/>{name}</button>)}
    </div>
    <div key={method} className="mt-6 space-y-4">
      {ready ? <p role="status" className="flex items-center gap-2 rounded-2xl bg-cream p-4">
        <Check className="shrink-0"/>Datos de prueba validados. No se realizó ningún cobro.</p>
      : method==='CARD' ? <>
        <p className="rounded-2xl bg-cream p-4 text-sm">Usa la tarjeta de prueba <strong>{example}</strong> con vencimiento 12/{new Date().getFullYear()+2} y código 123. Puedes usar Prueba Local y local@example.invalid.</p>
        <DaviPayCardForm publicKey="sim_local" sdk={sdk} wrapForm={form=>form} onToken={()=>setReady(true)}/>
      </> : <form className="grid gap-5" onSubmit={event=>{event.preventDefault();setReady(true);}}>
        {method==='PSE' ? <>
          <label>Entidad financiera<select className={control} required defaultValue="">
            <option value="" disabled>Elige una entidad</option><option>Nequi</option><option>Banco de prueba</option>
          </select></label>
          <label>Tipo de persona<select className={control}><option>Natural</option><option>Jurídica</option></select></label>
        </> : <label>Celular DaviPlata<input className={control} required type="tel" inputMode="numeric"
          pattern="3[0-9]{9}" maxLength={10} defaultValue={demo.telefono} autoComplete="off"/></label>}
        <button className="rounded-full bg-ink p-4 font-bold text-white">Validar datos</button>
      </form>}
      {ready && <button className="underline" onClick={()=>setReady(false)}>Editar datos de pago</button>}
    </div>
  </>;
}

type Item = { nombre:string; precio:number; quantity:number };
function LocalCheckout({item}:{item:Item}) {
  const [form,setForm] = useState(demo);
  const [pay,setPay] = useState(false);
  const [error,setError] = useState('');
  const shipping = getCostoEnvioCheckout(form.ciudad);
  const subtotal = item.precio * item.quantity;
  function change(event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
    const {name,value} = event.currentTarget;
    setError('');
    if (name==='departamento') setForm({...form,departamento:value,ciudad:COLOMBIA_COMPLETA[value][0]});
    else setForm({...form,[name]:name==='documento_cliente' ? normalizeDocumentoCliente(value) : value});
  }
  function step(payment:boolean) {
    setPay(payment);
    window.scrollTo(0,0);
  }
  function next(event:FormEvent) {
    event.preventDefault();
    const issue = validarNombreCompleto(form.nombre);
    if (issue) return setError(issue);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return setError('Revisa el correo electrónico.');
    if (!/^3\d{9}$/.test(form.telefono)) return setError('Ingresa un celular colombiano de 10 dígitos.');
    if (form.documento_cliente.length<6) return setError('Ingresa al menos 6 dígitos en el documento.');
    if (!form.direccion.trim() || !form.barrio.trim()) return setError('Completa la dirección y el barrio.');
    setForm({...form,nombre:normalizeNombreCliente(form.nombre)});
    step(true);
  }
  return <main className="mx-auto max-w-5xl px-4 pb-16 pt-6 text-ink md:pt-10">
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 pb-5">
      <span className="font-serif text-3xl italic">Soft Lingerie</span>
      <span className="rounded-full bg-brand-accent px-4 py-2 text-sm font-semibold">DaviPay · Simulación local</span>
    </header>
    <h1 className="text-3xl font-bold tracking-tight md:text-4xl">Finalizar compra</h1>
    <p className="mb-6 mt-2 text-brand-dark">Usa solo datos ficticios. Esta prueba no genera pedidos ni cobros.</p>
    <div className="grid items-start gap-6 md:grid-cols-[1.55fr_1fr]">
      <section className={box+' min-w-0'}>
        <div className="mb-6 flex items-center gap-3 text-sm font-semibold">
          <span className={pay?'text-brand-dark':'rounded-full bg-ink px-4 py-2 text-white'}>1. Envío</span>
          <span className="h-px w-8 bg-brand-secondary"/>
          <span className={pay?'rounded-full bg-ink px-4 py-2 text-white':'text-brand-dark'}>2. Pago</span>
        </div>
        {pay ? <>
          <button className="mb-5 flex items-center gap-2 text-sm underline" onClick={()=>step(false)}>
            <ArrowLeft size={16}/>Editar envío</button>
          <Payment/>
        </> : <>
          <CheckoutShippingForm formData={form} ciudadesDisponibles={COLOMBIA_COMPLETA[form.departamento]}
            onFieldChange={change} onSubmit={next} loading={false} cartEmpty={false}/>
          {error && <p className="mt-3 text-red-700" role="alert">{error}</p>}
        </>}
      </section>
      <aside className={box+' order-first md:sticky md:top-5 md:order-last'}>
        <h2 className="mb-5 flex items-center gap-2 text-xl font-bold"><ShoppingBag size={21}/>Tu pedido</h2>
        <div className="flex justify-between gap-2"><span>{item.quantity} × {item.nombre}</span><span>{money(subtotal)}</span></div>
        <div className="mt-3 flex justify-between gap-2 text-brand-dark"><span>Envío a {form.ciudad}</span><span>{money(shipping)}</span></div>
        <div className="mt-5 flex justify-between border-t border-ink/10 pt-5 text-xl font-bold" aria-live="polite">
          <span>Total COP</span><span>{money(subtotal+shipping)}</span></div>
      </aside>
    </div>
  </main>;
}
const root = document.getElementById('root')!;
createRoot(root).render(<LocalCheckout item={JSON.parse(root.dataset.item!)}/>);
