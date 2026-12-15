"use client";

import { useState, useEffect, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import { ExternalLink } from 'lucide-react';
import { supabase } from '@/app/lib/supabase';
import { getWompiSession } from '@/app/lib/wompi-browser';
import type { CheckoutPaymentData, WompiExitoPayload } from './checkout/checkout-types';
import type { WompiAcceptedContracts } from '@/app/lib/wompi-acceptance';

interface BotonWompiProps {
    montoTotal: number;
    referenciaPedido: string;
    onExito: (datos: WompiExitoPayload) => void;
    disabled?: boolean;
    metodo?: string | null;
    paymentData?: Partial<CheckoutPaymentData>;
    email?: string;
    nombre?: string;
    telefono?: string;
    pedidoId?: string | null; // Nuevo prop para vigilar el pedido en DB
    ciudad?: string; // Nueva prop
    acceptance?: WompiAcceptedContracts;
}

export default function BotonWompi({
    montoTotal, referenciaPedido, onExito, disabled, metodo, paymentData, email, nombre, telefono, pedidoId, ciudad, acceptance
}: BotonWompiProps) {
    const [cargando, setCargando] = useState(false);
    const [verificando, setVerificando] = useState(false);
    const [urlRedireccion, setUrlRedireccion] = useState<string | null>(null);
    const [transactionId, setTransactionId] = useState<string | null>(null);
    const busy = useRef(false);
    const completed = useRef(false);
    const onExitoRef = useRef(onExito);
    useEffect(() => { onExitoRef.current = onExito; }, [onExito]);

    // Sistema de Realtime para confirmacion instantanea via DB
    useEffect(() => {
        if (!pedidoId || !verificando) return;

        console.log("Iniciando vigilancia Realtime para pedido:", pedidoId);
        
        const channel = supabase
            .channel(`pago-${pedidoId}`)
            .on(
                'postgres_changes',
                { event: 'UPDATE', schema: 'public', table: 'ventas_realizadas', filter: `id=eq.${pedidoId}` },
                (payload) => {
                    if (payload.new.estado_pago === 'APROBADO') {
                        if (completed.current) return;
                        completed.current = true;
                        setVerificando(false);
                        setTransactionId(null);
                        toast.success("¡Pago confirmado por el sistema!");
                        onExitoRef.current(payload.new);
                    }
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [pedidoId, verificando]);

    /** Alinea pedido, stock y notificación si el webhook falló o aún no llegó. */
    const sincronizarVentaAprobada = useCallback(async (transactionId: string) => {
        try {
            const response = await fetch("/api/wompi/confirm", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ transactionId, reference: referenciaPedido }),
            });
            const result = await response.json();
            return response.ok && result.ok === true;
        } catch {
            return false;
        }
    }, [referenciaPedido]);

    // Comentario: Sistema de polling (Fallback en caso de que Realtime falle o sea lento)
    const iniciarPolling = (id: string) => {
        setTransactionId(id);
        setVerificando(true);
    };

    useEffect(() => {
        if (!transactionId || !verificando) return;
        let cancelled = false;
        let timeout: ReturnType<typeof setTimeout>;
        const controller = new AbortController();
        const started = Date.now();
        const poll = async () => {
            try {
                const res = await fetch('/api/wompi/status', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ transactionId, reference: referenciaPedido }),
                    signal: controller.signal,
                });
                const { data } = await res.json();
                if (cancelled) return;
                
                if (res.ok && data?.status === 'APPROVED') {
                    if (await sincronizarVentaAprobada(transactionId)) {
                        if (!cancelled && !completed.current) {
                            completed.current = true;
                            onExitoRef.current(data);
                            setVerificando(false);
                            setTransactionId(null);
                        }
                        return;
                    }
                } else if (res.ok && ['DECLINED', 'VOIDED', 'ERROR'].includes(data?.status)) {
                    const motivo = data.status_message || "La transacción no pudo ser procesada.";
                    toast.error(`Pago fallido: ${motivo}`);
                    setVerificando(false);
                    setTransactionId(null);
                    return;
                }
            } catch { /* Reintentar errores temporales, sin crear otra transacción. */ }
            if (cancelled) return;
            if (Date.now() - started > 10 * 60_000) {
                toast.error('La confirmación sigue pendiente. Consulta tu pedido en Rastreo antes de volver a pagar.');
                // Mantener bloqueado el botón evita un segundo cobro de un pago aún pendiente.
                return;
            }
            timeout = setTimeout(poll, 3000);
        };
        timeout = setTimeout(poll, 3000);
        return () => { cancelled = true; clearTimeout(timeout); controller.abort(); };
    }, [transactionId, verificando, referenciaPedido, sincronizarVentaAprobada]);

    const procesarPagoNativo = async () => {
        if (disabled || busy.current || verificando) return;
        if (!metodo) {
            toast.error("Elige un método de pago");
            return;
        }

        if (metodo === 'NEQUI' && (!paymentData?.phoneNequi)) {
            toast.error("Ingresa tu número de celular para Nequi");
            return;
        }
        if (!['PSE', 'BANCOLOMBIA'].includes(metodo) && !acceptance) {
            toast.error('Lee y acepta los dos documentos de Wompi para continuar.');
            return;
        }

        // Se eliminó la validación de PSE aquí porque ahora usamos el portal Hosted de Wompi

        busy.current = true;
        setCargando(true);
        setUrlRedireccion(null);

        // Mensaje de tranquilidad al usuario
        const toastId = toast.loading("Procesando tu pago de forma segura... Esto puede tardar hasta un minuto.", {
            style: { fontSize: '12px', fontWeight: 'bold' }
        });

        try {
            const finalPaymentData = { phoneNequi: paymentData?.phoneNequi, installments: paymentData?.installments, token: undefined as string | undefined };
            
            const esTarjeta = metodo === 'CARD' || metodo === 'CREDIT_CARD' || metodo === 'DEBIT_CARD';
            const session = (esTarjeta || metodo === 'NEQUI') ? await getWompiSession() : null;

            if (esTarjeta) {
                if (!paymentData?.cardNumber || !paymentData?.expiry || !paymentData?.cvv) {
                    toast.error("Completa todos los datos de la tarjeta");
                    setCargando(false);
                    toast.dismiss(toastId);
                    return;
                }
                const parts = paymentData.expiry.split('/').map((s: string) => s.replace(/\D/g, '').trim());
                const resToken = await fetch(`${process.env.NEXT_PUBLIC_WOMPI_API_URL}/tokens/cards`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.NEXT_PUBLIC_WOMPI_PUBLIC_KEY}` },
                    body: JSON.stringify({
                        number: paymentData.cardNumber.replace(/\D/g, ''),
                        cvc: paymentData.cvv.trim(),
                        exp_month: parts[0].padStart(2, '0'),
                        exp_year: parts[1].slice(-2),
                        card_holder: paymentData.cardHolder?.trim() || ''
                    })
                });
                const tokenRes = await resToken.json();
                if (!resToken.ok) throw new Error(tokenRes.error?.reason || "Datos de tarjeta inválidos");
                finalPaymentData.token = tokenRes.data.id;
            }

            const res = await fetch('/api/pagos', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    metodo,
                    acceptance,
                    sessionId: session?.sessionId,
                    deviceId: session?.deviceData?.deviceID,
                    paymentData: finalPaymentData,
                    referencia: referenciaPedido,
                    monto: montoTotal,
                    email,
                    nombre,
                    telefono,
                    ciudad // Enviamos la ciudad al backend
                })
            });

            const result = await res.json();

            if (result.maintenance === true) {
                toast.dismiss(toastId);
                window.location.assign('/mantenimiento');
                return;
            }

            if (!res.ok) throw new Error(result.error || "Error al procesar el pago");

            if (result.url) {
                // Para PSE y Bancolombia, redirigimos
                toast.dismiss(toastId);
                setUrlRedireccion(result.url);
                window.location.href = result.url;
            } else if (metodo === 'NEQUI' && result.data?.status === 'PENDING') {
                toast.success("¡Notificación enviada! Abre tu App Nequi ahora.", { id: toastId });
                iniciarPolling(result.data.id);
            } else if (result.data?.status === 'APPROVED') {
                toast.success("¡Pago aprobado!", { id: toastId });
                if (await sincronizarVentaAprobada(result.data.id)) {
                    completed.current = true;
                    onExito(result.data);
                } else iniciarPolling(result.data.id);
            } else {
                iniciarPolling(result.data.id);
            }
        } catch (error: unknown) {
            toast.error(error instanceof Error ? error.message : "Fallo en la pasarela de pagos", { id: toastId });
        } finally {
            busy.current = false;
            setCargando(false);
        }
    };

    if (urlRedireccion) {
        return (
            <div className="w-full bg-green-600 text-white py-6 rounded-2xl font-black text-[12px] uppercase tracking-widest flex flex-col items-center justify-center gap-2 shadow-xl animate-in zoom-in">
                <div className="flex items-center gap-3">
                    <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                    <ExternalLink size={18} /> REDIRIGIENDO AL PORTAL SEGURO...
                </div>
                <p className="text-[12px] opacity-60 normal-case font-medium">No cierres esta ventana</p>
            </div>
        );
    }

    if (verificando) {
        return (
            <div className="w-full bg-white p-8 rounded-[2rem] border-2 border-[#4a1d44]/10 text-center space-y-4 shadow-inner animate-pulse">
                <div className="w-10 h-10 border-4 border-[#4a1d44]/10 border-t-[#4a1d44] rounded-full animate-spin mx-auto" />
                <div>
                    <p className="text-xs font-black uppercase text-[#4a1d44] tracking-widest">Esperando confirmación</p>
                    <p className="text-[12px] text-[#4a1d44]/60 mt-1">{metodo === 'NEQUI' ? 'Por favor, confirma el pago en tu App Nequi' : 'Estamos consultando el estado de tu pago.'}</p>
                </div>
                <div className="pt-2">
                   <p className="text-[12px] italic opacity-40 italic">Esta ventana se actualizará automáticamente apenas confirmes.</p>
                </div>
            </div>
        );
    }

    return (
        <button type="button" disabled={disabled || cargando} onClick={procesarPagoNativo} className="flex min-h-16 w-full items-center justify-center gap-3 rounded-full bg-ink font-display text-base font-bold text-white shadow-xl shadow-ink/25 transition-colors hover:bg-brand-dark active:scale-[0.98] disabled:opacity-50">
            {cargando ? "Procesando de forma segura..." : "Finalizar pedido ahora"}
        </button>
    );
}
