import { NextResponse } from 'next/server';
import { getWompiContracts } from '@/app/lib/wompi-acceptance';
import { allowPaymentRequest, paymentClientIp } from '@/app/lib/payment-security';

export async function GET(req: Request) {
  if (!allowPaymentRequest(`acceptance:${paymentClientIp(req) || 'unknown'}`, 30)) {
    return NextResponse.json({ error: 'Espera un momento y vuelve a intentar.' }, { status: 429 });
  }
  try {
    return NextResponse.json(await getWompiContracts(), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'No se pudieron cargar los documentos de Wompi. Intenta de nuevo.' }, { status: 502 });
  }
}
