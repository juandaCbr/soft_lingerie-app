// Fase 7.3. Catálogo privado en Supabase. Validar sesión y perfil antes del cliente privilegiado.
// Nunca eliminar empresas ni actualizar ventas. El disparador protege también el domicilio local.
import { assertAdminSession, getServiceClient } from '@/app/lib/admin-auth';
import { ADMIN_LIST_PAGE_SIZE } from '@/app/lib/admin-pagination';
import { DOMICILIO_LOCAL_ID, enlaceRastreo, nombreComercial } from '@/modules/transportadoras/catalogo';

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const fail = (error: string, status = 400) => reply({ error }, status);
const fields = 'id,nombre,url_rastreo,activa,actualizado_en';

async function handle(request: Request) {
  try {
    const auth = await assertAdminSession();
    if (!auth.ok) return fail('Acceso denegado.', auth.status);
    const db = getServiceClient();
    if (!db) return fail('Servicio no disponible.', 503);
    const catalogo = db.from('transportadoras');
    if (request.method === 'GET') {
      const page = Number(new URL(request.url).searchParams.get('page') ?? 1);
      if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) return fail('Página inválida.');
      const start = (page-1)*ADMIN_LIST_PAGE_SIZE;
      const { data, count, error } = await catalogo.select(fields, { count: 'exact' })
        .order('id').range(start, start+ADMIN_LIST_PAGE_SIZE-1);
      if (error) return fail('No se pudo consultar el catálogo.', 503);
      return reply({ rows: data, total: count });
    }

    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return fail('Se requiere JSON.',415);
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('Datos inválidos.');
    const input = body as Record<string,unknown>;
    const edit = request.method === 'PATCH';
    const { id, actualizado_en: version } = input;
    if (id === DOMICILIO_LOCAL_ID) return fail('Domicilio Local está protegido.',403);
    if (edit && (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || id > 2147483647 ||
        typeof version !== 'string' || !Number.isFinite(Date.parse(version)))) return fail('Identificador o versión inválidos.');
    const allowed = edit ? ['id','actualizado_en','activa','nombre','url_rastreo'] : ['nombre','url_rastreo','activa'];
    if (Object.keys(input).some(key => !allowed.includes(key)) || typeof input.activa !== 'boolean')
      return fail('Datos inválidos.');

    const nombre = nombreComercial(input.nombre);
    if (!nombre) return fail('Escribe un nombre comercial válido. Domicilio Local, Otro y Envia están reservados.');
    const url_rastreo = enlaceRastreo(input.url_rastreo);
    if (input.url_rastreo !== null && !url_rastreo) return fail('Revisa el enlace HTTPS de rastreo.');
    const values = { nombre, url_rastreo, activa: input.activa };
    // Evitar que dos administradores sobrescriban silenciosamente sus cambios.
    const write = edit ? catalogo.update(values).eq('id',id).eq('actualizado_en',version) : catalogo.insert(values);
    const { data, error } = await write.select(fields).maybeSingle();
    if (error?.code === '23505') return fail('Ya existe una transportadora con ese nombre.',409);
    if (error?.code === '23514') return fail('Revisa el nombre y el enlace de rastreo.');
    if (error) return fail('No se pudo guardar la transportadora.',503);
    if (!data) return fail('El registro cambió. Actualiza el listado antes de editar.',409);
    return reply(data, edit ? 200 : 201);
  } catch { return fail('No se pudo completar la operación.',500); }
}

export { handle as GET, handle as POST, handle as PATCH };
