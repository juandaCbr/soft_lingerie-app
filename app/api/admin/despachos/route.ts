// Fase 7.4. Despachos privados mediante Supabase y el disparador asignar_transportadora de 7.2.
// Validar sesión antes del cliente privilegiado. No registrar guías ni actualizar pagos o inventario.
import { randomUUID } from 'node:crypto';
import { assertAdminSession, getServiceClient } from '@/app/lib/admin-auth';
import { normalizarVentaId } from '@/app/lib/venta-id';
import { DOMICILIO_LOCAL_ID } from '@/modules/transportadoras/catalogo';
import { guiaNacional, type Comercial } from '@/modules/transportadoras/despacho';

const reply = (body: unknown, status = 200) =>
  Response.json(body,{ status, headers:{ 'Cache-Control':'private, no-store' } });
const fail = (error: string, status = 400) => reply({ error },status);

async function handle(request: Request) {
  try {
    const auth = await assertAdminSession();
    if (!auth.ok) return fail('Acceso denegado.',auth.status);
    const db = getServiceClient();
    if (!db) return fail('Servicio no disponible.',503);

    if (request.method === 'GET') {
      const rows: Comercial[] = [];
      let last = DOMICILIO_LOCAL_ID;
      // Paginar por ID para no depender del límite de filas de PostgREST.
      for (;;) {
        const { data,error } = await db.from('transportadoras').select('id,nombre')
          .eq('activa',true).gt('id',last).order('id').limit(200);
        if (error) return fail('No se pudo cargar el catálogo.',503);
        if (!data.length) break;
        rows.push(...data);
        last = data[data.length-1].id;
        if (data.length < 200) break;
      }
      return reply(rows.sort((a,b) => a.nombre.localeCompare(b.nombre,'es-CO')));
    }

    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return fail('Se requiere JSON.',415);
    const raw: unknown = await request.json().catch(() => null);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('Solicitud inválida.');
    const body = raw as Record<string,unknown>;
    const ventaId = normalizarVentaId(body.ventaId);
    const id = body.transportadoraId;
    const local = id === DOMICILIO_LOCAL_ID;
    if (!/^(?:[1-9]\d{0,18}|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i.test(ventaId) ||
        typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > 2147483647 ||
        body.modalidad !== (local ? 'local' : 'nacional') || (local && 'guia' in body))
      return fail('Revisa el pedido y la modalidad de despacho.');
    const guia = local ? 'DOMICILIO-'+randomUUID() : guiaNacional(body.guia);
    if (!guia) return fail('Revisa el número de guía.');

    const { data: empresa,error: consulta } = await db.from('transportadoras')
      .select('nombre').eq('id',id).eq('activa',true).maybeSingle();
    if (consulta) return fail('No se pudo validar la transportadora.',503);
    if (!empresa) return fail('La transportadora ya no está disponible. Actualiza el listado.',409);

    // El disparador bloquea y revalida la empresa y la ciudad, y deriva el nombre definitivo.
    // Solo la primera transición puede encolar el despacho, incluso ante dos confirmaciones simultáneas.
    const { data,error } = await db.from('ventas_realizadas').update({
      transportadora_id:id, empresa_envio:empresa.nombre, numero_guia:guia, estado_logistico:'ENVIADO',
    }).eq('id',ventaId).eq('estado_pago','APROBADO').is('transportadora_id',null)
      .is('numero_guia',null).or('estado_logistico.eq.PREPARANDO,estado_logistico.is.null')
      .select('id').maybeSingle();
    if (error?.code === 'P0001') return fail('No se pudo despachar. Revisa la ciudad y la transportadora.',409);
    if (error) return fail('No se pudo confirmar el despacho. Comprueba el pedido antes de repetir.',503);
    if (!data) return fail('El pedido cambió o ya fue despachado. Actualiza el listado.',409);
    return reply({ ok:true });
  } catch { return fail('No se pudo confirmar la operación. Actualiza el listado.',500); }
}

export { handle as GET, handle as POST };
