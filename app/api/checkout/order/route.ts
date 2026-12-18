// L2. Aceptar solo pedidos de Smart Checkout con referencia neutral y sesión firmada.
// SC1. Comunicar el modo real autorizado al cliente desde la configuración privada.
// SC1. Limitar la compra real al importe cotizado en servidor, incluido el envío.
import { liveRestricted, pilotAmount, publicSales } from '@/modules/payments/server/smart-config';
// SC1. Compartir cotización y sesión. Smart usa referencia_pedido y exige la migración previa.
// Fase 14.8. Bloquear el flujo Wompi antes de consultar Supabase si el selector privado indica simulación o error.
import { checkoutProvider } from '@/modules/payments/server/checkout-provider';
// Fase 3. Valida envío y catálogo, guarda el pedido y firma la versión persistida con la clave de la tienda.
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
// LEGACY-WOMPI | FASE 03 | INICIO · Sesión propia en session.ts.
// import { allowPaymentRequest, checkoutProof, hasCheckoutProof, paymentClientIp, validPaymentOrigin, validPaymentReference } from '@/app/lib/payment-security';
// LEGACY-WOMPI | FASE 03 | FIN
import { allowPaymentRequest, paymentClientIp, validPaymentOrigin, validPaymentReference } from '@/app/lib/payment-security';
import { issueSession, readSession, sessionFields, sessionKey, sessionSeconds } from '@/modules/checkout/server/session';
import { COLOMBIA_COMPLETA } from '@/app/lib/colombia';
// LEGACY-WOMPI | FASE 03 | INICIO · Envío centralizado en quoteOrder.
// import { getCostoEnvioCheckout } from '@/app/lib/checkout-config';
// LEGACY-WOMPI | FASE 03 | FIN
import { quoteOrder } from '@/modules/checkout/server/quote';
import { normalizeNombreCliente, validarNombreCompleto } from '@/app/lib/utils';
import { maintenancePurchaseGuard } from '@/app/lib/maintenance';

export async function POST(req: Request) {
// LEGACY-WOMPI | SC1 | INICIO · Permitir pedidos del adaptador alojado.
//   const blocked = guardWompi(req);
// LEGACY-WOMPI | SC1 | FIN
// LEGACY-WOMPI | L2 | INICIO · Solo el selector del servidor permite registrar pedidos.
//   const smart = checkoutProvider(req)==='smart';
//   const column = smart ? 'referencia_pedido' : 'referencia_wompi';
//   const blocked = smart ? null : guardWompi(req);
//   if (blocked) return blocked;
// LEGACY-WOMPI | L2 | FIN
  if (checkoutProvider(req)!=='smart') return Response.json({error:'Checkout no disponible.'},{status:403});
  const column = 'referencia_pedido';
  const maintenance = await maintenancePurchaseGuard();
  if (maintenance) return maintenance;
  if (!validPaymentOrigin(req)) return NextResponse.json({ error: 'Origen no permitido' }, { status: 403 });
  if (!allowPaymentRequest(`checkout:${paymentClientIp(req) || 'unknown'}`, 8, 15 * 60_000)) {
    return NextResponse.json({ error: 'Has creado varios pedidos. Espera unos minutos antes de continuar.' }, { status: 429 });
  }
  try {
    const { formData: form, lines, reference } = await req.json();
    if (!form || !Array.isArray(lines) || !lines.length || lines.length > 50 ||
        Object.values(form).some(v => typeof v !== 'string' || v.length > 300) ||
        typeof form.nombre !== 'string' || validarNombreCompleto(form.nombre) ||
        typeof form.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) ||
        typeof form.telefono !== 'string' || !/^(?:57)?3\d{9}$/.test(form.telefono.replace(/\D/g, '')) ||
        typeof form.documento_cliente !== 'string' || !/^\d{6,15}$/.test(form.documento_cliente) ||
        typeof form.direccion !== 'string' || !form.direccion.trim() ||
        typeof form.barrio !== 'string' || !form.barrio.trim() ||
        !COLOMBIA_COMPLETA[form.departamento]?.includes(form.ciudad)) {
      return NextResponse.json({ error: 'Revisa los datos de envío y los productos del carrito.' }, { status: 400 });
    }
// LEGACY-WOMPI | FASE 03 | INICIO · Validación compartida en quoteOrder y session.ts. Pruebas en payment-flow.test.cjs.
//     if (reference && (!validPaymentReference(reference) || !hasCheckoutProof(req, reference))) {
//       return NextResponse.json({ error: 'No se pudo validar la sesión del pedido. Recarga el checkout.' }, { status: 403 });
//     }
//     const ref = reference || `SOFT-${Date.now()}-${randomUUID()}`;
//     const proof = checkoutProof(ref); // Validar configuración antes de escribir.
//     const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
//     const { data: productos, error } = await db.from('productos').select('*,producto_tallas(talla_id,stock_talla,tallas(id,nombre)),producto_colores(colores(nombre))')
//       .in('id', lines.map(line => line?.id));
//     if (error) throw error;
//     const seen = new Set<string>();
//     const detalle: Record<string, unknown>[] = [];
//     let total = getCostoEnvioCheckout(form.ciudad);
//     for (const line of lines) {
//       const p = productos?.find(p => String(p.id) === String(line?.id));
//       const qty = Number(line?.quantity);
//       const tallaId = line?.talla_id;
//       const talla = p?.producto_tallas?.find((t: { talla_id: unknown }) => String(t.talla_id) === String(tallaId));
//       const tieneTallas = Boolean(p?.producto_tallas?.length);
//       const stock = tieneTallas ? Number(talla?.stock_talla) : Number(p?.stock);
//       const variant = `${p?.id}:${tallaId}`;
//       if (!p || !p.activo || p.solo_catalogo || !Number.isFinite(Number(p.precio)) || Number(p.precio) <= 0 ||
//           !Number.isSafeInteger(qty) || qty < 1 || qty > 100 || seen.has(variant) ||
//           (tieneTallas ? !talla : tallaId != null) || !Number.isFinite(stock) || stock < qty || Number(line.precio) !== Number(p.precio)) {
//         return NextResponse.json({ error: 'Un producto cambió de precio o no tiene stock suficiente. Actualiza el carrito.' }, { status: 409 });
//       }
//       seen.add(variant);
//       total += Number(p.precio) * qty;
//       detalle.push({ id: p.id, nombre: p.nombre, precio: Number(p.precio), quantity: qty,
//         talla_id: tallaId ?? null, talla: talla?.tallas ?? null, color: p.producto_colores?.[0]?.colores ?? null,
//         imagenes_locales: p.imagenes_locales, es_envio: false });
//     }
//     detalle.push({ nombre: 'ENVIO (INCLUIDO)', precio: getCostoEnvioCheckout(form.ciudad), quantity: 1, es_envio: true, metodo: 'INCLUIDO' });
// LEGACY-WOMPI | FASE 03 | FIN
    sessionKey(); // Fallar antes de escribir si falta la configuración privada.
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    if (reference) {
      const verify = validPaymentReference(reference) && readSession(req, reference);
      if (!verify) return NextResponse.json({ error: 'Sesión de compra inválida o vencida.' }, { status: 403 });
      const { data: current, error } = await db.from('ventas_realizadas').select(sessionFields)
        .eq(column, reference).eq('estado_pago', 'PENDIENTE').maybeSingle();
      if (error || !current || !verify(current)) {
        return NextResponse.json({ error: 'El pedido cambió. Recarga el checkout.' }, { status: 409 });
      }
    }
    const ref = reference || `SOFT-${Date.now()}-${randomUUID()}`;
    const quote = await quoteOrder(db, lines, form.ciudad);
    if (!quote) return NextResponse.json({ error: 'Revisa los precios y las existencias del carrito.' }, { status: 409 });
    const { amount: { pesos: total }, detalle } = quote;
    if (liveRestricted() && total!==pilotAmount) {
      return NextResponse.json({error:'La compra real autorizada requiere exactamente $7.500 COP con envío.'},{status:409});
    }
    const pedido = {
      nombre_cliente: normalizeNombreCliente(form.nombre), email_cliente: form.email.trim().toLowerCase(),
      telefono_cliente: form.telefono, documento_cliente: form.documento_cliente,
      direccion_envio: `${form.direccion}, Barrio: ${form.barrio}${form.apartamento ? ', Apto: ' + form.apartamento : ''} (${form.departamento})`,
      ciudad: form.ciudad, monto_total: total, estado_pago: 'PENDIENTE', [column]: ref, detalle_compra: detalle,
    };
    const query = reference
      ? db.from('ventas_realizadas').update(pedido).eq(column, reference).eq('estado_pago', 'PENDIENTE')
      : db.from('ventas_realizadas').insert(pedido);
// LEGACY-WOMPI | FASE 03 | INICIO · Firmar la venta persistida con caducidad comprobable.
//     const { data, error: saveError } = await query.select('id').single();
//     if (saveError || !data) throw saveError || new Error('Pedido no disponible');
//     const response = NextResponse.json({ id: data.id, reference: ref, total });
//     response.cookies.set(`soft_checkout_${ref}`, proof, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 3600, path: '/api' });
// LEGACY-WOMPI | FASE 03 | FIN
    const { data, error: saveError } = await query.select(sessionFields).single();
    if (saveError || !data) throw saveError || new Error('Pedido no disponible');
    const response = NextResponse.json({ id: data.id, reference: ref, total, pilot:liveRestricted(), live:publicSales() });
    response.cookies.set(`soft_checkout_${ref}`, issueSession(ref, data), {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: sessionSeconds, path: '/api',
    });
    return response;
  } catch (error) {
    console.error('No se pudo preparar el pedido', error instanceof Error ? error.message : 'Error de base de datos');
    return NextResponse.json({ error: 'No se pudo preparar el pedido. Intenta de nuevo.' }, { status: 500 });
  }
}
