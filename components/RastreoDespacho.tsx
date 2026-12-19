// Fase 7.5. Rastreo React con la RPC limitada de Supabase. No enviar datos del pedido a terceros ni mostrar guías internas.
'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, Bike, Copy, MapPin } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/app/lib/supabase';
import { CHECKOUT_ENVIO, esCiudadEnvioLocal } from '@/app/lib/checkout-config';
import { DOMICILIO_LOCAL_ID, enlaceRastreo } from '@/modules/transportadoras/catalogo';

type Envio = {
  transportadora_id: number | null;
  empresa_envio: string | null;
  numero_guia: string | null;
  ciudad: string | null;
};

function EnlaceExterno({ id }: { id: number }) {
  const [url,setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vigente = true;
    async function consultar() {
      try {
        const { data,error } = await supabase.rpc('url_rastreo_transportadora',{ p_id:id });
        if (vigente && !error) setUrl(enlaceRastreo(data));
      } catch {
        // La guía y su copia siguen disponibles aunque falle la consulta del enlace.
      }
    }
    void consultar();
    return () => { vigente = false; };
  },[id]);
  return url && <a href={url} target="_blank" rel="noopener noreferrer"
    className="inline-flex min-h-12 items-center gap-3 rounded-full bg-ink px-6 text-sm font-bold text-white shadow-md transition-colors hover:bg-brand-dark">
    Ir a rastrear ahora <ArrowRight size={16} />
  </a>;
}

async function copiarGuia(guia: string) {
  try {
    await navigator.clipboard.writeText(guia);
    toast.success('Número de guía copiado');
  } catch {
    toast.error('Selecciona la guía y cópiala manualmente.');
  }
}

export function RastreoDespacho({ pedido }: { pedido: Envio }) {
  const id = pedido.transportadora_id;
  const guia = pedido.numero_guia?.trim();
  const local = id === DOMICILIO_LOCAL_ID || (id == null && esCiudadEnvioLocal(pedido.ciudad ?? ''));
  if (local) return <div className="flex items-center gap-5">
    <div className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-white text-ink shadow-sm"><Bike size={28} /></div>
    <div>
      <p className="mb-1 text-sm font-semibold text-brand-dark">Envío local</p>
      <p className="text-[15px] font-medium leading-relaxed text-ink">
        ¡Buenas noticias! En breve un domiciliario llevará tu pedido directamente a tu puerta en {CHECKOUT_ENVIO.ciudadLocal}.
      </p>
    </div>
  </div>;
  return <div className="flex items-start gap-4">
    <div className="hidden h-14 w-14 shrink-0 place-items-center rounded-full bg-white text-ink shadow-sm sm:grid"><MapPin size={26} /></div>
    <div className="min-w-0 flex-1">
      <p className="break-words text-sm font-semibold text-brand-dark">{pedido.empresa_envio || 'Envío nacional'}</p>
      {guia && !/^DOMICILIO-/i.test(guia) && <>
        <div className="mb-4 mt-1 flex items-center gap-3">
          <p className="min-w-0 break-all text-lg font-semibold tabular-nums">Guía: <span className="select-all">{guia}</span></p>
          <button type="button" onClick={() => void copiarGuia(guia)} aria-label="Copiar número de guía"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-ink ring-1 ring-ink/10">
            <Copy size={16} />
          </button>
        </div>
        {id != null && id > DOMICILIO_LOCAL_ID && <EnlaceExterno key={id} id={id} />}
      </>}
    </div>
  </div>;
}
