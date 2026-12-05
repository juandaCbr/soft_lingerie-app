import { NextResponse } from 'next/server';
import { allowPaymentRequest, paymentClientIp, validPaymentOrigin, validPaymentReference, validTransactionId } from '@/app/lib/payment-security';

export async function POST(req: Request) {
  if (!validPaymentOrigin(req)) return NextResponse.json({ error: 'Origen no permitido' }, { status: 403 });
  if (!allowPaymentRequest(`status:${paymentClientIp(req) || 'unknown'}`, 120)) {
    return NextResponse.json({ error: 'Espera un momento antes de consultar otra vez.' }, { status: 429 });
  }
  try {
    const { transactionId, reference } = await req.json();
    if (!validTransactionId(transactionId) || !validPaymentReference(reference)) {
      return NextResponse.json({ error: 'Consulta inválida' }, { status: 400 });
    }
    const base = process.env.NEXT_PUBLIC_WOMPI_API_URL;
    const key = process.env.WOMPI_PRIVATE_KEY;
    if (!base || !key) return NextResponse.json({ error: 'Configuración Wompi incompleta' }, { status: 503 });
    const res = await fetch(`${base}/transactions/${encodeURIComponent(transactionId)}`, {
      headers: { Authorization: `Bearer ${key}` }, cache: 'no-store', signal: AbortSignal.timeout(15_000),
    });
    const { data } = await res.json();
    if (!res.ok || !data || data.reference !== reference) {
      return NextResponse.json({ error: 'No se pudo consultar la transacción' }, { status: 404 });
    }
    // No devolver información personal, tokens ni datos de tarjeta.
    return NextResponse.json({ data: { id: data.id, reference: data.reference, status: data.status, status_message: data.status_message } });
  } catch {
    return NextResponse.json({ error: 'No se pudo consultar Wompi. Intenta de nuevo.' }, { status: 502 });
  }
}
