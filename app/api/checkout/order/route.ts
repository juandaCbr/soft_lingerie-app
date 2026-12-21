// Tras fase 7. Numeración visible de pedidos en Supabase. Conservar referencias de pago e historial.
// Checkout DaviPay. Validar el mínimo sobre la cotización del servidor antes de escribir.
import { MENSAJE_MINIMO_DAVIPAY, MINIMO_DAVIPAY_COP } from '@/app/lib/checkout-config';
// L4. Retirar bloques históricos sin cambiar el flujo activo.
// L2. Aceptar solo pedidos de Smart Checkout con referencia neutral y sesión firmada.
// SC1. Comunicar el modo real autorizado al cliente desde la configuración privada.
// SC1. Limitar la compra real al importe cotizado en servidor, incluido el envío.
import { liveRestricted, pilotAmount, publicSales } from '@/modules/payments/server/smart-config';
// SC1. Compartir cotización y sesión. Smart usa referencia_pedido y exige la migración previa.
import { checkoutProvider } from '@/modules/payments/server/checkout-provider';
// Fase 3. Valida envío y catálogo, guarda el pedido y firma la versión persistida con la clave de la tienda.
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { allowPaymentRequest, paymentClientIp, validPaymentOrigin, validPaymentReference } from '@/app/lib/payment-security';
import { issueSession, readSession, sessionFields, sessionKey, sessionSeconds } from '@/modules/checkout/server/session';
import { COLOMBIA_COMPLETA } from '@/app/lib/colombia';
import { quoteOrder } from '@/modules/checkout/server/quote';
import { normalizeNombreCliente, validarNombreCompleto } from '@/app/lib/utils';
import { maintenancePurchaseGuard } from '@/app/lib/maintenance';

export async function POST(req: Request) {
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
    if (total < MINIMO_DAVIPAY_COP) {
      return NextResponse.json({error:MENSAJE_MINIMO_DAVIPAY},{status:422});
    }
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
    const { data, error: saveError } = await query.select(`${sessionFields},numero_pedido`).single();
    if (saveError || !data) throw saveError || new Error('Pedido no disponible');
    const response = NextResponse.json({ id: data.id, numeroPedido: data.numero_pedido, reference: ref, total, pilot:liveRestricted(), live:publicSales() });
    response.cookies.set(`soft_checkout_${ref}`, issueSession(ref, data), {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: sessionSeconds, path: '/api',
    });
    return response;
  } catch (error) {
    console.error('No se pudo preparar el pedido', error instanceof Error ? error.message : 'Error de base de datos');
    return NextResponse.json({ error: 'No se pudo preparar el pedido. Intenta de nuevo.' }, { status: 500 });
  }
}
