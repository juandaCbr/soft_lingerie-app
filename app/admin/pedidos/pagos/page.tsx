// Tras fase 7. Numeración visible de pedidos en Supabase. Conservar referencias de pago e historial.
/**
 * Fase 12. Historial de un pedido en servidor con Next y Supabase, solo lectura.
 * Validar sesión antes de usar service role. Requiere el esquema de fase 2 y activación explícita.
 */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { assertAdminSession, getServiceClient } from '@/app/lib/admin-auth';
import { paymentSummary } from '@/modules/payments/admin/summary';

export const dynamic = 'force-dynamic';

const alerts = { REVIEW: 'Revisión requerida. Verifica todos los intentos antes de actuar.',
  UNKNOWN: 'Historial no disponible', OPEN: 'Pago por verificar', MANUAL: 'Sin intentos registrados',
  STOCK: 'Venta pagada con descuento de inventario pendiente', PAID: 'Venta pagada',
  UNAPPLIED: 'Intento aprobado con venta pendiente. Verifica el ambiente y el importe.',
  CLOSED: 'Sin intentos abiertos ni aprobados' };

export default async function PaymentHistoryPage({ searchParams }: {
  searchParams: Promise<{ pedido?: string | string[] }>;
}) {
  if (process.env.NEXT_PUBLIC_ADMIN_PAYMENT_HISTORY !== 'true') notFound();
  const { pedido } = await searchParams;
  if (typeof pedido !== 'string' || !pedido.trim() || pedido.length > 128) notFound();
  if (!(await assertAdminSession()).ok) notFound();
  const client = getServiceClient();
  const unavailable = <main className="min-h-screen bg-cream p-10 pt-32" role="alert">No se pudo verificar el historial completo.
    <Link className="block underline" href="/admin/pedidos">Volver a pedidos</Link></main>;
  if (!client) return unavailable;

  // Leer los eventos junto a sus intentos. El conteo y la versión permiten detectar recortes.
  const sale = await client.from('ventas_realizadas').select('numero_pedido,estado_pago,stock_descontado')
    .eq('referencia_pedido', pedido).maybeSingle();
  if (sale.error) return unavailable;
  if (!sale.data) notFound();
  const { data, error, count } = await client.from('transacciones_pago')
    .select('referencia_intento,proveedor,ambiente,metodo,estado,monto_cop,id_externo,en_revision,version,eventos_pago(version,registrado_en,estado_observado,id_externo,motivo_pendiente,revision)', { count: 'exact' })
    .eq('referencia_pedido', pedido).order('id', { ascending: false });
  if (error || !data || data.length !== count ||
      data.some(t => !Array.isArray(t.eventos_pago) || t.eventos_pago.length !== t.version)) return unavailable;
  const status = paymentSummary(sale.data.estado_pago === 'APROBADO', sale.data.stock_descontado === true,
    data.map(t => ({ status: t.estado, review: t.en_revision })));
  return <main className="mx-auto min-h-screen max-w-4xl space-y-5 bg-cream px-4 pt-28 pb-12 text-ink wrap-anywhere">
    <Link className="underline" href="/admin/pedidos">Volver a pedidos</Link>
    <h1 className="text-3xl font-bold">Historial de pagos · {sale.data.numero_pedido ? '#' + sale.data.numero_pedido : pedido}</h1>
    <p className="rounded-xl bg-blush p-4">{alerts[status]}</p>
    <p>Solo lectura · Horas de Colombia · Estados registrados en el motor</p>
    {data.map(t => <section key={t.referencia_intento} className="space-y-3 rounded-3xl bg-white p-5">
      <h2 className="text-xl font-bold">{t.referencia_intento} · {t.estado}</h2>
      <p>{t.proveedor} · {t.metodo} · {t.ambiente === 'test' ? 'Pruebas' : 'Producción'} ·
        {' '}{Number(t.monto_cop).toLocaleString('es-CO')} COP</p>
      {t.en_revision && <strong>En revisión</strong>}
      <ol>{t.eventos_pago.sort((a,b) => a.version - b.version).map(e =>
        <li key={e.version} className="border-t border-ink/10 py-3">
          {e.version}. {new Date(e.registrado_en).toLocaleString('es-CO', { timeZone: 'America/Bogota' })}
          {' · '}{e.estado_observado} {e.motivo_pendiente} {e.id_externo && ' · ' + e.id_externo}
          {e.revision && <strong> · Revisión: {e.revision}</strong>}
        </li>)}</ol>
    </section>)}
  </main>;
}
