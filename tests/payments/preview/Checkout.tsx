/**
 * Fase 11. Vista React aislada con tarifas del checkout y estados del núcleo.
 * Solo ejemplos en memoria. Sin formularios sensibles, carrito real, SDK ni solicitudes externas.
 */
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Building2, CreditCard, Smartphone, CheckCircle2, Truck, ShoppingBag } from 'lucide-react';
import { getCostoEnvioCheckout } from '../../../app/lib/checkout-config';
import type { PaymentMethod } from '../../../modules/payments/core/attempt';
import { nextCheckoutStep, pendingVerification, type PaymentOutcome } from '../../../modules/payments/core/outcome';

const methods = [
  { id: 'CARD', label: 'Tarjeta', icon: CreditCard, detail: 'Visa de prueba ···· 4242', action: 'Autenticación 3D Secure' },
  { id: 'PSE', label: 'PSE', icon: Building2, detail: 'Cuenta de ahorros · Persona natural', action: 'Portal bancario de prueba' },
  { id: 'DAVIPLATA', label: 'DaviPlata', icon: Smartphone, detail: 'Celular de prueba ···· 1234', action: 'Confirmación con código de prueba' },
] as const satisfies readonly { id: PaymentMethod; label: string; icon: typeof CreditCard; detail: string; action: string }[];
const addresses = [
  ['Valledupar', 'Cesar', 'Carrera 10 # 12-34'],
  ['Bogotá', 'Bogotá D. C.', 'Calle 80 # 15-20'],
];
const subtotal = 69000;
const money = (amount: number) => '$' + amount.toLocaleString('es-CO');
const primary = 'w-full rounded-2xl bg-ink text-white px-4 py-4 font-semibold hover:bg-brand-dark';
const secondary = 'w-full underline underline-offset-4 py-3 font-semibold';
const select = 'block mt-2 rounded-xl bg-white ring-1 ring-ink/25 w-full p-3';
const panel = 'rounded-[2rem] bg-white p-5 sm:p-8 shadow-sm space-y-5';
type Stage = 'shipping' | 'payment' | 'bank' | 'processing' | 'verify' | 'approved' | 'declined';
const titles = { shipping: 'Datos de envío', payment: 'Elige cómo pagar', bank: 'Confirma tu pago',
  processing: 'Consultando el pago…', verify: 'Pago por verificar', approved: 'Pago aprobado', declined: 'Pago rechazado' };

function Checkout() {
  const [stage, setStage] = useState<Stage>('shipping');
  const [address, setAddress] = useState(0);
  const [method, setMethod] = useState<typeof methods[number]>(methods[0]);
  const [bank, setBank] = useState('Nequi');
  const [scenario, setScenario] = useState('approved');
  const [city, department, street] = addresses[address];
  const shipping = getCostoEnvioCheckout(city);
  const total = money(subtotal + shipping);
  const title = useRef<HTMLHeadingElement>(null);
  const [attempt, setAttempt] = useState(0);
  const locked = useRef(false);
  const isShipping = stage === 'shipping';

  useEffect(() => {
    title.current?.focus();
    if (stage !== 'processing') return;
    // El retorno solo inicia una consulta simulada. Nunca crea otro intento.
    const timer = window.setTimeout(() => {
      const result: PaymentOutcome = scenario === 'pending' ? pendingVerification :
        { status: scenario === 'approved' ? 'APPROVED' : 'DECLINED' };
      setStage(nextCheckoutStep(result).type === 'VERIFY' ? 'verify' :
        result.status === 'APPROVED' ? 'approved' : 'declined');
    }, 650);
    return () => window.clearTimeout(timer);
  }, [stage, scenario]);

  function start() {
    if (locked.current) return;
    locked.current = true;
    setAttempt(n => n + 1);
    setStage('bank');
  }

  return <main className="mx-auto max-w-5xl px-4 py-7 text-ink sm:px-8">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 pb-5">
      <span className="font-serif text-3xl italic">Soft Lingerie</span>
      <span className="rounded-full bg-brand-accent px-4 py-2 text-sm font-semibold">Prueba local · Sin cobros</span>
    </header>
    <ol className="flex items-center gap-3 py-7 font-semibold">
      <li aria-current={isShipping ? 'step' : undefined}>1. Envío</li>
      <li aria-hidden className="h-px w-10 bg-brand-secondary" />
      <li aria-current={!isShipping ? 'step' : undefined} className={isShipping ? 'text-brand-dark' : ''}>2. Pago</li>
    </ol>
    <div className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
      <section className={panel}>
        <h1 ref={title} tabIndex={-1} className="text-3xl font-bold tracking-tight outline-none">{titles[stage]}</h1>
        {isShipping && <>
          <p>Laura Pérez<br />laura@example.com</p>
          <fieldset className="space-y-3">
            <legend className="mb-3 font-semibold">Selecciona una dirección de ejemplo</legend>
            {addresses.map(([name, region, line], i) => <label key={name} className="flex items-center gap-3 rounded-2xl border border-ink/20 p-4 has-checked:bg-cream has-checked:border-ink">
              <input type="radio" name="address" checked={address === i} onChange={() => setAddress(i)} />
              <span><strong>{name}, {region}</strong><br />{line}</span>
            </label>)}
          </fieldset>
          <button className={primary} onClick={() => setStage('payment')}>Continuar al pago</button>
        </>}
        {stage === 'payment' && <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{street} · {city}</span>
            <button className="underline py-2" onClick={() => setStage('shipping')}>Editar envío</button>
          </div>
          <fieldset className="space-y-3">
            <legend className="sr-only">Método de pago</legend>
            {methods.map(item => <div key={item.id} className={'rounded-2xl border p-4 ' + (method === item ? 'border-ink bg-cream' : 'border-ink/20')}>
              <label className="flex items-center gap-3 font-semibold">
                <input type="radio" name="method" checked={method === item} onChange={() => setMethod(item)} />
                <item.icon aria-hidden size={21} />{item.label}
              </label>
              {method === item && <div className="mt-3 text-sm">
                {item.detail}
                {item.id === 'PSE' && <label className="block mt-3">Entidad de prueba
                  <select className={select} value={bank} onChange={e => setBank(e.target.value)}>
                    <option>Nequi</option><option>Banco de prueba</option>
                  </select>
                </label>}
              </div>}
            </div>)}
          </fieldset>
          <button className={primary} onClick={start}>Simular pago de {total}</button>
        </>}
        {stage === 'bank' && <>
          <p><strong>{method.action}</strong><br />{method.id === 'PSE' ? bank : method.detail} · {total}</p>
          <label className="block">Resultado de la consulta simulada
            <select className={select} value={scenario} onChange={e => setScenario(e.target.value)}>
              <option value="approved">Aprobado</option><option value="declined">Rechazado</option>
              <option value="pending">Sin respuesta</option>
            </select>
          </label>
          <button className={primary} onClick={() => setStage('processing')}>
            {method.id === 'PSE' ? 'Simular regreso del banco' : method.id === 'CARD' ? 'Simular validación 3DS' : 'Simular confirmación del código'}
          </button>
          <button className={secondary} onClick={() => setStage('verify')}>Salir sin confirmar</button>
        </>}
        {stage === 'processing' && <p role="status">Espera mientras verificamos la referencia de prueba.</p>}
        {stage === 'verify' && <>
          <p>No pudimos confirmar el resultado. Evita pagar de nuevo mientras verificamos este intento.</p>
          <button className={primary} onClick={() => { setScenario('approved'); setStage('processing'); }}>Simular consulta con aprobación</button>
        </>}
        {stage === 'approved' && <>
          <CheckCircle2 aria-hidden size={38} />
          <p>Simulaste un pago de {total} con {method.label}. No se creó ningún pedido.</p>
          <button className={secondary} onClick={() => window.location.reload()}>Reiniciar demostración</button>
        </>}
        {stage === 'declined' && <>
          <p>El banco de prueba rechazó el pago. Puedes elegir otro método.</p>
          <button className={primary} onClick={() => { locked.current = false; setScenario('approved'); setStage('payment'); }}>Volver a métodos de pago</button>
        </>}
        {stage !== 'shipping' && stage !== 'payment' && <p className="text-sm">Referencia de prueba · DEMO-{attempt}</p>}
      </section>
      <aside className={panel}>
        <h2 className="text-2xl font-bold">Tu selección</h2>
        <div className="flex items-center gap-3"><ShoppingBag aria-hidden /><span>Conjunto de encaje<br />Talla M · 1 unidad</span></div>
        <div className="flex justify-between border-t border-ink/10 pt-4">Subtotal <span>{money(subtotal)}</span></div>
        <div className="flex justify-between gap-2"><span><Truck aria-hidden size={18} className="inline" /> Envío a {city}</span><span>{money(shipping)}</span></div>
        <div className="rounded-3xl bg-ink p-5 text-white" aria-live="polite">Total con envío
          <p className="text-3xl font-bold">{total} <small className="text-sm">COP</small></p>
        </div>
        <p className="text-sm text-brand-dark">{department} · Datos ficticios. Al recargar se reinicia la simulación.</p>
      </aside>
    </div>
  </main>;
}

createRoot(document.getElementById('root')!).render(<Checkout />);
