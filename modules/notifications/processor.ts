// Fase 5. Procesar secuencialmente y devolver consumo para alertas. No repetir aceptaciones inciertas.
import { mailbox, type MailConfig } from '@/app/lib/mail-config';

export type Job = {
  id: number; bloqueo_id: string; destinatario: string; datos: Record<string, unknown>;
  plantilla: string; asunto: string;
};
export type Body = { html: string; text: string };
export type Render = (job: Job) => Promise<Body>;
export type Result = { status: 'ENVIADO'; messageId: string } |
  { status: 'TEMPORAL' | 'PERMANENTE' | 'INCIERTO' };
export type Send = (to: string, subject: string, body: Body) => Promise<Result>;
export interface Queue {
  usage(): Promise<number>;
  reserve(): Promise<Job | null>;
  finish(job: Job, result: Result): Promise<void>;
}

export async function processBatch(config: MailConfig, queue: Queue, render: Render, send: Send, signal?: AbortSignal) {
  if (config.test) return;
  // Un solo proceso PM2. Releer la ventana persistente al iniciar cada lote y tras reinicios.
  let used = await queue.usage();
  let failures = 0;
  for (let i = 0; i < config.batch && used < config.limit && !signal?.aborted; i++) {
    const job = await queue.reserve();
    if (!job) break;
    let result: Result = { status: 'PERMANENTE' };
    if (mailbox(job.destinatario)) {
      let body: Body;
      try {
        body = await render(job);
      } catch {
        await queue.finish(job, { status: 'TEMPORAL' });
        failures++;
        continue;
      }
      try {
        result = await send(job.destinatario, job.asunto, body);
      } catch {
        result = { status: 'INCIERTO' };
      }
    }
    // Si falla la escritura, detener el lote y dejar que venza la reserva.
    await queue.finish(job, result);
    if (result.status === 'ENVIADO') used++;
    else failures++;
    if (result.status === 'INCIERTO') break;
  }
  return { used, failures };
}
