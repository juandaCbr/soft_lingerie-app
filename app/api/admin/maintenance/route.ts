// SC1. Impedir la apertura del panel al público durante la compra restringida de DaviPay.
import { liveRestricted } from '@/modules/payments/server/smart-config';
import { NextResponse } from 'next/server';
import { assertAdminSession, getServiceClient } from '@/app/lib/admin-auth';
import { clearMaintenanceCache, getMaintenanceState } from '@/app/lib/maintenance';
import { getSiteUrl } from '@/app/lib/site-url';

const headers = { 'Cache-Control': 'no-store' };

export async function GET() {
  const auth = await assertAdminSession();
  if (!auth.ok) return NextResponse.json({ error: 'No autorizado' }, { status: auth.status, headers });
  try { return NextResponse.json(await getMaintenanceState(true), { headers }); }
  catch { return NextResponse.json({ error: 'No se pudo consultar el estado. Vuelve a intentar.' }, { status: 503, headers }); }
}

export async function PATCH(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(getSiteUrl()).origin) return NextResponse.json({ error: 'Origen no permitido' }, { status: 403, headers });
  const auth = await assertAdminSession();
  if (!auth.ok) return NextResponse.json({ error: 'No autorizado' }, { status: auth.status, headers });
  let body: { enabled?: unknown };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400, headers }); }
  if (typeof body?.enabled !== 'boolean') return NextResponse.json({ error: 'El estado debe ser verdadero o falso' }, { status: 400, headers });
  if (!body.enabled && liveRestricted()) return NextResponse.json({error:'Apertura bloqueada durante la compra real restringida.'},{status:409,headers});
  const db = getServiceClient();
  if (!db) return NextResponse.json({ error: 'Configuración del servidor incompleta' }, { status: 503, headers });
  const { data, error } = await db.from('configuracion_sitio')
    .update({ mantenimiento: body.enabled, actualizado_en: new Date().toISOString() }).eq('id', 1)
    .select('mantenimiento,actualizado_en').single();
  if (error || !data) return NextResponse.json({ error: 'No se guardó el cambio. Comprueba que la migración de mantenimiento esté aplicada.' }, { status: 503, headers });
  // Invalidar y confirmar el cambio solo después de persistirlo, nunca de forma optimista.
  clearMaintenanceCache();
  return NextResponse.json({ enabled: data.mantenimiento === true, configured: true, updatedAt: data.actualizado_en }, { headers });
}
