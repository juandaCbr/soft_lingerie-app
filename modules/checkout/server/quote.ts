// Fase 3. Cotización común al guardar y antes de cobrar. Consulta catálogo y tallas sin reservar.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getCostoEnvioCheckout } from '@/app/lib/checkout-config';
import { cop } from '@/modules/payments/core/money';

type Line = { id?: unknown; quantity?: unknown; talla_id?: unknown; precio?: unknown };
type Size = { talla_id: number; stock_talla: number; tallas: unknown };

export async function quoteOrder(db: SupabaseClient, lines: Line[], city: string) {
  if (!lines.length || lines.length > 50 || !city.trim()) return null;
  const { data, error } = await db.from('productos')
    .select('*,producto_tallas(talla_id,stock_talla,tallas(id,nombre)),producto_colores(colores(nombre))')
    .in('id', lines.map(line => line?.id));
  if (error) throw new Error('No se pudo consultar el catálogo');
  const seen = new Set<string>();
  const detalle: Record<string, unknown>[] = [];
  let total = 0;
  for (const line of lines) {
    const p = data?.find(item => String(item.id) === String(line?.id));
    const qty = Number(line?.quantity);
    const sizes: Size[] = p?.producto_tallas ?? [];
    const size = sizes.find(t => String(t.talla_id) === String(line?.talla_id));
    const stock = sizes.length ? size?.stock_talla : p?.stock;
    const variant = String(p?.id) + ':' + (size?.talla_id ?? '');
    const price = Number(p?.precio);
    if (!p?.activo || p.solo_catalogo || !Number.isSafeInteger(price) || price <= 0 || price !== Number(line.precio) ||
        !Number.isSafeInteger(qty) || qty < 1 || qty > 100 || seen.has(variant) ||
        (sizes.length ? !size : line.talla_id != null) || !Number.isSafeInteger(stock) || stock < qty) return null;
    seen.add(variant);
    total += price * qty;
    detalle.push({ id: p.id, nombre: p.nombre, precio: price, quantity: qty,
      talla_id: size?.talla_id ?? null, talla: size?.tallas ?? null, color: p.producto_colores?.[0]?.colores ?? null,
      imagenes_locales: p.imagenes_locales, es_envio: false });
  }
  // Usar los nombres recuperados de productos, nunca datos del navegador, para la exención.
  const shipping = getCostoEnvioCheckout(city, detalle);
  total += shipping;
  detalle.push({ nombre: 'ENVIO (INCLUIDO)', precio: shipping, quantity: 1, es_envio: true, metodo: 'INCLUIDO' });
  return { amount: cop(total), detalle };
}
