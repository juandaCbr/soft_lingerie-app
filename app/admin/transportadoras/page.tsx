// Fase 7.4. Panel Next.js con API privada y paginación administrativa para el catálogo de despachos.
// Mantener el domicilio protegido y validar todo enlace antes de abrirlo.
'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ExternalLink, LockKeyhole, Plus, Truck } from 'lucide-react';
import { AdminPaginationBar } from '@/components/admin/AdminPaginationBar';
import { useAdminListPagination } from '@/app/hooks/useAdminListPagination';
import { DOMICILIO_LOCAL_ID, enlaceRastreo, nombreComercial, type Transportadora } from '@/modules/transportadoras/catalogo';

const endpoint = '/api/admin/transportadoras';
const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#4a1d44] px-5 py-3 text-sm font-semibold text-white hover:bg-[#62295b] disabled:opacity-50';
const secondary = 'rounded-xl border border-[#4a1d44]/20 px-4 py-2 text-sm font-semibold hover:bg-[#fdf8f6]';
const field = 'mt-2 block w-full rounded-xl border border-[#4a1d44]/25 p-3 font-normal';
type List = { rows: Transportadora[]; total: number };

function TestLink({ url }: { url: string }) {
  const href = enlaceRastreo(url);
  return href && <a href={href} target="_blank" rel="noopener noreferrer"
    className="inline-flex items-center gap-1 text-sm font-semibold underline underline-offset-4">
    Probar enlace <ExternalLink size={14} aria-hidden />
  </a>;
}

function Editor({ item, close, saved }: {
  item: Transportadora | null; close: () => void; saved: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name,setName] = useState(item?.nombre ?? '');
  const [url,setUrl] = useState(item?.url_rastreo ?? '');
  const [active,setActive] = useState(item?.activa ?? true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  const invalid = !!url.trim() && !enlaceRastreo(url);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || invalid) return;
    const nombre = nombreComercial(name);
    if (!nombre) return setError('Usa un nombre comercial válido. Domicilio Local, Otro y Envia están reservados.');
    setBusy(true);
    setError('');
    try {
      const res = await fetch(endpoint, {
        method: item ? 'PATCH' : 'POST', headers: { 'Content-Type':'application/json' },
        body: JSON.stringify({ nombre, url_rastreo: enlaceRastreo(url), activa: active,
          ...(item && { id:item.id, actualizado_en:item.actualizado_en }) }),
      });
      if (!res.ok) { setError((await res.json()).error); return; }
      const updated = await fetch('/api/admin/revalidate-display', { method:'POST' }).catch(() => null);
      saved(nombre + (active ? ' guardada y activa.' : ' guardada como inactiva.') +
        (updated?.ok ? '' : ' No se pudo actualizar la caché de la tienda.'));
    } catch { setError('Sin confirmación del servidor. Actualiza el listado antes de repetir.'); }
    finally { setBusy(false); }
  }

  return <dialog ref={dialog} onCancel={event => { event.preventDefault(); if (!busy) close(); }}
    aria-labelledby="editor-title" className="m-auto w-[min(92vw,30rem)] rounded-3xl bg-white p-6 text-[#4a1d44] shadow-xl backdrop:bg-black/40">
    <form onSubmit={submit} className="space-y-5">
      <h2 id="editor-title" className="font-serif text-2xl font-bold">{item ? 'Editar' : 'Nueva'} transportadora</h2>
      <fieldset disabled={busy} className="space-y-4 text-sm">
        <label className="block font-semibold">Nombre comercial
          <input className={field} required maxLength={100} value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label className="block font-semibold">Enlace de rastreo (opcional)
          <input className={field} type="url" maxLength={2048} placeholder="https://" value={url}
            aria-invalid={invalid} onChange={e => setUrl(e.target.value)} />
        </label>
        {invalid ? <p role="alert" className="text-red-800">Ingresa un enlace HTTPS válido sin credenciales.</p>
          : url.trim() ? <TestLink url={url} /> : <p>Usa la página oficial de rastreo sin incluir números de guía.</p>}
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" className="size-4 accent-[#4a1d44]" checked={active} onChange={e => setActive(e.target.checked)} />
          Activa para nuevos despachos
        </label>
        {!active && <p>Se conservarán los pedidos anteriores.</p>}
        {error && <p role="alert" className="text-red-800">{error}</p>}
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" className={secondary} onClick={close}>Cancelar</button>
          <button className={primary} disabled={invalid || busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </fieldset>
    </form>
  </dialog>;
}

export default function TransportadorasPage() {
  const [list,setList] = useState<List>({ rows:[],total:0 });
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState(false);
  const [notice,setNotice] = useState('');
  const [revision,refresh] = useState(0);
  const [editor,setEditor] = useState<Transportadora | null>();
  const { page,setPage,totalPages } = useAdminListPagination(list.total);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError(false);
      try {
        const res = await fetch(endpoint+'?page='+page, { signal:controller.signal,cache:'no-store' });
        if (!res.ok) throw Error();
        const data: List = await res.json();
        if (!controller.signal.aborted) setList(data);
      } catch { if (!controller.signal.aborted) setError(true); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [page,revision]);

  return <main className="min-h-screen bg-[#fdf8f6] pt-16 text-[#4a1d44] md:pt-20">
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <Link href="/admin" className="inline-flex items-center gap-2 text-sm font-semibold"><ArrowLeft size={16} /> Panel administrativo</Link>
      <header className="flex flex-wrap items-center justify-between gap-5">
        <div><h1 className="font-serif text-4xl font-bold">Transportadoras</h1>
          <p className="mt-2 text-sm">Solo las empresas activas aparecen en los nuevos despachos nacionales.</p></div>
        <button className={primary} onClick={() => setEditor(null)} disabled={loading || error}>
          <Plus size={18} /> Nueva transportadora
        </button>
      </header>
      {notice && <p role="status" className="rounded-xl bg-white p-4 text-sm">{notice}</p>}
      {loading ? <p role="status">Cargando transportadoras…</p> : error ?
        <p role="alert">No se pudo cargar el catálogo. <button className={secondary} onClick={() => refresh(n => n+1)}>Reintentar</button></p> :
        <section aria-label="Catálogo de transportadoras" className="divide-y divide-[#4a1d44]/10 rounded-3xl bg-white px-5 shadow-sm md:px-8">
          {list.rows.map(row => {
            const local = row.id === DOMICILIO_LOCAL_ID;
            const url = enlaceRastreo(row.url_rastreo);
            return <article key={row.id} className="flex flex-wrap items-center gap-4 py-5">
              <div className="rounded-2xl bg-[#fdf8f6] p-3">{local ? <LockKeyhole size={20}/> : <Truck size={20}/>}</div>
              <div className="min-w-0 flex-1 basis-48">
                <h2 className="break-words font-bold">{row.nombre}</h2>
                <p className="mt-1 break-all text-sm text-[#4a1d44]/75">{local ? 'Registro protegido' :
                  url ? new URL(url).hostname : row.url_rastreo ? 'Enlace inválido' : 'Sin enlace de rastreo'}</p>
              </div>
              <span className={'rounded-full px-3 py-1 text-xs font-semibold '+(row.activa ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-700')}>
                {row.activa ? 'Activa' : 'Inactiva'}
              </span>
              {!local && <div className="flex flex-wrap items-center gap-4">
                {url && <TestLink url={url} />}
                <button className={secondary} aria-label={'Editar '+row.nombre} onClick={() => setEditor(row)}>Editar</button>
              </div>}
            </article>;
          })}
        </section>}
      {!loading && !error && <AdminPaginationBar totalItems={list.total} page={page} totalPages={totalPages}
        onPageChange={setPage} entityPlural="transportadoras" />}
      {editor !== undefined && <Editor item={editor} close={() => setEditor(undefined)} saved={message => {
        setEditor(undefined); setNotice(message); refresh(n => n+1);
      }} />}
    </div>
  </main>;
}
