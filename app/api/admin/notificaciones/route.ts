// Fase 5. Historial y acciones privadas con Supabase y SMTP. Validar sesión y perfil antes de cada operación.
import { assertAdminSession, getServiceClient } from '@/app/lib/admin-auth';
import { ADMIN_LIST_PAGE_SIZE } from '@/app/lib/admin-pagination';
import { mailConfig, mailLimits } from '@/app/lib/mail-config';
import { settings, states } from '@/modules/notifications/admin';
import { sample, testDelivery } from '@/modules/notifications/sample';
import { smtpSender } from '@/modules/notifications/smtp';

export const runtime = 'nodejs';
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const fail = (error: string, status = 400) => reply({ error }, status);

async function handle(request: Request) {
  try {
    const auth = await assertAdminSession();
    if (!auth.ok) return fail('Acceso denegado.',auth.status);
    const db = getServiceClient();
    if (!db) return fail('Servicio no disponible.',503);
    if (request.method === 'GET') {
      const params = new URL(request.url).searchParams;
      const page = Number(params.get('page') ?? 1);
      const type = Number(params.get('type') ?? 0);
      const state = params.get('state');
      if (!Number.isSafeInteger(page) || page < 1 || page > 1000000 ||
          !Number.isSafeInteger(type) || type < 0 || (state && !states.includes(state))) return fail('Filtros inválidos.');
      const start = (page-1)*ADMIN_LIST_PAGE_SIZE;
      let query = db.from('notificaciones_cola')
        .select('id,tipo_id,referencia:datos->>referencia,estado,intentos,creado_en,enviado_en,ultimo_error,reactivado_en',
          { count: 'exact' }).order('id',{ ascending: false }).range(start,start+ADMIN_LIST_PAGE_SIZE-1);
      if (type) query = query.eq('tipo_id',type);
      if (state) query = query.eq('estado',state);
      const [history, types, usage] = await Promise.all([query,
        db.from('notificacion_tipos').select('id,nombre,activo,asunto,prioridad,max_intentos').order('id'),
        db.rpc('consumo_correo')]);
      if (history.error || types.error || usage.error || !Number.isSafeInteger(usage.data)) {
        return fail('No se pudo consultar la cola. Verifica la instalación SQL.',503);
      }
      let mode = 'Desactivado';
      let canTest = false;
      try {
        const config = mailConfig();
        if (config) mode = config.test ? 'Solo pruebas' : 'Envío habilitado';
        canTest = !!config?.test;
      } catch { mode = 'Configuración incompleta'; }
      return reply({ rows: history.data, total: history.count, types: types.data, used: usage.data,
        ...mailLimits(), mode, canTest });
    }
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
        request.headers.get('sec-fetch-site') === 'cross-site') return fail('Solicitud inválida.');
    const body = await request.json().catch(() => null);
    if (!Number.isSafeInteger(body?.id) || body.id < 1) return fail('Identificador inválido.');
    const { id, action } = body;
    if (action === 'retry') {
      const result = await db.rpc('reintentar_correo',{ p_id: id });
      if (result.error || result.data !== true) return fail('Este correo ya no admite reintento.',409);
      return reply({ message: 'Reintento programado.' });
    }
    if (action === 'save') {
      const values = settings(body);
      if (!values) return fail('Revisa el asunto, la prioridad y los intentos.');
      const result = await db.from('notificacion_tipos').update(values).eq('id',id).select('id').single();
      return result.error ? fail('No se guardaron los cambios.',409) : reply({ message: 'Configuración guardada.' });
    }
    if (action !== 'preview' && action !== 'test') return fail('Acción inválida.');
    const { data, error } = await db.from('notificacion_tipos').select('plantilla,asunto').eq('id',id).single();
    if (error || !data) return fail('Plantilla no disponible.',404);
    if (action === 'preview') return reply(await sample(data));
    const config = mailConfig();
    if (!config?.test || body.confirm !== true) return fail('Prueba no autorizada.',403);
    const result = await testDelivery(config,data,async () => {
      const slot = await db.rpc('reservar_prueba_correo',{ p_limite: config.limit });
      return !slot.error && slot.data === true;
    },smtpSender(config));
    if (result === 'limite') return fail('Sin reserva disponible. Revisa la cuota y espera al menos un minuto.',429);
    return result === 'ENVIADO' ? reply({ message: 'SMTP aceptó la prueba.' }) :
      fail('No se confirmó el envío. Verifica el buzón antes de repetir.',502);
  } catch {
    return fail('No se completó la operación. Revisa la configuración.',503);
  }
}

export { handle as GET, handle as POST };
