import { NextResponse } from 'next/server';
import { getMaintenanceState } from '@/app/lib/maintenance';

export async function GET() {
  try {
    const state = await getMaintenanceState();
    return NextResponse.json({ enabled: state.enabled, configured: state.configured }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Estado de la tienda temporalmente no disponible' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
