// Fase 3. Verifica eventos Wompi y permite reintentar el inventario sin crear un nuevo cobro.
import { NextResponse } from 'next/server';
import {
  procesarPedidoWompiAprobado,
  validarChecksumEventoWompi,
} from '@/app/lib/procesar-pedido-wompi-aprobado';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { data, event, signature, timestamp } = body;

    const eventsSecret = process.env.WOMPI_EVENTS_SECRET;
    if (!eventsSecret) {
      console.error('WOMPI_EVENTS_SECRET no configurado: webhook rechazado.');
      return NextResponse.json({ error: 'Configuración Wompi incompleta' }, { status: 503 });
    }
    if (eventsSecret) {
      if (!validarChecksumEventoWompi(data, signature, timestamp, eventsSecret)) {
        return NextResponse.json({ error: 'Firma inválida' }, { status: 401 });
      }
    }

    if (event === 'transaction.updated' && data?.transaction?.status === 'APPROVED') {
      const { reference, id: transactionId } = data.transaction;
      if (!reference || !transactionId) {
        return NextResponse.json({ error: 'Transacción incompleta' }, { status: 400 });
      }

      // El checksum no siempre cubre referencia/moneda. Consultar la transacción
      // auténtica impide cambiar campos no firmados de un evento capturado.
      const base = process.env.NEXT_PUBLIC_WOMPI_API_URL;
      const key = process.env.WOMPI_PRIVATE_KEY;
      if (!base || !key) return NextResponse.json({ error: 'Configuración Wompi incompleta' }, { status: 503 });
      const response = await fetch(`${base}/transactions/${encodeURIComponent(transactionId)}`, {
        headers: { Authorization: `Bearer ${key}` }, cache: 'no-store', signal: AbortSignal.timeout(15_000),
      });
      const { data: transaction } = await response.json();
      if (!response.ok || transaction?.id !== transactionId || transaction?.status !== 'APPROVED') {
        return NextResponse.json({ error: 'No se pudo verificar el pago con Wompi' }, { status: 502 });
      }
      const result = await procesarPedidoWompiAprobado(transaction.reference, transaction.id, transaction);
      if (!result.ok) {
        return NextResponse.json({ error: result.reason }, { status: result.reason === 'Pedido no encontrado' ? 404 : 500 });
      }
      // El banco ya aprobó. Mantener los reintentos del webhook solo para recuperar inventario.
      if (result.stockPendiente) return NextResponse.json({ stockPendiente: true }, { status: 503 });
    }

    return NextResponse.json({ received: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
