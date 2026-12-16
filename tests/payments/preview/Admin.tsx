/**
 * Fase 12. Panel React local con historial ficticio y decisiones del núcleo.
 * El registro vive en memoria. Ninguna acción alcanza Supabase, inventario o proveedores.
 */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { paymentSummary } from '../../../modules/payments/admin/summary';
import { evaluateObservation } from '../../../modules/payments/core/observation';
import { cop } from '../../../modules/payments/core/money';
import type { CurrentAttempt } from '../../../modules/payments/core/attempt';

const labels = { UNKNOWN: 'Historial no disponible', REVIEW: 'Revisión requerida', STOCK: 'Stock pendiente',
  PAID: 'Venta pagada', MANUAL: 'Sin intentos', UNAPPLIED: 'Intento aprobado · Venta pendiente',
  OPEN: 'Por verificar', CLOSED: 'Sin pago aprobado' };
const states = { CREATED: 'Creado', ACTION_REQUIRED: 'Requiere acción', PENDING: 'Pendiente',
  APPROVED: 'Aprobado', DECLINED: 'Rechazado', FAILED: 'Fallido', CANCELLED: 'Cancelado',
  EXPIRED: 'Vencido', REFUNDED: 'Reembolsado', REVERSED: 'Reversado' };
type Attempt = CurrentAttempt & { review: boolean; events: string[] };
type Order = { id: string; paid: boolean; stock: boolean; attempts: Attempt[]; log: string[]; archived: boolean };
function attempt(id: string, status: CurrentAttempt['status'], review = false): Attempt {
  return { provider: 'davipay', merchantId: 'demo', environment: 'test', method: 'PSE',
    orderReference: id.split('-')[0], attemptReference: id, transactionId: 'TX-' + id,
    status, review, amount: cop(75000), events: ['Creado', states[status],
      ...(review ? ['Aprobación tardía en conflicto · TX-' + id] : [])] };
}
function order(id: string, attempts: Attempt[], paid = false): Order {
  return { id, attempts, paid, stock: false, log: [], archived: false };
}
const sample = [
  order('101', [attempt('101-A', 'DECLINED', true), attempt('101-B', 'APPROVED')], true),
  order('102', [attempt('102-A', 'DECLINED'), attempt('102-B', 'PENDING')]),
  order('103', [attempt('103-A', 'APPROVED')], true),
  order('104', []),
  order('105', [attempt('105-A', 'DECLINED')]),
];
const summary = (o: Order) => paymentSummary(o.paid, o.stock, o.attempts);
const button = 'rounded-xl bg-ink text-white px-4 py-3 font-semibold';
const card = 'rounded-3xl bg-white p-5 md:p-7 shadow-sm space-y-4';
const operations = { MANUAL: 'Simular confirmación histórica', STOCK: 'Simular recuperación de stock',
  REVIEW: 'Registrar revisión manual', OPEN: 'Consultar pago simulado', CLOSED: 'Archivar pedido',
  PAID: 'Archivar pedido', UNAPPLIED: 'Registrar seguimiento', UNKNOWN: '' };

function Admin() {
  const [orders, setOrders] = useState(sample);
  const [selected, select] = useState('101');
  const [filter, setFilter] = useState('Activos');
  const [confirm, setConfirm] = useState(false);
  const visible = orders.filter(o => filter === 'Archivados' ? o.archived :
    !o.archived && (filter === 'Activos' || ['REVIEW', 'STOCK', 'UNAPPLIED'].includes(summary(o))));
  const current = visible.find(o => o.id === selected) ?? visible[0];
  const status = current && summary(current);
  const action = current?.archived ? 'Restaurar pedido' : operations[status];

  function apply() {
    if (!current || !confirm || !action) return;
    const copy = structuredClone(current);
    const before = summary(copy);
    let detail = '';
    if (copy.archived) copy.archived = false;
    else if (before === 'OPEN') {
      const target = copy.attempts.find(a => a.status === 'PENDING');
      if (!target) return;
      // Evidencia fija independiente del estado de la vista. La prueba no aprueba la venta.
      const result = evaluateObservation(target, { provider: 'davipay', merchantId: 'demo', environment: 'test',
        attemptReference: '102-B', transactionId: 'TX-102-B', amount: cop(75000), outcome: { status: 'APPROVED' } });
      if (result.type === 'ACCEPT') {
        copy.attempts[copy.attempts.indexOf(target)] = { ...target, status: result.outcome.status,
          events: [...target.events, states[result.outcome.status] + ' por consulta simulada'] };
      } else if (result.type === 'REVIEW') {
        target.review = true;
        target.events.push('Discrepancia en consulta');
      }
      detail = target.attemptReference;
    } else if (before === 'MANUAL') copy.paid = true;
    else if (before === 'STOCK') copy.stock = true;
    else if (before === 'CLOSED' || before === 'PAID') copy.archived = true;
    // Revisar un conflicto no permite resolverlo, reembolsar ni borrar evidencia.
    const time = new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' });
    copy.log.unshift(time + ' · Admin demo · ' + action + ' ' + detail + ' · ' + labels[before] +
      ' → ' + labels[summary(copy)] + (copy.archived ? ' · Archivado' : ' · Activo'));
    setOrders(orders.map(o => o.id === copy.id ? copy : o));
    setConfirm(false);
    setFilter(copy.archived ? 'Archivados' : 'Activos');
    select(copy.id);
  }

  return <main className="mx-auto max-w-6xl space-y-6 p-4 text-ink md:p-10">
    <header className="space-y-2">
      <p className="font-semibold text-brand-dark">Soft Lingerie · Administración</p>
      <h1 className="text-3xl font-black md:text-4xl">Conciliación de pagos</h1>
      <p>Prueba local · Pedidos ficticios. Los cambios se pierden al recargar.</p>
    </header>
    <nav className="flex flex-wrap gap-2" aria-label="Filtrar pedidos">
      {['Activos','Alertas','Archivados'].map(f => <button key={f} aria-pressed={filter === f}
        className={filter === f ? button : 'rounded-xl bg-white p-3'} onClick={() => { setFilter(f); setConfirm(false); }}>{f}</button>)}
    </nav>
    <div className="grid items-start gap-5 md:grid-cols-[2fr_3fr]">
      <section className={card}>
        <h2 className="text-xl font-bold">Pedidos ({visible.length})</h2>
        {visible.map(o => <button key={o.id} aria-pressed={o === current}
          onClick={() => { select(o.id); setConfirm(false); }}
          className="block w-full rounded-2xl border border-ink/15 p-4 text-left aria-pressed:border-ink aria-pressed:bg-cream">
          <strong>Pedido #{o.id}</strong> · {o.attempts.length} intentos
          <span className="block text-sm">{labels[summary(o)]}</span>
        </button>)}
        {!current && <p>No hay pedidos en esta vista.</p>}
      </section>
      {current && <section className={card} aria-live="polite">
        <h2 className="text-2xl font-bold">#{current.id} · $75.000 COP</h2>
        <p>Venta {current.paid ? 'pagada' : 'pendiente'} · {current.stock ? 'Stock descontado' : 'Sin descuento de stock'}</p>
        <div className="rounded-xl bg-cream p-4 font-semibold">{labels[status]}
          {status === 'REVIEW' && <p>Posible doble cobro. Verifica ambos intentos antes de actuar.</p>}
          {status === 'UNAPPLIED' && <p>Una transacción de prueba no acredita una venta real.</p>}
        </div>
        {current.attempts.map(a => <article key={a.attemptReference} className="border-t border-ink/15 pt-4">
          <h3 className="font-bold">{a.attemptReference} · {states[a.status]} {a.review && '· En revisión'}</h3>
          <p className="text-sm">DaviPay · {a.method} · {a.transactionId} · Pruebas</p>
          <ol className="mt-2 list-inside list-decimal text-sm">{a.events.map((event,i) => <li key={i}>{event}</li>)}</ol>
        </article>)}
        {!current.attempts.length && <p>Pedido histórico Wompi · Sin intentos del nuevo motor.</p>}
        {confirm ? <div className="space-y-3 rounded-xl bg-cream p-4">
          <p>¿Confirmas «{action}» para el pedido #{current.id}?</p>
          <button className={button} onClick={apply}>Confirmar simulación</button>
          <button className="p-3 underline" onClick={() => setConfirm(false)}>Cancelar</button>
        </div> : <button className={button} onClick={() => setConfirm(true)}>{action}</button>}
        <h3 className="font-bold">Acciones manuales · Hora de Colombia</h3>
        {!current.log.length && <p>Sin acciones registradas.</p>}
        {current.log.map((line,i) => <p key={i} className="text-sm">{line}</p>)}
      </section>}
    </div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Admin />);
