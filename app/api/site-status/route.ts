// SC1. Evitar redirecciones circulares durante la pausa obligatoria de DaviPay.
import { liveRestricted } from '@/modules/payments/server/smart-config';
// SC1. Informar al monitor según la sesión de Supabase. No compartir excepciones.
import { NextResponse } from 'next/server';
import { canPreviewStore, getMaintenanceState } from '@/app/lib/maintenance';

export async function GET() {
  try {
    const state = await getMaintenanceState();
    const enabled = state.enabled ? !(await canPreviewStore()) : liveRestricted();
    return NextResponse.json({ enabled, configured: state.configured }, { headers: { 'Cache-Control': 'no-store', Vary: 'Cookie' } });
  } catch {
    return NextResponse.json({ error: 'Estado de la tienda temporalmente no disponible' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
