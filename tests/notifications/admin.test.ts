// Fase 5. Probar filtros de escritura, alertas y prueba explícita con dobles locales. Sin red ni secretos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { settings } from '@/modules/notifications/admin';
import { mailAlerts } from '@/modules/notifications/alerts';
import { sample, testDelivery } from '@/modules/notifications/sample';
import { mailConfig } from '@/app/lib/mail-config';
import type { Send } from '@/modules/notifications/processor';

test('solo guarda los campos editables y rechaza cabeceras o límites inválidos', () => {
  const valid = { asunto:'Pedido', activo:true, max_intentos:5, prioridad:1 };
  assert.deepEqual(settings({ ...valid, id:3, nombre:'Otro' }),valid);
  for (const change of [{ asunto:'a\nb' },{ prioridad:0 },{ max_intentos:6 },{ max_intentos:1.1 }]) {
    assert.equal(settings({ ...valid,...change }),null);
  }
});

test('las alertas distinguen umbrales y no se repiten en cada ciclo', async () => {
  const messages: string[] = [];
  const notify = mailAlerts({ limit:80, warning:60 },async message => { messages.push(message); return true; });
  for (const used of [59,60,61,80,80]) await notify({ used, failures:0 });
  assert.equal(messages.length,2);
  assert.match(messages[1],/pausados/);
  await notify({ failures:2 });
  await notify({ failures:1 });
  assert.equal(messages.length,3);
});

test('la vista previa es ficticia y solo se envía al destino de prueba tras reservar', async () => {
  const config = mailConfig({ EMAIL_ENABLED:'true', EMAIL_TEST_ADDRESS:'test@example.invalid',
    MAIL_HOST:'smtp.hostinger.com', MAIL_PORT:'465', MAIL_ENCRYPTION:'ssl', MAIL_FROM_NAME:'Ejemplo',
    MAIL_FROM_ADDRESS:'shop@example.invalid', MAIL_USERNAME:'shop@example.invalid', MAIL_PASSWORD:'local' })!;
  const type = { plantilla:'compra_v1', asunto:'Pedido' };
  assert.match((await sample(type)).text,/DEMO-001/);
  let calls = 0;
  const send: Send = async (to,subject) => {
    calls++;
    assert.equal(to,config.target);
    assert.equal(subject,'[PRUEBA] Pedido');
    return { status:'ENVIADO',messageId:'local' };
  };
  for (const disabled of [null,{ ...config,test:false }]) {
    assert.equal(await testDelivery(disabled,type,async () => assert.fail(),send),'bloqueada');
  }
  assert.equal(await testDelivery(config,type,async () => false,send),'limite');
  assert.equal(calls,0);
  assert.equal(await testDelivery(config,type,async () => true,send),'ENVIADO');
  assert.equal(calls,1);
});
