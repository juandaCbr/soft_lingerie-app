// SC1. Identificar sesiones reales del pedido sin aceptar el modo desde la URL.
// SC1. Avisar antes de reservar la factura única real según la cotización devuelta por el servidor.
// SC1. Elegir el paso alojado con el selector del servidor. No cargar scripts Wompi durante Smart Checkout.
/**
 * Checkout en dos pasos en pantalla:
 * 1) Formulario: datos de contacto y envío (validación HTML5 en campos requeridos).
 * 2) Pago: se registra antes la fila en `ventas_realizadas` (estado PENDIENTE + referencia única Wompi)
 *    y luego el usuario paga con BotonWompi; el webhook/admin actualizarán el estado del pago.
 */
"use client";

import { SmartCheckout } from '@/components/checkout/SmartCheckout';
import { useState, useCallback, useMemo, useEffect } from "react";
import { useCart } from "@/context/CartContext";
import { COLOMBIA_COMPLETA } from "@/app/lib/colombia";
import { useRouter } from "next/navigation";
import Script from "next/script";
import toast from "react-hot-toast";
import { normalizeDocumentoCliente, normalizeNombreCliente, validarNombreCompleto } from "@/app/lib/utils";
import { getCostoEnvioCheckout } from "@/app/lib/checkout-config";
import { CheckoutPageHeader } from "@/components/checkout/CheckoutPageHeader";
import { CheckoutShippingForm } from "@/components/checkout/CheckoutShippingForm";
import { CheckoutPaymentStep, buildMetodosCheckout } from "@/components/checkout/CheckoutPaymentStep";
import { CheckoutOrderSummary } from "@/components/checkout/CheckoutOrderSummary";
import { CheckoutPaymentTrustBar } from "@/components/checkout/CheckoutPaymentTrustBar";
import { getCardBrand, formatExpiry } from "@/components/checkout/checkout-payment-utils";
import type {
  CheckoutFormData,
  CheckoutPaymentData,
  MetodoPagoWompi,
  WompiExitoPayload,
  CheckoutCartLine,
} from "@/components/checkout/checkout-types";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOCUMENTO_MIN_DIGITS = 6;
const DOCUMENTO_MAX_DIGITS = 15;

const buildDetalleCompraFromCart = (cartItems: CheckoutCartLine[]) =>
  cartItems.map(item => ({
    id: item.id, precio: Number(item.precio), quantity: Number(item.quantity),
    talla_id: item.talla?.id ?? item.talla_id ?? null,
  }));

export default function CheckoutPage() {
  const { cart, totalPrice, clearCart } = useCart();
  const router = useRouter();
  const [gateway,setGateway] = useState<'smart'|'wompi'|'blocked'>();
  const [live,setLive] = useState(false);
  const [pilot,setPilot] = useState(false);
  const [quoted,setQuoted] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    fetch('/api/checkout/provider',{cache:'no-store',signal:controller.signal})
      .then(async res=>res.ok?(await res.json()).provider:'blocked')
      .then(id=>setGateway(id==='smart'||id==='wompi'?id:'blocked'))
      .catch(()=>{if (!controller.signal.aborted) setGateway('blocked');});
    return ()=>controller.abort();
  },[]);

  const [loading, setLoading] = useState(false);
  const [preparandoPago, setPreparandoPago] = useState(false);
  const [metodoPagoSeleccionado, setMetodoPagoSeleccionado] = useState<MetodoPagoWompi | null>(null);

  const metodosCheckout = useMemo(() => buildMetodosCheckout(), []);

  const cambiarMetodo = (id: MetodoPagoWompi) => {
    setPaymentData((prev) => ({
      ...prev,
      cardNumber: "",
      cardHolder: "",
      expiry: "",
      cvv: "",
      installments: "1",
      phoneNequi: "",
    }));
    setMetodoPagoSeleccionado(id);
  };

  const [paymentData, setPaymentData] = useState<CheckoutPaymentData>({
    cardNumber: "",
    cardHolder: "",
    expiry: "",
    cvv: "",
    installments: "1",
    phoneNequi: "",
    phoneDaviplata: "",
    bankPSE: "",
    userType: "0",
    docType: "CC",
    docNumber: "",
  });

  const handlePaymentChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name } = e.target;
    let { value } = e.target;

    if (name === "cardNumber") {
      value = value.replace(/\D/g, "").substring(0, 16).replace(/(\d{4})(?=\d)/g, "$1 ");
    }

    if (name === "expiry") {
      const isDeleting = (e.nativeEvent as InputEvent).inputType === "deleteContentBackward";
      if (!isDeleting) {
        value = formatExpiry(value);
      }
    }

    setPaymentData((prev) => ({ ...prev, [name]: value }));
  };

  const cardBrand = getCardBrand(paymentData.cardNumber);

  const [referenciaUnica, setReferenciaUnica] = useState("");
  const [pedidoIdExistente, setPedidoIdExistente] = useState<string | null>(null);

  const [formData, setFormData] = useState<CheckoutFormData>({
    nombre: "",
    email: "",
    telefono: "",
    documento_cliente: "",
    departamento: "Cesar",
    ciudad: COLOMBIA_COMPLETA.Cesar[0] || "",
    direccion: "",
    barrio: "",
    apartamento: "",
  });

  const ciudadesDisponibles = COLOMBIA_COMPLETA[formData.departamento] || [];
  const costoEnvio = getCostoEnvioCheckout(formData.ciudad);
  const totalConEnvio = totalPrice + costoEnvio;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    if (name === "departamento") {
      setFormData(prev => ({ ...prev, departamento: value, ciudad: COLOMBIA_COMPLETA[value]?.[0] || '' }));
      return;
    }
    if (name === "documento_cliente") {
      setFormData((prev) => ({
        ...prev,
        documento_cliente: normalizeDocumentoCliente(value).slice(0, DOCUMENTO_MAX_DIGITS),
      }));
      return;
    }
    if (name === "nombre") {
      setFormData((prev) => ({
        ...prev,
        nombre: value.toLocaleUpperCase("es-CO"),
      }));
      return;
    }
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  /**
   * Paso intermedio antes de Wompi: persiste la venta en `ventas_realizadas`.
   * - `estado_pago: PENDIENTE` hasta que el webhook o el flujo confirme el pago.
   * - `referencia_wompi` enlaza el pedido con la transacción en Wompi.
   * Si el usuario vuelve atrás y reenvía, reutilizamos `pedidoIdExistente` (update).
   */
  const registrarPedidoPendiente = async (e: React.FormEvent) => {
    e.preventDefault();

    const email = formData.email.trim();
    if (!EMAIL_REGEX.test(email)) {
      toast.error("Introduce un correo válido.");
      return;
    }

    const documentoCliente = normalizeDocumentoCliente(formData.documento_cliente);
    if (documentoCliente.length < DOCUMENTO_MIN_DIGITS) {
      toast.error(`Introduce una número válido de (${DOCUMENTO_MIN_DIGITS} a ${DOCUMENTO_MAX_DIGITS} dígitos).`);
      return;
    }

    const nombreCliente = normalizeNombreCliente(formData.nombre);
    const errorNombre = validarNombreCompleto(formData.nombre);
    if (errorNombre) {
      toast.error(errorNombre);
      return;
    }
    if (!nombreCliente) {
      toast.error("Introduce tu nombre completo.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/checkout/order', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formData: { ...formData, nombre: nombreCliente, documento_cliente: documentoCliente },
          lines: buildDetalleCompraFromCart(cart), reference: referenciaUnica || undefined }),
      });
      const result = await response.json();
      if (result.maintenance === true) { router.replace('/mantenimiento'); return; }
      if (!response.ok) throw new Error(result.error || 'No se pudo preparar el pedido');
      if (gateway==='smart' && result.total!==totalConEnvio) throw new Error('El total cambió. Revisa tu carrito.');
      setPilot(result.pilot===true);
      setLive(result.live===true);
      setQuoted(result.total);
      setReferenciaUnica(result.reference);
      setPedidoIdExistente(result.id);

      setPreparandoPago(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
      toast.success("Información confirmada.");
    } catch (error: unknown) {
      console.error("Error registro inicial:", error);
      toast.error(error instanceof Error ? error.message : "Error al preparar el pedido.");
    } finally {
      setLoading(false);
    }
  };

  const handlePagoConfirmadoVisual = useCallback(
    async (transaccion: WompiExitoPayload) => {
      const status = transaccion.status || transaccion.estado_pago;
      if (status === "APPROVED" || status === "APROBADO") {
        toast.dismiss();
        toast.success("¡Pago exitoso detectado!");
        clearCart();
        router.push(`/gracias?ref=${referenciaUnica}&city=${encodeURIComponent(formData.ciudad)}${transaccion.status === 'APPROVED' && transaccion.id ? '&id=' + encodeURIComponent(transaccion.id) : ''}`);
      }
    },
    [referenciaUnica, formData.ciudad, clearCart, router],
  );

  const resetPaymentData = () => {
    setPaymentData({
      cardNumber: "",
      cardHolder: "",
      expiry: "",
      cvv: "",
      installments: "1",
      phoneNequi: "",
      phoneDaviplata: "",
      bankPSE: "",
      userType: "0",
      docType: "CC",
      docNumber: "",
    });
    setMetodoPagoSeleccionado(null);
  };

  const cartLines = cart as CheckoutCartLine[];
  if (!gateway || gateway==='blocked') return <p role="status" className="my-24 text-center">{gateway?'Checkout no disponible.':'Preparando checkout…'}</p>;

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 pb-16 pt-8 font-display text-ink sm:px-6 md:px-10 md:pt-12">
      {gateway==='wompi' && <>
      <Script src="https://checkout.wompi.co/widget.js" strategy="afterInteractive" />
      <Script src="https://wompijs.wompi.com/libs/js/v1.js" data-public-key={process.env.NEXT_PUBLIC_WOMPI_PUBLIC_KEY} strategy="afterInteractive" />
      </>}
      <CheckoutPageHeader />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] lg:gap-12">
        <div className="rounded-[2rem] bg-white p-6 shadow-xl shadow-ink/5 ring-1 ring-ink/5 md:p-10">
          {!preparandoPago ? (
            <CheckoutShippingForm
              formData={formData}
              ciudadesDisponibles={ciudadesDisponibles}
              onFieldChange={handleChange}
              onSubmit={registrarPedidoPendiente}
              loading={loading}
              cartEmpty={cart.length === 0}
            />
          ) : gateway==='smart' ? (
            <SmartCheckout live={live} pilot={pilot} reference={referenciaUnica} total={quoted} city={formData.ciudad} edit={()=>setPreparandoPago(false)}/>
          ) : (
            <CheckoutPaymentStep
              metodosPago={metodosCheckout}
              metodoPagoSeleccionado={metodoPagoSeleccionado}
              onSelectMetodo={cambiarMetodo}
              paymentData={paymentData}
              onPaymentChange={handlePaymentChange}
              cardBrand={cardBrand}
              totalConEnvio={totalConEnvio}
              referenciaUnica={referenciaUnica}
              onPagoExito={handlePagoConfirmadoVisual}
              formData={formData}
              pedidoIdExistente={pedidoIdExistente}
              onVolverAEditar={() => {
                resetPaymentData();
                setPreparandoPago(false);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          )}

          {gateway==='wompi' && <CheckoutPaymentTrustBar />}
        </div>

        <CheckoutOrderSummary
          cart={cartLines}
          totalPrice={totalPrice}
          costoEnvio={costoEnvio}
          totalConEnvio={totalConEnvio}
        />
      </div>
    </main>
  );
}
