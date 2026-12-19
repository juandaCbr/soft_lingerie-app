// Fase 5. Validar límites del panel y SMTP privado en Node. No exponer credenciales al cliente.
import 'server-only';

export const mailbox = (value: string) =>
  /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(value);

type Environment = Record<string, string | undefined>;
function integer(env: Environment, key: string, fallback: number, min: number, max: number) {
  const value = Number(env[key] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) throw Error(key);
  return value;
}
export function mailLimits(env: Environment = process.env) {
  const limit = integer(env,'EMAIL_DAILY_LIMIT',80,1,80);
  return { limit, warning: integer(env,'EMAIL_WARNING_LIMIT',Math.min(60,limit),1,limit) };
}
export function mailConfig(env: Environment = process.env) {
  function flag(key: string, fallback: boolean) {
    const value = env[key] ?? String(fallback);
    if (value !== 'true' && value !== 'false') throw Error(key);
    return value === 'true';
  }
  if (!flag('EMAIL_ENABLED', false)) return null;
  function required(key: string) {
    const value = env[key];
    if (!value?.trim() || /[\r\n]/.test(value)) throw Error(key);
    return value;
  }
  const test = flag('EMAIL_TEST_MODE', true);
  const address = required('MAIL_FROM_ADDRESS');
  const username = required('MAIL_USERNAME');
  const target = test ? required('EMAIL_TEST_ADDRESS') : '';
  if (!mailbox(address) || username !== address || (test && !mailbox(target)) ||
      required('MAIL_HOST') !== 'smtp.hostinger.com' || required('MAIL_PORT') !== '465' ||
      required('MAIL_ENCRYPTION') !== 'ssl') throw Error('Configuración SMTP inválida');
  return {
    test, target, ...mailLimits(env),
    batch: integer(env,'EMAIL_BATCH_SIZE',5,1,5),
    interval: integer(env,'EMAIL_INTERVAL_SECONDS',60,60,86400),
    from: { address, name: required('MAIL_FROM_NAME') },
    smtp: { host: 'smtp.hostinger.com', port: 465, secure: true,
      auth: { user: username, pass: required('MAIL_PASSWORD') } },
  };
}
export type MailConfig = NonNullable<ReturnType<typeof mailConfig>>;
