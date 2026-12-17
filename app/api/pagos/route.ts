// Fase 14.8. Bloquear el flujo Wompi antes de consultar Supabase si el selector privado indica simulación o error.
import { guardWompi } from '@/modules/payments/server/checkout-provider';
// Fase 3. Revalida la sesión, el catálogo y las tallas antes de solicitar un pago a Wompi.
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSiteUrl } from '@/app/lib/site-url';
// LEGACY-WOMPI | FASE 03 | INICIO · Firma interna de la tienda.
// import { allowPaymentRequest, hasCheckoutProof, paymentClientIp, validPaymentOrigin, validPaymentReference } from '@/app/lib/payment-security';
// LEGACY-WOMPI | FASE 03 | FIN
import { allowPaymentRequest, paymentClientIp, validPaymentOrigin, validPaymentReference } from '@/app/lib/payment-security';
import { readSession, sessionFields } from '@/modules/checkout/server/session';
import { normalizarDetalleCompra } from '@/app/lib/ventas-detalle-stock';
// LEGACY-WOMPI | FASE 03 | INICIO · Cotización compartida.
// import { getCostoEnvioCheckout } from '@/app/lib/checkout-config';
// LEGACY-WOMPI | FASE 03 | FIN
import { quoteOrder } from '@/modules/checkout/server/quote';
import { toCentavos } from '@/modules/payments/core/money';
import { maintenancePurchaseGuard } from '@/app/lib/maintenance';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: Request) {
  const blocked = guardWompi(req);
  if (blocked) return blocked;
  const maintenance = await maintenancePurchaseGuard();
  if (maintenance) return maintenance;
  if (!validPaymentOrigin(req)) return NextResponse.json({ error: 'Origen no permitido' }, { status: 403 });
  const clientIp = paymentClientIp(req);
  if (!allowPaymentRequest(`pay:${clientIp || 'unknown'}`, 10)) {
    return NextResponse.json({ error: 'Demasiados intentos. Espera un minuto antes de volver a pagar.' }, { status: 429 });
  }
  try {
    const body = await req.json();
    const { metodo, paymentData, referencia, sessionId, deviceId, acceptance } = body;
    if (!validPaymentReference(referencia) || !['NEQUI', 'CARD', 'CREDIT_CARD', 'DEBIT_CARD', 'PSE', 'BANCOLOMBIA'].includes(metodo)) {
      return NextResponse.json({ error: 'Solicitud de pago inválida' }, { status: 400 });
    }
// LEGACY-WOMPI | FASE 03 | INICIO · Validar primero caducidad y después la versión guardada.
//     if (!hasCheckoutProof(req, referencia)) {
// LEGACY-WOMPI | FASE 03 | FIN
    const verify = readSession(req, referencia);
    if (!verify) {
      return NextResponse.json({ error: 'Tu sesión de compra venció. Vuelve a confirmar los datos de envío.' }, { status: 403 });
    }
    const nativePayment = !['PSE', 'BANCOLOMBIA'].includes(metodo);
    if (nativePayment && (!acceptance ||
        typeof acceptance.acceptance_token !== 'string' || !acceptance.acceptance_token.trim() || acceptance.acceptance_token.length > 10_000 ||
        typeof acceptance.accept_personal_auth !== 'string' || !acceptance.accept_personal_auth.trim() || acceptance.accept_personal_auth.length > 10_000)) {
      return NextResponse.json({ error: 'Lee y acepta los dos documentos de Wompi para continuar.' }, { status: 400 });
    }
    if (!['PSE', 'BANCOLOMBIA'].includes(metodo) && (typeof sessionId !== 'string' || !sessionId.trim() || sessionId.length > 512)) {
      return NextResponse.json({ error: 'No se pudo validar la sesión segura de Wompi. Recarga la página.' }, { status: 400 });
    }
    if (!allowPaymentRequest(`order:${referencia}`, 5, 15 * 60_000)) {
      return NextResponse.json({ error: 'Demasiados intentos para este pedido. Intenta más tarde.' }, { status: 429 });
    }
    const { data: pedido, error: pedidoError } = await supabaseAdmin.from('ventas_realizadas')
// LEGACY-WOMPI | FASE 03 | INICIO · Proyección común para la firma.
//       .select('estado_pago,monto_total,email_cliente,nombre_cliente,telefono_cliente,ciudad,detalle_compra')
// LEGACY-WOMPI | FASE 03 | FIN
      .select(sessionFields)
      .eq('referencia_wompi', referencia).maybeSingle();
    if (pedidoError) throw new Error('No se pudo validar el pedido');
    if (!pedido || String(pedido.estado_pago).toUpperCase() !== 'PENDIENTE') {
      return NextResponse.json({ error: 'El pedido no existe o ya fue pagado.' }, { status: 409 });
    }
    // El cliente no decide el monto ni los datos del comprador que firmamos.
// LEGACY-WOMPI | FASE 03 | INICIO · Comprobar también cambios del mismo importe.
//     const { monto_total: monto, email_cliente: email, nombre_cliente: nombre, telefono_cliente: telefono, ciudad } = pedido;
// LEGACY-WOMPI | FASE 03 | FIN
    if (!verify(pedido)) return NextResponse.json({ error: 'El pedido cambió. Vuelve a confirmar el envío.' }, { status: 409 });
    const { email_cliente: email, nombre_cliente: nombre, telefono_cliente: telefono, ciudad } = pedido;
    const detalle = normalizarDetalleCompra(pedido.detalle_compra).filter(line => !line.es_envio);
    if (!detalle.length || !ciudad || !email || !nombre || !telefono) {
      return NextResponse.json({ error: 'El pedido está incompleto. Revisa los datos de envío.' }, { status: 400 });
    }
// LEGACY-WOMPI | FASE 03 | INICIO · quoteOrder revalida tallas y precios. Pruebas en payment-flow.test.cjs.
//     const { data: productos, error: productosError } = await supabaseAdmin.from('productos')
//       .select('*').in('id', detalle.map(line => line.id));
//     if (productosError) throw new Error('No se pudieron validar los precios');
//     let total = getCostoEnvioCheckout(ciudad);
//     for (const line of detalle) {
//       const producto = productos?.find(p => String(p.id) === String(line.id));
//       const quantity = Number(line.quantity);
//       if (!producto || !producto.activo || producto.solo_catalogo || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100 || Number(line.precio) !== Number(producto.precio)) {
//         return NextResponse.json({ error: 'El catálogo cambió o el pedido no es válido. Actualiza tu carrito.' }, { status: 409 });
//       }
//       total += Number(producto.precio) * quantity;
//     }
//     if (!Number.isFinite(total) || total <= 0 || Math.round(total * 100) !== Math.round(Number(monto) * 100)) {
//       return NextResponse.json({ error: 'El total del pedido no coincide con el catálogo y el envío.' }, { status: 409 });
//     }
//
//     const amountInCents = Math.round(monto * 100);
// LEGACY-WOMPI | FASE 03 | FIN
    const quote = await quoteOrder(supabaseAdmin, detalle, ciudad);
    if (!quote || quote.amount.pesos !== Number(pedido.monto_total)) {
      return NextResponse.json({ error: 'El precio o las existencias cambiaron. Actualiza el carrito.' }, { status: 409 });
    }
    const amountInCents = toCentavos(quote.amount);
    // 2. Firma de integridad
    const integritySecret = process.env.WOMPI_INTEGRITY_SECRET;
    if (!integritySecret) {
      console.error('WOMPI_INTEGRITY_SECRET no está configurado en el servidor.');
      return NextResponse.json({ error: 'El pago no está disponible temporalmente.' }, { status: 503 });
    }
    const chainToHash = `${referencia}${amountInCents}COP${integritySecret}`;
    const integrity_signature = crypto.createHash('sha256').update(chainToHash).digest('hex');

    // 3. Determinar URL de redireccion dinamicamente
    const redirectUrlValid = `${getSiteUrl()}/gracias?ref=${encodeURIComponent(referencia)}${ciudad ? '&city=' + encodeURIComponent(ciudad) : ''}`;

    // Limpieza de telefono para Colombia (10 digitos empezando por 3)
    let rawPhone = (telefono || "3000000000").replace(/\D/g, '');
    if (rawPhone.startsWith('57') && rawPhone.length > 10) {
      rawPhone = rawPhone.substring(2);
    }
    const cleanPhone = rawPhone.substring(0, 10);

    const transactionPayload: Record<string, unknown> & { payment_method?: { type: string; phone_number?: string; installments?: number; token?: string; financial_institution_code?: string } } = {
      amount_in_cents: amountInCents,
      currency: "COP",
      customer_email: email?.trim().toLowerCase() || "cliente@softlingerie.com",
      reference: referencia,
      ...(typeof sessionId === 'string' && sessionId.length <= 512 && { session_id: sessionId }),
      signature: integrity_signature,
      // Son los tokens de los documentos presentados y aceptados en la interfaz.
      ...(nativePayment && {
        acceptance_token: acceptance.acceptance_token,
        accept_personal_auth: acceptance.accept_personal_auth,
      }),
      redirect_url: redirectUrlValid,
      customer_data: {
        ...(typeof deviceId === 'string' && deviceId.length <= 512 && { device_id: deviceId }),
        phone_number: cleanPhone,
        full_name: (nombre || "Cliente Soft").trim().substring(0, 50)
      },
      ...(clientIp && { ip: clientIp }),
    };

    // Wompi exige payment_method_type además de payment_method (docs actualizadas).
    // Sin esto, producción suele responder con error de validación sobre payment_method.
    if (metodo === 'NEQUI') {
      let nequiDigits = String(paymentData?.phoneNequi ?? "").replace(/\D/g, "");
      if (nequiDigits.startsWith("57") && nequiDigits.length > 10) {
        nequiDigits = nequiDigits.slice(2);
      }
      const nequiPhone = nequiDigits.slice(0, 10);
      if (nequiPhone.length !== 10) {
        return NextResponse.json(
          { error: "Número Nequi inválido: debe tener 10 dígitos." },
          { status: 400 },
        );
      }
      transactionPayload.payment_method_type = "NEQUI";
      transactionPayload.payment_method = {
        type: "NEQUI",
        phone_number: nequiPhone,
      };
    } else if (metodo === 'CARD' || metodo === 'CREDIT_CARD' || metodo === 'DEBIT_CARD') {
      const token = paymentData?.token;
      if (!token || typeof token !== "string") {
        return NextResponse.json(
          { error: "No se pudo obtener el token de la tarjeta. Intenta de nuevo." },
          { status: 400 },
        );
      }
      transactionPayload.payment_method_type = "CARD";
      transactionPayload.payment_method = {
        type: "CARD",
        installments:
          metodo === "DEBIT_CARD" ? 1 : Number(paymentData?.installments) || 1,
        token,
      };
    } else if (metodo === 'PSE' || metodo === 'BANCOLOMBIA') {
      // Solo PSE y Bancolombia usan el Checkout Web Hosted de Wompi
// LEGACY-WOMPI | FASE 03 | INICIO · Usar los centavos exactos ya calculados.
//       const amountInCents = Math.round(monto * 100);
// LEGACY-WOMPI | FASE 03 | FIN

      // Asegurarnos de usar la llave pública correcta
      const publicKey = process.env.NEXT_PUBLIC_WOMPI_PUBLIC_KEY;
      
      if (!publicKey) {
        throw new Error("Llave pública de Wompi no encontrada en las variables de entorno.");
      }

      // IMPORTANTE: El parámetro se debe llamar 'signature:integrity'
      const hostedUrl = `https://checkout.wompi.co/p/?public-key=${publicKey}&currency=COP&amount-in-cents=${amountInCents}&reference=${referencia}&signature:integrity=${integrity_signature}&redirect-url=${encodeURIComponent(redirectUrlValid)}`;
      
      return NextResponse.json({ 
          url: hostedUrl 
      });
    }

    if (!transactionPayload.payment_method) {
      return NextResponse.json(
        {
          error: `Método de pago no válido o no soportado por esta vía: ${String(metodo ?? "")}`,
        },
        { status: 400 },
      );
    }

    console.info('Validación de solicitud Wompi', {
      reference: referencia, method: metodo, amountInCents,
      hasSession: Boolean(transactionPayload.session_id), hasDevice: Boolean(deviceId),
      hasIp: Boolean(clientIp), hasAcceptance: Boolean(transactionPayload.acceptance_token),
      hasPersonalAuth: Boolean(transactionPayload.accept_personal_auth),
    });
    const wompiRes = await fetch(`${process.env.NEXT_PUBLIC_WOMPI_API_URL}/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.WOMPI_PRIVATE_KEY}`
      },
      body: JSON.stringify(transactionPayload),
      signal: AbortSignal.timeout(30_000),
    });

    const wompiData = await wompiRes.json();
    console.info('Resultado de creación Wompi', { reference: referencia, id: wompiData.data?.id, status: wompiData.data?.status, httpStatus: wompiRes.status });

    if (!wompiRes.ok) {
      let errorMessage = "Error en la pasarela";
      if (wompiData.error && wompiData.error.messages) {
        const detailedMessages = Object.entries(wompiData.error.messages)
          .map(([field, msgs]: [string, unknown]) => {
            const msgStr = Array.isArray(msgs) ? msgs.join(', ') : String(msgs);
            return `${field}: ${msgStr}`;
          })
          .join(' | ');
        errorMessage = `Error de validacion: ${detailedMessages}`;
      } else {
        errorMessage = wompiData.error?.reason || wompiData.error?.type || errorMessage;
      }
      return NextResponse.json({ error: errorMessage }, { status: 400 });
    }

    // Evaluacion de estados silenciosos de rechazo
    if (wompiData.data && (wompiData.data.status === 'ERROR' || wompiData.data.status === 'DECLINED')) {
       return NextResponse.json({ 
           error: `Wompi declino la transaccion. Motivo: ${wompiData.data.status_message || 'Rechazo del banco'}`, 
       }, { status: 400 });
    }

    const urlFinal = wompiData.data?.payment_method?.extra?.async_payment_url || 
                     wompiData.data?.payment_method?.extra?.external_url ||
                     wompiData.data?.payment_method?.extra?.external_resource_url ||
                     wompiData.data?.payment_method?.extra?.async_url ||
                     wompiData.data?.extra?.async_payment_url ||
                     wompiData.data?.extra?.external_url ||
                     wompiData.data?.payment_method?.async_payment_url ||
                     wompiData.data?.payment_method?.external_url;

    // Control del error de URL no generada
    if ((metodo === 'PSE' || metodo === 'BANCOLOMBIA' || metodo === 'DAVIPLATA') && !urlFinal) {
        const motivoExtra = wompiData.data?.status_message || "Wompi no entregó URL de redirección";
        const bankCode = transactionPayload.payment_method?.financial_institution_code || `Directo (${metodo})`;
        return NextResponse.json({ 
            error: `El banco no generó el enlace. Motivo: ${motivoExtra}. (Metodo: ${bankCode}). Verifica que el método esté ACTIVO en tu Dashboard de Wompi.`, 
        }, { status: 400 });
    }

    return NextResponse.json({ 
        data: wompiData.data,
        url: urlFinal 
    });

  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'No se pudo procesar el pago' }, { status: 500 });
  }
}
