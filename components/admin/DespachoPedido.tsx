// Fase 7.4. Confirmación en React con API administrativa. Aislar el formulario por pedido y no reutilizar guías.
'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Bike, Truck } from 'lucide-react';
import { CHECKOUT_ENVIO, esCiudadEnvioLocal } from '@/app/lib/checkout-config';
import { normalizeNombreCliente, formatDocumentoCliente } from '@/app/lib/utils';
import { DOMICILIO_LOCAL_ID } from '@/modules/transportadoras/catalogo';
import { guiaNacional, type Comercial } from '@/modules/transportadoras/despacho';

export type PedidoDespacho = {
  id: string | number;
  ciudad: string | null;
  nombre_cliente: string | null;
  documento_cliente?: string | null;
};

const endpoint = '/api/admin/despachos';
const field = 'mt-2 w-full rounded-2xl border border-[#4a1d44]/20 bg-[#fdf8f6] p-4 font-normal';
export function DespachoPedido({ pedido, cerrar, confirmado }: {
  pedido: PedidoDespacho; cerrar: () => void; confirmado: () => void;
}) {
  const local = esCiudadEnvioLocal(pedido.ciudad ?? '');
  const dialog = useRef<HTMLDialogElement>(null);
  const [opciones,setOpciones] = useState<Comercial[]>();
  const [seleccion,setSeleccion] = useState('');
  const [numero,setNumero] = useState('');
  const [error,setError] = useState('');
  const [guardando,setGuardando] = useState(false);
  const [revision,recargar] = useState(0);
  const guia = guiaNacional(numero);
  const id = local ? DOMICILIO_LOCAL_ID : opciones?.find(row => String(row.id) === seleccion)?.id;

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (local) return;
    const controller = new AbortController();
    async function cargar() {
      try {
        const res = await fetch(endpoint,{ cache:'no-store',signal:controller.signal });
        if (!res.ok) throw Error();
        const rows: Comercial[] = await res.json();
        if (!controller.signal.aborted) setOpciones(rows.filter(row => row.id > DOMICILIO_LOCAL_ID));
      } catch {
        if (!controller.signal.aborted) setError('No se pudo cargar el catálogo.');
      }
    }
    void cargar();
    return () => controller.abort();
  },[local,revision]);

  async function enviar(event: FormEvent) {
    event.preventDefault();
    if (guardando || id === undefined || (!local && !guia)) return;
    setGuardando(true);
    setError('');
    try {
      const res = await fetch(endpoint,{ method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({ ventaId:pedido.id,transportadoraId:id,
          ...(local ? { modalidad:'local' } : { modalidad:'nacional',guia }) }) });
      const result = await res.json();
      if (!res.ok || !result.ok) { setError(result.error || 'Revisa el pedido.'); return; }
      confirmado();
    } catch { setError('Sin confirmación. Revisa el pedido antes de volver a intentar.'); }
    finally { setGuardando(false); }
  }

  return <dialog ref={dialog} aria-labelledby="titulo-despacho"
    onCancel={event => { event.preventDefault(); if (!guardando) cerrar(); }}
    className="m-auto w-[min(92vw,29rem)] rounded-3xl bg-white p-7 text-[#4a1d44] shadow-xl backdrop:bg-black/50">
    <form onSubmit={enviar} className="space-y-5">
      <header className="text-center">
        <div className="mx-auto mb-3 w-fit rounded-full bg-[#fdf8f6] p-4">{local ? <Bike size={32}/> : <Truck size={32}/>}</div>
        <h2 id="titulo-despacho" className="font-display text-3xl font-bold">{local ? 'Despacho local' : 'Despacho nacional'}</h2>
        <p className="mt-2 text-sm">{normalizeNombreCliente(pedido.nombre_cliente ?? '')}</p>
        {pedido.documento_cliente && <p className="text-sm">Cédula {formatDocumentoCliente(pedido.documento_cliente)}</p>}
      </header>
      <fieldset disabled={guardando} className="space-y-4 text-sm font-semibold">
        {local ? <p>¿Confirmas el envío con domiciliario en {CHECKOUT_ENVIO.ciudadLocal}?</p> : <>
          {opciones?.length ? <>
            <label className="block">Transportadora
              <select required className={field} value={seleccion} onChange={e => setSeleccion(e.target.value)}>
                <option value="">Selecciona una empresa</option>
                {opciones.map(row => <option key={row.id} value={row.id}>{row.nombre}</option>)}
              </select>
            </label>
            <label className="block">Número de guía
              <input className={field} required autoComplete="off" maxLength={100} value={numero}
                onChange={e => setNumero(e.target.value)} aria-invalid={!!numero && !guia} />
            </label>
            {numero && !guia && <p role="alert">Escribe una guía nacional válida, sin el prefijo interno de domicilio.</p>}
          </> : opciones ? <p>No hay transportadoras comerciales activas.</p> :
            !error && <p role="status">Cargando transportadoras…</p>}
          {(error || opciones?.length === 0) && <button type="button" className="underline" onClick={() => {
            setSeleccion(''); setOpciones(undefined); setError(''); recargar(n => n+1);
          }}>Actualizar transportadoras</button>}
        </>}
        {error && <p role="alert" className="text-red-800">{error}</p>}
        <button disabled={guardando || id === undefined || (!local && !guia)}
          className="w-full rounded-2xl bg-[#4a1d44] p-4 text-white disabled:opacity-50">
          {guardando ? 'Guardando…' : local ? 'Confirmar domicilio' : 'Confirmar despacho'}
        </button>
        <button type="button" onClick={cerrar} className="w-full py-2">Cancelar</button>
      </fieldset>
    </form>
  </dialog>;
}
