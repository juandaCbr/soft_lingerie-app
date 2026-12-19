// Fase 2. Entrega por Nodemailer con TLS inmediato. Nunca propagar respuestas SMTP ni adjuntar archivos.
import 'server-only';
import { createTransport } from 'nodemailer';
import { mailbox, type MailConfig } from '@/app/lib/mail-config';
import type { Result, Send } from './processor';

function failure(error: unknown): Result {
  const { responseCode, code, command } = (error ?? {}) as {
    responseCode?: number; code?: string; command?: string;
  };
  if (responseCode && responseCode >= 400 && responseCode < 500) return { status: 'TEMPORAL' };
  if (responseCode && responseCode >= 500 && responseCode < 600) return { status: 'PERMANENTE' };
  if (command === 'CONN' || code === 'EDNS') return { status: 'TEMPORAL' };
  return { status: 'INCIERTO' };
}

interface Transport {
  sendMail(options: import('nodemailer').SendMailOptions): Promise<{ accepted: unknown[]; messageId: string }>;
}

export function smtpSender(config: MailConfig, transport: Transport = createTransport({
  ...config.smtp, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000,
  disableFileAccess: true, disableUrlAccess: true,
})): Send {
  return async (to, subject, body) => {
    if (!mailbox(to) || (config.test && to !== config.target)) return { status: 'PERMANENTE' };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('Tiempo agotado')), 75000);
      });
      const info = await Promise.race([transport.sendMail({
        from: config.from, to: { name: '', address: to }, subject, html: body.html, text: body.text,
      }), timeout]);
      if (info.accepted.length !== 1) return { status: 'INCIERTO' };
      return { status: 'ENVIADO', messageId: info.messageId };
    } catch (error) {
      return failure(error);
    } finally {
      clearTimeout(timer);
    }
  };
}
