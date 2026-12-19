// Fase 5. Panel privado de correo con API y paginación administrativa. Nunca aceptar destinatarios en el navegador.
'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AdminPaginationBar } from '@/components/admin/AdminPaginationBar';
import { useAdminListPagination } from '@/app/hooks/useAdminListPagination';
import { states, type Dashboard, type Kind } from '@/modules/notifications/admin';

const endpoint = '/api/admin/notificaciones';
const field = 'rounded-xl border border-[#4a1d44]/20 bg-white p-2 text-sm';
const button = 'rounded-xl bg-[#4a1d44] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40';
const panel = 'rounded-3xl bg-white p-5 shadow-sm md:p-7';
const date = (value: string) => new Date(value).toLocaleString('es-CO', { timeZone: 'America/Bogota' });
type Preview = { html: string; text: string; type: Kind };

export default function NotificationsPage() {
  const [data,setData] = useState<Dashboard>();
  const [state,setState] = useState('');
  const [type,setType] = useState('');
  const [revision,refresh] = useState(0);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const [preview,setPreview] = useState<Preview>();
  const [view,setView] = useState('Móvil');
  const { page,setPage,totalPages } = useAdminListPagination(data?.total ?? 0,state,type);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      try {
        const params = new URLSearchParams({ state, type, page: String(page) });
        const res = await fetch(endpoint + '?' + params, { signal: controller.signal, cache: 'no-store' });
        const value = await res.json();
        if (!res.ok) throw Error(value.error);
        setData(value);
      } catch (error) {
        if (!controller.signal.aborted) {
          setData(undefined);
          setNotice(error instanceof Error ? error.message : 'No se pudo cargar el panel.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  },[page,state,type,revision]);

  async function act(action: string, id: number, values: object = {}) {
    if (busy) return;
    if (action === 'retry' && !confirm('¿Programar el único reintento manual de este correo fallido?')) return;
    if (action === 'test' && !confirm('¿Enviar este ejemplo al buzón de prueba autorizado? Consume una reserva de la cuota.')) return;
    setBusy(true);
    setNotice('');
    try {
      const res = await fetch(endpoint,{ method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action,id,...values,confirm: action === 'test' }) });
      const result = await res.json();
      if (!res.ok) { setNotice(result.error); return; }
      if (action === 'preview') {
        const selected = data?.types.find(item => item.id === id);
        if (selected) setPreview({ ...result, type: selected });
      } else {
        setNotice(result.message);
        refresh(n => n+1);
      }
    } catch { setNotice('Sin confirmación del servidor. Actualiza antes de repetir.'); }
    finally { setBusy(false); }
  }

  return <main className="min-h-screen bg-[#fdf8f6] pt-16 md:pt-20 text-[#4a1d44]">
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-10">
      <Link href="/admin" className="text-sm underline">Volver al panel</Link>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-4xl font-bold">Correos de pedidos</h1>
        <button className={button} disabled={busy || loading} onClick={() => { setNotice(''); refresh(n => n+1); }}>Actualizar</button>
      </header>
      <p role="status" className="empty:hidden">{loading ? 'Consultando…' : notice}</p>
      {data && <>
        <section className={panel}>
          <div className="flex flex-wrap justify-between gap-2 font-semibold">
            <h2>Consumo en las últimas 24 horas</h2><span>{data.mode}</span>
          </div>
          <p className="mt-3 text-2xl font-bold">{data.used} / {data.limit}</p>
          <progress className="w-full accent-[#4a1d44]" value={data.used} max={data.limit} />
          <p className="text-sm">{data.used >= data.limit ? 'Cuota agotada. Envíos en pausa.' :
            data.used >= data.warning ? 'Consumo alto.' : 'Aviso a partir de ' + data.warning + '.'} Incluye reservas de prueba. Excluye el uso manual del buzón.</p>
        </section>
        <section className={panel}>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="mr-auto font-display text-2xl font-bold">Historial · {data.total}</h2>
            <select className={field} aria-label="Estado" value={state} onChange={e => setState(e.target.value)}>
              <option value="">Todos los estados</option>{states.map(s => <option key={s}>{s}</option>)}
            </select>
            <select className={field} aria-label="Tipo" value={type} onChange={e => setType(e.target.value)}>
              <option value="">Todos los tipos</option>{data.types.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </div>
          {!data.rows.length && <p className="mt-5">No hay correos con estos filtros.</p>}
          {data.rows.map(row => <article key={row.id} className="mt-4 grid gap-2 border-t border-black/10 pt-4 text-sm md:grid-cols-3">
            <div className="break-all"><strong>{data.types.find(t => t.id === row.tipo_id)?.nombre}</strong><br />{row.referencia ?? '#' + row.id}</div>
            <div><strong>{row.estado}</strong> · {row.intentos} intentos<br />{row.ultimo_error}
              {row.estado === 'REVISION' && <p>Verifica la aceptación en el proveedor antes de intervenir.</p>}</div>
            <div>Creado {date(row.creado_en)}
              {row.enviado_en && <p>Aceptado {date(row.enviado_en)}</p>}
              {row.estado === 'FALLIDO' && !row.reactivado_en && <div><button className={button} disabled={busy}
                onClick={() => act('retry',row.id)}>Reintentar</button></div>}
            </div>
          </article>)}
          <AdminPaginationBar totalItems={data.total} page={page} totalPages={totalPages} onPageChange={setPage} entityPlural="correos" />
        </section>
        <section className={panel}>
          <h2 className="font-display text-2xl font-bold">Configuración y plantillas</h2>
          <p className="my-3 text-sm">La prioridad 1 se procesa primero. Desactivar un tipo pausa sus pendientes y omite eventos nuevos. La vista previa usa el asunto guardado.</p>
          {data.types.map(t => <form key={JSON.stringify(t)} className="grid gap-3 border-t border-black/10 py-5 md:grid-cols-2"
            onSubmit={e => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              void act('save',t.id,{ activo: form.has('activo'), asunto: form.get('asunto'),
                prioridad: Number(form.get('prioridad')), max_intentos: Number(form.get('max_intentos')) });
            }}>
            <div><h3 className="font-bold">{t.nombre}</h3>
              <label className="block text-sm">Asunto<input required maxLength={120} name="asunto" defaultValue={t.asunto} className={field+' block w-full'} /></label>
            </div>
            <div className="flex flex-wrap items-end gap-3 text-sm">
              <label><input type="checkbox" name="activo" defaultChecked={t.activo} /> Activo</label>
              <label>Prioridad<input className={field+' block w-20'} type="number" min="1" max="99" name="prioridad" defaultValue={t.prioridad} required /></label>
              <label>Intentos<input className={field+' block w-20'} type="number" min="1" max="5" name="max_intentos" defaultValue={t.max_intentos} required /></label>
              <button disabled={busy} className={button}>Guardar</button>
              <button type="button" className="underline" disabled={busy} onClick={() => act('preview',t.id)}>Vista previa</button>
            </div>
          </form>)}
        </section>
        {preview && <dialog ref={element => { if (element && !element.open) element.showModal(); }}
          onClose={() => setPreview(undefined)} className="m-auto w-[900px] max-w-[96vw] rounded-2xl p-4 text-[#4a1d44] backdrop:bg-black/50">
          <div className="flex justify-between gap-2"><strong>{preview.type.nombre} · Ejemplo</strong>
            <button onClick={() => setPreview(undefined)}>Cerrar</button></div>
          <p className="break-words">{preview.type.asunto}</p>
          <div className="my-3 flex flex-wrap gap-3">{['Móvil','Escritorio','Texto'].map(v =>
            <button key={v} aria-pressed={view===v} className={view===v ? 'font-bold underline' : ''} onClick={() => setView(v)}>{v}</button>)}</div>
          {view === 'Texto' ? <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words">{preview.text}</pre> :
            <iframe title="Correo de ejemplo" sandbox="" referrerPolicy="no-referrer" srcDoc={preview.html}
              className="mx-auto h-[55vh] max-w-full" style={{ width: view === 'Móvil' ? 375 : '100%' }} />}
          <p role="status" className="my-2">{notice}</p>
          <button disabled={busy || !data.canTest || data.used >= data.limit} className={button}
            onClick={() => act('test',preview.type.id)}>Enviar prueba al buzón autorizado</button>
          {!data.canTest && <p className="text-sm">Requiere SMTP habilitado en modo de prueba con buzón autorizado.</p>}
        </dialog>}
      </>}
    </div>
  </main>;
}
