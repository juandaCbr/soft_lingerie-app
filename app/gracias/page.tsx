// SC1. Permitir reintentos reales solo al recibir un estado terminal verificado.
// SC1. Usar la cobertura del servidor tras confirmar Smart Checkout sin depender de la URL.
// SC1. Permitir otro intento solo si la API verificó la cancelación de este pedido.
// SC1. Acotar consultas al servidor y permitir otro intento del mismo pedido solo tras rechazo verificado.
// SC1. Verificar el retorno de Smart Checkout en servidor. Vaciar el carrito solo con confirmación real.
"use client";

import { SmartCheckout } from '@/components/checkout/SmartCheckout';
import Link from "next/link";
import { CheckCircle, ShoppingBag, Search, ClipboardCheck, Bike, Truck } from "lucide-react";
import { useEffect, useEffectEvent, useState, Suspense } from "react";
import { useSearchParams } from 'next/navigation';
import toast from 'react-hot-toast';
import { useCart } from "@/context/CartContext";
import { esCiudadEnvioLocal } from "@/app/lib/checkout-config";
import { CieloRosa } from "@/components/ui/CieloRosa";

function GraciasContent() {
    const searchParams = useSearchParams();
    const referencia = searchParams.get('ref') || '---';
    const [esValledupar, setEsValledupar] = useState(false);
    const [paymentState, setPaymentState] = useState<'checking' | 'approved' | 'pending' | 'failed' | 'test' | 'unknown'>('checking');

    const [retry, setRetry] = useState<{query:string;total:number;live:boolean}|null>(null);
    const query = searchParams.toString();
    const cartContext = useCart();
    const clearCart = useEffectEvent(() => cartContext?.clearCart?.());

    // Tras PSE / checkout hosted, Wompi suele añadir el id de transacción a la URL de retorno.
    useEffect(() => {
        // Un refresco de sesión no debe reiniciar las consultas.
        const searchParams = new URLSearchParams(query);
        const txId =
            searchParams.get("id") ||
            searchParams.get("transactionId") ||
            searchParams.get("transaction_id");
        const ref = searchParams.get("ref");
        let cancelled = false;
        let timeout: ReturnType<typeof setTimeout>;
        const controller = new AbortController();
        const started = Date.now();
        const smart = searchParams.get('smart')==='1' || searchParams.has('ref_payco') || searchParams.has('x_ref_payco');
        let attempts = 0;
        const confirm = async () => {
            if (!txId && !ref) { setPaymentState('failed'); return; }
            try {
// LEGACY-WOMPI | SC1 | INICIO · Seleccionar confirmación según el retorno.
//                 const response = await fetch('/api/wompi/confirm', {
// LEGACY-WOMPI | SC1 | FIN
                attempts++;
                const response = await fetch(smart?'/api/davipay/status':'/api/wompi/confirm', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(smart?{reference:ref,refPayco:searchParams.get('ref_payco') || searchParams.get('x_ref_payco')}:{ transactionId: txId, reference: ref }), signal: AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]),
                });
                const result = await response.json();
                if (cancelled) return;
                if (response.ok && result.ok === true) {
                    setEsValledupar(smart ? result.localDelivery === true : esCiudadEnvioLocal(searchParams.get('city') || ''));
                    setPaymentState('approved');
                    void clearCart();
                    return;
                }
                if (smart && response.ok && result.test === true && result.status === 'APPROVED') {
                    setPaymentState('test');
                    return;
                }
                if (smart && response.ok && result.retry === true && ['DECLINED','FAILED','CANCELLED'].includes(result.status)
                    && Number.isSafeInteger(result.total) && result.total > 0) {
                    setRetry({query,total:result.total,live:result.test===false});
                    setPaymentState('failed');
                    return;
                }
                if (smart && [400,403,409,429].includes(response.status)) { setPaymentState('unknown'); return; }
                if (['DECLINED', 'ERROR', 'VOIDED', 'FAILED'].includes(result.status)) { setPaymentState('failed'); return; }
                setPaymentState('pending');
            } catch { if (!cancelled) setPaymentState('pending'); }
            if (cancelled) return;
            if (smart && (attempts >= 5 || Date.now()-started >= 45000)) {
                setPaymentState('unknown');
                return;
            }
            if (!cancelled && Date.now() - started < 2 * 60_000) timeout = setTimeout(confirm, 3000);
        };
        timeout = setTimeout(() => {
            setRetry(null);
            setPaymentState('checking');
            void confirm();
        }, 0);
        return () => { cancelled = true; clearTimeout(timeout); controller.abort(); };
    }, [query]);

    const copiarReferencia = () => {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
            navigator.clipboard.writeText(referencia);
            toast.success("¡Número de pedido copiado!");
        }
    };

    if (paymentState !== 'approved') return (
        <main className="mx-auto min-h-screen max-w-xl px-6 py-20 text-center text-ink space-y-6">
            <h1 className="font-display text-3xl font-bold">{
                paymentState === 'test' ? 'Prueba aprobada' :
                paymentState === 'unknown' ? 'Pago sin confirmar' :
                paymentState === 'failed' ? 'El pago no fue aprobado' : 'Estamos verificando tu pago'
            }</h1>
            <p>{paymentState === 'test' ? 'La prueba terminó sin aprobar una venta real. Conservamos tu carrito.' :
                paymentState === 'failed' && retry?.query === query ? 'Conservamos tu carrito. Puedes volver a pagar este pedido.' :
                'Conservamos tu carrito. Consulta el estado de tu pedido antes de intentar otro pago.'}</p>
            {paymentState === 'failed' && retry?.query === query &&
                <SmartCheckout live={retry.live} key={query} reference={referencia} total={retry.total} city={searchParams.get('city') || ''}/>}
            {paymentState === 'unknown' && <button className="underline" onClick={()=>window.location.reload()}>Volver a verificar</button>}
            <p>Referencia: {referencia}</p>
            <Link className="inline-block underline" href={`/rastreo?ref=${encodeURIComponent(referencia)}`}>Consultar mi pedido</Link>
        </main>
    );

    return (
        <main className="min-h-screen bg-cream px-2 pb-16 font-display text-ink sm:px-3">
            {/* Celebración en el cielo rosa de la marca */}
            <CieloRosa className="px-6 pb-40 pt-14 text-center md:pb-48 md:pt-20">
                <div className="relative mx-auto mb-6 grid h-20 w-20 place-items-center rounded-full bg-white text-ink shadow-xl shadow-ink/15 animate-in zoom-in duration-500">
                    <CheckCircle size={40} strokeWidth={2.25} />
                </div>
                <h1 className="relative text-5xl font-bold leading-[0.95] tracking-[-0.04em] md:text-7xl">
                    ¡Gracias por tu compra!
                </h1>
                <p className="relative mx-auto mt-5 max-w-lg text-base leading-relaxed text-ink/75 md:text-lg">
                    Tu pago ha sido procesado con éxito. Hemos recibido tu pedido correctamente.
                </p>
            </CieloRosa>

            <div className="relative z-10 mx-auto -mt-28 max-w-2xl space-y-4 px-2 text-center sm:px-4">
                {/* MENSAJE INTELIGENTE SEGÚN CIUDAD */}
                <div className={`rounded-[2rem] p-6 shadow-xl shadow-ink/10 ring-1 transition-all duration-700 md:p-8 ${esValledupar ? 'bg-ink text-white ring-ink' : 'bg-white ring-ink/5'}`}>
                    {esValledupar ? (
                        <div className="flex flex-col items-center gap-4">
                            <div className="grid h-16 w-16 place-items-center rounded-full bg-brand-accent text-ink">
                                <Bike size={30} />
                            </div>
                            <div>
                                <h3 className="text-2xl font-bold tracking-[-0.03em]">Prioridad Valledupar 💖</h3>
                                <p className="mt-2 text-base leading-relaxed text-white/75">
                                    ¡Estás en nuestra ciudad! Un domiciliario saldrá en breve hacia tu dirección para entregarte <strong className="text-brand-accent">hoy mismo</strong>.
                                </p>
                            </div>
                        </div>
                    ) : (
                        <div className="flex flex-col items-center gap-4">
                            <div className="grid h-16 w-16 place-items-center rounded-full bg-brand-accent text-ink">
                                <Truck size={30} />
                            </div>
                            <div>
                                <h3 className="text-2xl font-bold tracking-[-0.03em]">Envío nacional</h3>
                                <p className="mt-2 text-base leading-relaxed text-ink/70">
                                    Estamos preparando tu paquete para entregarlo a la transportadora lo antes posible.
                                </p>
                            </div>
                        </div>
                    )}
                </div>

                {/* CUADRO DE REFERENCIA */}
                <div className="rounded-[2rem] bg-white p-6 ring-1 ring-ink/5">
                    <p className="text-sm font-semibold text-brand-dark">Referencia de pedido</p>
                    <div className="mt-2 flex items-center justify-center gap-3">
                        <code className="font-display text-2xl font-bold tabular-nums tracking-tight text-ink">{referencia}</code>
                        <button onClick={copiarReferencia} aria-label="Copiar referencia" className="grid h-10 w-10 place-items-center rounded-full text-ink/55 transition-colors hover:bg-brand-accent/60 hover:text-ink">
                            <ClipboardCheck size={20} />
                        </button>
                    </div>
                </div>

                <div className="flex flex-col items-center justify-center gap-3 pt-4 sm:flex-row">
                    <Link
                        href={`/rastreo?ref=${referencia}`}
                        className="flex min-h-14 w-full items-center justify-center gap-3 rounded-full bg-ink px-8 text-sm font-bold text-white shadow-xl shadow-ink/25 transition-colors hover:bg-brand-dark active:scale-[0.98] sm:w-auto"
                    >
                        <Search size={18} />
                        Rastrear pedido
                    </Link>

                    <Link
                        href="/productos"
                        className="flex min-h-14 w-full items-center justify-center gap-3 rounded-full bg-white px-8 text-sm font-bold text-ink ring-1 ring-ink/15 transition-colors hover:bg-brand-accent/50 active:scale-[0.98] sm:w-auto"
                    >
                        <ShoppingBag size={18} />
                        Seguir comprando
                    </Link>
                </div>
            </div>
        </main>
    );
}

export default function GraciasPage() {
    return (
        <Suspense fallback={<div className="min-h-screen bg-cream" />}>
            <GraciasContent />
        </Suspense>
    );
}
