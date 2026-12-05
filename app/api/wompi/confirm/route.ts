import { NextResponse } from 'next/server';
import { buscarVentaPorReferenciaWompi, procesarPedidoWompiAprobado } from '@/app/lib/procesar-pedido-wompi-aprobado';
import { createClient } from '@supabase/supabase-js';
import { allowPaymentRequest, paymentClientIp, validPaymentOrigin, validPaymentReference, validTransactionId } from '@/app/lib/payment-security';

/**
 * Respaldo cuando el webhook falla o tarda: el cliente llama tras ver APPROVED en Wompi.
 * Idempotente con el webhook (mismo UPDATE condicional a PENDIENTE).
 */
export async function POST(req: Request) {
  if (!validPaymentOrigin(req)) return NextResponse.json({ error: 'Origen no permitido' }, { status: 403 });
  if (!allowPaymentRequest(`confirm:${paymentClientIp(req) || 'unknown'}`, 60)) {
    return NextResponse.json({ error: 'Demasiadas consultas' }, { status: 429 });
  }
  try {
    const body = await req.json();
    let transactionId = body.transactionId as string | undefined;
    const reference = body.reference as string | undefined;
    if ((transactionId && !validTransactionId(transactionId)) || (reference && !validPaymentReference(reference)) || (!transactionId && !reference)) {
      return NextResponse.json({ error: 'transactionId o reference requerido' }, { status: 400 });
    }

    const base = process.env.NEXT_PUBLIC_WOMPI_API_URL;
    const priv = process.env.WOMPI_PRIVATE_KEY;
    if (!base || !priv) {
      return NextResponse.json({ error: 'Configuración Wompi incompleta' }, { status: 500 });
    }

    let tx: { id: string; reference: string; status: string; amount_in_cents: number; currency: string } | null = null;

    if (!transactionId && reference) {
      const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
      const pedido = await buscarVentaPorReferenciaWompi(admin, reference);
      const storedId = String(pedido?.referencia_wompi ?? '').match(/\(ID: ([a-zA-Z0-9_-]+)\)$/)?.[1];
      if (storedId) transactionId = storedId;
    }

    if (transactionId?.trim()) {
      const wompiRes = await fetch(`${base}/transactions/${encodeURIComponent(transactionId.trim())}`, {
        headers: { Authorization: `Bearer ${priv}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      const json = await wompiRes.json();
      if (wompiRes.ok && json?.data) {
        tx = json.data;
      }
    }

    if (!tx && reference?.trim()) {
      const byRefRes = await fetch(`${base}/transactions?reference=${encodeURIComponent(reference.trim())}`, {
        headers: { Authorization: `Bearer ${priv}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      const byRefJson = await byRefRes.json().catch(() => ({}));
      const rows = Array.isArray(byRefJson?.data) ? byRefJson.data : [];
      tx = rows.find((row: { status?: string; reference?: string }) => row?.status === 'APPROVED' && row?.reference === reference.trim()) ?? null;
    }

    if (!tx) {
      return NextResponse.json({ ok: false, status: 'PENDING', error: 'La confirmación aún no está disponible' }, { status: 202 });
    }

    if (reference && tx.reference !== reference) {
      return NextResponse.json({ error: 'La transacción no corresponde al pedido' }, { status: 400 });
    }
    if (tx.status !== 'APPROVED') {
      return NextResponse.json({ ok: false, status: tx.status, error: 'La transacción no está aprobada' }, { status: 202 });
    }

    const result = await procesarPedidoWompiAprobado(tx.reference, tx.id, tx);
    if (!result.ok) {
      return NextResponse.json({ error: result.reason }, { status: result.reason === 'Pedido no encontrado' ? 404 : 400 });
    }

    return NextResponse.json({ ok: true, duplicado: result.duplicado === true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
