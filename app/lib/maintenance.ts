// SC1. Bloquear compras reales sin mantenimiento confirmado y administrador autenticado en Supabase.
// SC1. Verificar el perfil en cada API de prueba. Nunca guardar permisos en caché.
import 'server-only';
import { liveRestricted, smartPreviewEnabled } from '@/modules/payments/server/smart-config';
import { assertAdminSession } from '@/app/lib/admin-auth';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

export type MaintenanceState = { enabled: boolean; configured: boolean; updatedAt: string | null };
const unconfigured: MaintenanceState = { enabled: false, configured: false, updatedAt: null };
let cached: { state: MaintenanceState; until: number } | undefined;

/** El monitor público usa caché breve; navegación, pedidos y cobros leen fresco. */
export async function getMaintenanceState(fresh = false): Promise<MaintenanceState> {
  if (!fresh && cached && cached.until > Date.now()) return cached.state;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return unconfigured;
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', signal: AbortSignal.timeout(5_000) }) } });
  const { data, error } = await db.from('configuracion_sitio').select('mantenimiento,actualizado_en').eq('id', 1).maybeSingle();
  // Una migración aún pendiente no cierra la tienda; otros fallos sí impiden autorizar compras nuevas.
  if (error && !['42P01', 'PGRST205'].includes(error.code)) throw new Error('No se pudo consultar el estado de la tienda');
  const state = data && !error
    ? { enabled: data.mantenimiento === true, configured: true, updatedAt: data.actualizado_en as string | null }
    : unconfigured;
  cached = { state, until: Date.now() + 5_000 };
  return state;
}

export function clearMaintenanceCache() { cached = undefined; }

export async function canPreviewStore(): Promise<boolean> {
  if (!smartPreviewEnabled()) return false;
  try {
    return (await assertAdminSession()).ok;
  } catch {
    return false;
  }
}

/** La pausa sigue vigente para toda compra sin sesión administrativa de prueba. */
export async function maintenancePurchaseGuard(): Promise<Response | null> {
  try {
    if (!(await getMaintenanceState(true)).enabled) {
      if (liveRestricted()) return NextResponse.json({error:'Compra real bloqueada sin mantenimiento.'},{status:403});
      return null;
    }
    if (await canPreviewStore()) return null;
    return NextResponse.json({ maintenance: true, redirect: '/mantenimiento',
      error: 'Nuestra tienda está en actualización. Te atendemos por WhatsApp.' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'No pudimos verificar la disponibilidad de la tienda. Intenta nuevamente en un momento.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
