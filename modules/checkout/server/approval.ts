// Fase 3. Aplica un intento verificado del nuevo motor y recupera inventario con el RPC existente.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { aplicarDescuentoStockVenta } from '@/app/lib/ventas-detalle-stock';

// El llamador solo puede notificar una venta nueva si primera es true. Un fallo de aprobación
// requiere conciliación por referencia, nunca enviar una segunda solicitud de cobro.
export async function approveOrder(db: SupabaseClient, attemptReference: string) {
  const { data, error } = await db.rpc('aprobar_venta_pago', { p_intento: attemptReference });
  if (error || typeof data?.ventaId !== 'string' || !data.ventaId ||
      typeof data.primera !== 'boolean' || typeof data.descontado !== 'boolean') {
    throw new Error('No se pudo confirmar la venta. Verifica el intento registrado.');
  }
  const primera: boolean = data.primera;
  if (!data.descontado) {
    try {
      await aplicarDescuentoStockVenta(db, data.ventaId);
    } catch {
      return { primera, stockPendiente: true };
    }
  }
  return { primera, stockPendiente: false };
}
