// Fase 5. Cola y consumo móvil con pruebas incluidas vía RPC de Supabase. Fallar cerrado.
import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { Job, Queue } from './processor';

type Reservation = Omit<Job, 'plantilla' | 'asunto'> & {
  notificacion_tipos: Pick<Job, 'plantilla' | 'asunto'>;
};

export function mailQueue(): Queue {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  return {
    async usage() {
      const { data, error } = await db.rpc('consumo_correo');
      if (error || !Number.isSafeInteger(data) || data < 0) throw Error('Cuota desconocida');
      return data;
    },
    async reserve() {
      const { data, error } = await db.rpc('reservar_notificacion')
        .select('id,bloqueo_id,destinatario,datos,notificacion_tipos(plantilla,asunto)')
        .maybeSingle<Reservation>();
      if (error) throw Error('Reserva fallida');
      if (!data) return null;
      const type = data.notificacion_tipos;
      if (!type?.plantilla || !type.asunto || !Number.isSafeInteger(data.id)) throw Error('Reserva inválida');
      return { id: data.id, bloqueo_id: data.bloqueo_id, destinatario: data.destinatario,
        datos: data.datos, plantilla: type.plantilla, asunto: type.asunto };
    },
    async finish(job, result) {
      const { data, error } = await db.rpc('finalizar_notificacion', {
        p_id: job.id, p_bloqueo: job.bloqueo_id, p_resultado: result.status,
        p_mensaje: result.status === 'ENVIADO' ? result.messageId : null,
      });
      if (error || data !== true) throw Error('Finalización no confirmada');
    },
  };
}
