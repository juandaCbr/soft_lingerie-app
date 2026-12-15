"use client";

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { ArrowUpRight, CheckCircle2, Eye, Loader2, RefreshCw, Wrench } from 'lucide-react';
import type { MaintenanceState } from '@/app/lib/maintenance';

export function MaintenanceControl() {
  const [state, setState] = useState<MaintenanceState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback((signal?: AbortSignal) => {
    return fetch('/api/admin/maintenance', { cache: 'no-store', signal }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo consultar el estado.');
      return result;
    }).then(result => {
      if (signal?.aborted) return;
      setState(result); setError(null);
    }).catch(error => {
      if (!signal?.aborted) setError(error instanceof Error ? error.message : 'No se pudo consultar el estado.');
    }).finally(() => { if (!signal?.aborted) setLoading(false); });
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const toggle = async () => {
    if (!state?.configured || saving || loading || error) return;
    setSaving(true);
    try {
      const response = await fetch('/api/admin/maintenance', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !state.enabled }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo guardar el cambio.');
      setState(result); setError(null);
      toast.success(result.enabled ? 'Modo mantenimiento activado. Los pedidos y cobros nuevos están pausados.' : 'Tienda abierta nuevamente.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'No se pudo guardar el cambio.');
      toast.error('No se confirmó el cambio. Actualiza el estado antes de volver a intentar.');
    } finally { setSaving(false); }
  };

  return (
    <section aria-labelledby="maintenance-title" className={`mb-8 rounded-[2rem] border bg-white p-5 shadow-sm sm:p-7 ${state?.enabled ? 'border-[#4a1d44]/25' : 'border-[#4a1d44]/10'}`}>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${state?.enabled ? 'bg-ink text-white' : 'bg-brand-accent/50 text-ink'}`}><Wrench size={23} aria-hidden /></div>
          <div className="min-w-0">
            <h2 id="maintenance-title" className="text-xl font-bold">Modo mantenimiento</h2>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink/65">Pausa todas las páginas públicas y dirige a tus visitantes a WhatsApp. Conservas el acceso al panel para gestionar tus pedidos.</p>
            <p aria-live="polite" className="mt-3 inline-flex items-center gap-2 text-sm font-semibold">
              {loading || saving ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <CheckCircle2 size={16} aria-hidden />}
              {saving ? 'Guardando cambio…' : loading ? 'Consultando estado…' : error ? 'Estado pendiente de confirmar' : !state?.configured ? 'Configuración pendiente' : state.enabled ? 'Mantenimiento activo · ventas online pausadas' : 'Tienda abierta'}
            </p>
          </div>
        </div>
        <button type="button" role="switch" aria-checked={state?.enabled ?? false} aria-label="Activar modo mantenimiento" onClick={toggle}
          disabled={loading || saving || !state?.configured || Boolean(error)}
          className={`inline-flex min-h-12 shrink-0 items-center justify-between gap-4 self-start rounded-full px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink disabled:cursor-wait disabled:opacity-50 ${state?.enabled ? 'bg-ink text-white' : 'bg-cream text-ink ring-1 ring-ink/10'}`}>
          {state?.enabled ? 'Activado' : 'Desactivado'}
          <span aria-hidden className={`flex h-7 w-12 items-center rounded-full px-1 ${state?.enabled ? 'justify-end bg-white/30' : 'justify-start bg-ink/15'}`}><span className="h-5 w-5 rounded-full bg-white shadow-sm" /></span>
        </button>
      </div>
      {error && <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 text-sm text-rose-700"><p>{error}</p><button type="button" onClick={() => { setLoading(true); void load(); }} className="inline-flex min-h-11 items-center gap-2 underline"><RefreshCw size={15} aria-hidden /> Actualizar estado</button></div>}
      {state && !state.configured && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm leading-relaxed text-amber-900">Para habilitar el interruptor, aplica la migración <code className="break-all">2026-12-15-modo-mantenimiento.sql</code> en Supabase. La tienda sigue abierta hasta que lo actives.</p>}
      <div className="mt-5 flex flex-col gap-3 border-t border-ink/5 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[13px] text-ink/60">Los cambios se aplican sin recompilar ni reiniciar el servidor.</p>
        <Link href={state?.enabled ? '/mantenimiento' : '/'} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 w-fit items-center gap-2 rounded-full bg-brand-accent/45 px-4 py-2 text-sm font-semibold transition-colors hover:bg-brand-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink"><Eye size={17} aria-hidden /> {state?.enabled ? 'Ver mantenimiento' : 'Ver tienda'} <ArrowUpRight size={15} aria-hidden /></Link>
      </div>
    </section>
  );
}
