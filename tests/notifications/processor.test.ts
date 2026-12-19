// Fase 2. Prueba el procesador de Node y el adaptador Nodemailer con dobles locales. Sin red ni datos reales.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mailConfig } from '@/app/lib/mail-config';
import { processBatch, type Queue, type Result } from '@/modules/notifications/processor';
import { smtpSender } from '@/modules/notifications/smtp';

const env = {
  EMAIL_ENABLED: 'true', EMAIL_TEST_MODE: 'false', MAIL_HOST: 'smtp.hostinger.com',
  MAIL_PORT: '465', MAIL_ENCRYPTION: 'ssl', MAIL_USERNAME: 'shop@example.invalid',
  MAIL_FROM_ADDRESS: 'shop@example.invalid', MAIL_FROM_NAME: 'Tienda', MAIL_PASSWORD: 'ficticia',
};
const config = mailConfig(env)!;
const body = { text: 'Prueba', html: '<p>Prueba</p>' };
const render = async () => body;
const to = 'cliente@example.invalid';
const success = { status: 'ENVIADO', messageId: 'simulado' } as const;

function fixture(initial = 0) {
  const results: Result[] = [];
  let reservations = 0;
  const queue: Queue = {
    async usage() { return initial + results.filter(r => r.status === 'ENVIADO').length; },
    async reserve() {
      return { id: ++reservations, bloqueo_id: 'local', datos: {}, destinatario: to,
        asunto: 'Prueba', plantilla: 'prueba' };
    },
    async finish(_, result) { results.push(result); },
  };
  return { queue, results, count: () => reservations };
}

test('desactivado por defecto, TLS obligatorio y límites acotados', () => {
  assert.equal(mailConfig({}), null);
  for (const change of [{ EMAIL_DAILY_LIMIT: '81' }, { EMAIL_BATCH_SIZE: '6' },
    { EMAIL_TEST_MODE: 'true' }, { MAIL_PORT: '587' }, { EMAIL_ENABLED: '1' }]) {
    assert.throws(() => mailConfig({ ...env, ...change }));
  }
});

test('modo de prueba aislado y destinatario explícito', async () => {
  const cfg = mailConfig({ ...env, EMAIL_TEST_MODE: 'true', EMAIL_TEST_ADDRESS: to })!;
  const { queue, count } = fixture();
  queue.usage = async () => assert.fail('Acceso a la cola real');
  let calls = 0;
  const send = smtpSender(cfg, { async sendMail(message) {
    calls++;
    assert.deepEqual(message.to, { address: to, name: '' });
    return { accepted: [to], messageId: 'simulado' };
  } });
  await processBatch(cfg, queue, render, send);
  assert.equal(count(), 0);
  assert.equal((await send('otro@example.invalid','Prueba',body)).status,'PERMANENTE');
  assert.deepEqual(await send(to,'Prueba',body),success);
  assert.equal(calls,1);
});

test('cuota persistente tras reinicio y máximo de cinco reservas', async () => {
  for (const [initial, expected] of [[0,10],[79,1],[80,0]]) {
    const { queue, count } = fixture(initial);
    await processBatch(config, queue, render, async () => success);
    assert.ok(count() <= 5);
    await processBatch(config, queue, render, async () => success);
    assert.equal(count(),expected);
  }
});

test('rechazos y pérdida de conexión sin registrar detalles del proveedor', async () => {
  for (const [error,status] of [[{ responseCode: 451 },'TEMPORAL'],[{ responseCode: 550 },'PERMANENTE'],
    [{ command: 'DATA', code: 'ETIMEDOUT' },'INCIERTO']] as const) {
    const { queue, results } = fixture();
    const send = smtpSender(config, { async sendMail() { throw error; } });
    await processBatch(config,queue,render,send);
    assert.deepEqual(results[0],{ status });
    if (status === 'INCIERTO') assert.equal(results.length,1);
  }
});

test('sin cuota verificable o sin confirmación de escritura se detiene el lote', async () => {
  const { queue, count } = fixture();
  queue.finish = async () => { throw Error('Sin confirmación'); };
  await assert.rejects(processBatch(config,queue,render,async () => success));
  queue.usage = async () => { throw Error('Sin cuota'); };
  await assert.rejects(processBatch(config,queue,render,async () => success));
  assert.equal(count(),1);
});
