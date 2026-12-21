// Tras fase 7. Numeración visible de pedidos en Supabase. Conservar referencias de pago e historial.
// L2. Reservar el envío en el pedido firmado sin pasar la ciudad al botón de pago.
// L2. Registrar el pedido y abrir solo Smart Checkout con el total verificado en servidor.
"use client";

import { SmartCheckout } from '@/components/checkout/SmartCheckout';
import { useState, useEffect } from "react";
import { useCart } from "@/context/CartContext";
import { COLOMBIA_COMPLETA } from "@/app/lib/colombia";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { normalizeDocumentoCliente, normalizeNombreCliente, validarNombreCompleto } from "@/app/lib/utils";
import { getCostoEnvioCheckout, MENSAJE_MINIMO_DAVIPAY, MINIMO_DAVIPAY_COP } from "@/app/lib/checkout-config";
import { CheckoutPageHeader } from "@/components/checkout/CheckoutPageHeader";
import { CheckoutShippingForm } from "@/components/checkout/CheckoutShippingForm";
import { CheckoutOrderSummary } from "@/components/checkout/CheckoutOrderSummary";
import type {
  CheckoutFormData,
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
  const { cart, totalPrice } = useCart();
  const router = useRouter();
  const [gateway,setGateway] = useState<'smart'|'blocked'>();
  const [live,setLive] = useState(false);
  const [pilot,setPilot] = useState(false);
  const [quoted,setQuoted] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    fetch('/api/checkout/provider',{cache:'no-store',signal:controller.signal})
      .then(async res=>res.ok?(await res.json()).provider:'blocked')
      .then(id=>setGateway(id==='smart'?id:'blocked'))
      .catch(()=>{if (!controller.signal.aborted) setGateway('blocked');});
    return ()=>controller.abort();
  },[]);

  const [loading, setLoading] = useState(false);
  const [preparandoPago, setPreparandoPago] = useState(false);
  const [numeroPedido, setNumeroPedido] = useState<number | null>(null);
  const [referenciaUnica, setReferenciaUnica] = useState("");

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
  // La cotización definitiva repite esta regla con los nombres del catálogo en servidor.
  const costoEnvio = getCostoEnvioCheckout(formData.ciudad, cart);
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

  // Conservar la referencia del pedido firmado al editar el envío.
  const registrarPedidoPendiente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.ciudad && totalConEnvio < MINIMO_DAVIPAY_COP) {
      toast.error(MENSAJE_MINIMO_DAVIPAY);
      return;
    }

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
      if (result.total!==totalConEnvio) throw new Error('El total cambió. Revisa tu carrito.');
      setPilot(result.pilot===true);
      setLive(result.live===true);
      setQuoted(result.total);
      setNumeroPedido(result.numeroPedido ?? null);
      setReferenciaUnica(result.reference);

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

  const cartLines = cart as CheckoutCartLine[];
  if (!gateway || gateway==='blocked') return <p role="status" className="my-24 text-center">{gateway?'Checkout no disponible.':'Preparando checkout…'}</p>;

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 pb-16 pt-8 font-display text-ink sm:px-6 md:px-10 md:pt-12">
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
          ) : (
            <SmartCheckout numeroPedido={numeroPedido} live={live} pilot={pilot} reference={referenciaUnica} total={quoted} edit={()=>setPreparandoPago(false)}/>
          )}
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
