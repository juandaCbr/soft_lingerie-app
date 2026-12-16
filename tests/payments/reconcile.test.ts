// Fase 14.1. Activar solo simulaciones locales en el proceso de pruebas, sin leer .env.
import { enableLocalSimulation } from './simulation-mode';
enableLocalSimulation();
// Fase 13. Integra tarjeta, 3DS y avisos concurrentes en PGlite sin datos de tarjeta ni SDK.
import { cardTestCreator } from '../../modules/payments/adapters/davipay/card';
/**
 * Fase 10. Pruebas con node:test, lector simulado y RPC reales en PGlite temporal.
 * Solo datos sintéticos. No usar las llaves del comercio ni conectarse a Supabase.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { confirmationTestVerifier } from '../../modules/payments/adapters/davipay/confirmation';
import { testReconciler, type PaymentHistory } from '../../modules/payments/server/reconcile';
import type { PaymentObservation } from '../../modules/payments/core/attempt';
import { cop } from '../../modules/payments/core/money';

const { PGlite } = createRequire(join(process.cwd(), 'package.json'))(
  join(tmpdir(), 'soft-lingerie-sql-tests/node_modules/@electric-sql/pglite'));
const db = new PGlite();
const account = { provider: 'davipay', environment: 'test', merchantId: '123' } as const;
const verifier = confirmationTestVerifier('123', 'prueba');
const headers = new Headers({ 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' });
const signature = createHash('sha256').update('123^prueba^99^TX^7500.00^COP').digest('hex');
function form(change = {}, extra = '') {
  const fields = new URLSearchParams({ x_cust_id_cliente: '123', x_ref_payco: '99', x_transaction_id: 'TX',
    x_amount: '7500.00', x_currency_code: 'COP', x_signature: signature, x_id_invoice: 'a',
    x_response: 'Aprobada', ...change });
  return new TextEncoder().encode(fields.toString() + extra);
}

before(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create table ventas_realizadas(id serial primary key, monto_total numeric, estado_pago text,
      stock_descontado boolean default false);
    grant select,update on ventas_realizadas to service_role;`);
  await db.exec(readFileSync('scripts/sql/2026-12-15-historial-pagos.sql', 'utf8'));
});
after(() => db.close());
beforeEach(async () => {
  await db.exec(`reset role; truncate eventos_pago,transacciones_pago,ventas_realizadas;
    insert into ventas_realizadas(referencia_pedido,monto_total,estado_pago)
      values ('uno',7500,'PENDIENTE'),('dos',7500,'PENDIENTE');
    set role service_role;
    select iniciar_intento_pago('uno','a','davipay','123','test','CARD',7500);
    select iniciar_intento_pago('dos','b','davipay','123','test','CARD',7500);`);
});

async function row(reference = 'a') {
  return (await db.query('select * from transacciones_pago where referencia_intento=$1', [reference])).rows[0];
}
const history: PaymentHistory = {
  async read(reference) {
    const t = await row(reference);
    return t ? { provider: t.proveedor, environment: t.ambiente, merchantId: t.comercio,
      orderReference: t.referencia_pedido, method: t.metodo, attemptReference: t.referencia_intento,
      amount: cop(Number(t.monto_cop)), status: t.estado, version: t.version, transactionId: t.id_externo ?? undefined } : null;
  },
  async register(event) {
    try {
      await db.query('select registrar_evento_pago($1,$2,$3,$4,$5,$6)', [event.p_intento, event.p_version,
        event.p_estado, event.p_externo, event.p_motivo, event.p_revision]);
      return 'RECORDED';
    } catch (error) {
      if (error instanceof Error && error.message === 'Versión desactualizada') return 'STALE';
      throw error;
    }
  },
};
const approved: PaymentObservation = { ...account, attemptReference: 'a', transactionId: '99',
  amount: cop(7500), outcome: { status: 'APPROVED' } };
function fixture(store = history) {
  const reads: (string | undefined)[] = [];
  let response: PaymentObservation | null = approved;
  const service = testReconciler({ account, async getPaymentStatus(key) {
    reads.push(key.transactionId);
    if (!response) throw new Error('respuesta perdida');
    return response;
  } }, store);
  return { ...service, reads, respond(value: PaymentObservation | null) { response = value; },
    notify: (body = form()) => service.confirm(verifier, body, headers) };
}

test('rechaza alteraciones, ambigüedad y formatos no admitidos antes de consultar', async () => {
  const f = fixture();
  for (const body of [form({ x_ref_payco: '98' }), form({ x_amount: '7500' }), form({ x_currency_code: 'USD' }),
    form({ x_transaction_id: 'otra' }), form({ x_cust_id_cliente: '124' }), form({ x_signature: 'f'.repeat(64) }),
    form({}, '&x%5Famount=7500.00'), form({}, '&bad=%'), new Uint8Array(32769), new Uint8Array([255])]) {
    assert.equal(await f.notify(body), 'INVALID');
  }
  assert.equal(await f.confirm(verifier, form(), new Headers()), 'INVALID');
  assert.deepEqual(f.reads, []);
});

test('solo la consulta determina el estado aunque el aviso anuncie éxito', async () => {
  const f = fixture();
  f.respond({ ...approved, outcome: { status: 'DECLINED' } });
  assert.equal(await f.notify(), 'RECORDED');
  assert.deepEqual(f.reads, ['99']);
  assert.equal((await row()).estado, 'DECLINED');
});

test('la factura sin firma y las discrepancias de identidad no contaminan otro intento', async () => {
  const f = fixture();
  assert.equal(await f.notify(form({ x_id_invoice: 'b' })), 'INVALID');
  for (const patch of [{ transactionId: '98' }, { merchantId: 'otro' }, { environment: 'live' }] as const) {
    f.respond({ ...approved, ...patch });
    assert.equal(await f.notify(), 'INVALID');
  }
  assert.equal((await row('b')).version, 1);
  assert.equal((await row()).version, 1);
});

test('duplicados y pendientes tardíos conservan la aprobación sin tocar venta ni stock', async () => {
  const f = fixture();
  assert.equal(await f.notify(), 'RECORDED');
  assert.equal(await f.notify(), 'IGNORED');
  f.respond({ ...approved, outcome: { status: 'PENDING', reason: 'PROCESSING' } });
  assert.equal(await f.notify(), 'IGNORED');
  assert.equal((await row()).version, 2);
  assert.equal((await row()).estado, 'APPROVED');
  const sale = await db.query("select estado_pago,stock_descontado from ventas_realizadas where referencia_pedido='uno'");
  assert.deepEqual(sale.rows, [{ estado_pago: 'PENDIENTE', stock_descontado: false }]);
});

test('recupera sin navegador tras perder la consulta y luego usa la referencia externa', async () => {
  const f = fixture();
  f.respond(null);
  assert.equal(await f.recover('a'), 'RETRY');
  assert.equal((await row()).version, 1);
  f.respond({ ...approved, outcome: { status: 'PENDING', reason: 'PROCESSING' } });
  assert.equal(await f.recover('a'), 'RECORDED');
  f.respond(approved);
  assert.equal(await f.recover('a'), 'RECORDED');
  assert.deepEqual(f.reads, [undefined, undefined, '99']);
  assert.equal((await row()).estado, 'APPROVED');
});

test('sin identificador externo se mantiene pendiente de verificación', async () => {
  const f = fixture();
  f.respond({ ...approved, transactionId: undefined });
  assert.equal(await f.recover('a'), 'RECORDED');
  assert.equal((await row()).motivo_pendiente, 'VERIFICATION_REQUIRED');
});

test('un importe distinto exige revisión una sola vez', async () => {
  const f = fixture();
  f.respond({ ...approved, amount: cop(7501) });
  await f.notify();
  await f.notify();
  const t = await row();
  assert.equal(t.estado, 'CREATED');
  assert.equal(t.en_revision, true);
  assert.equal(t.version, 2);
});

test('una versión obsoleta obliga a consultar otra vez antes de escribir', async () => {
  const f = fixture({ ...history, async register(event) {
    if (event.p_version === 1) {
      await history.register({ ...event, p_estado: 'PENDING', p_motivo: 'PROCESSING' });
      f.respond({ ...approved, outcome: { status: 'DECLINED' } });
    }
    return history.register(event);
  } });
  assert.equal(await f.notify(), 'RECORDED');
  assert.equal((await row()).estado, 'DECLINED');
  assert.deepEqual(f.reads, ['99', '99']);
});

test('limita los reintentos ante contención persistente', async () => {
  const f = fixture({ ...history, async register() { return 'STALE'; } });
  assert.equal(await f.notify(), 'RETRY');
  assert.equal(f.reads.length, 3);
});

test('recupera una escritura confirmada cuya respuesta se perdió', async () => {
  const f = fixture({ ...history, async register(event) {
    await history.register(event);
    throw new Error('sin respuesta');
  } });
  assert.equal(await f.notify(), 'RETRY');
  assert.equal(await f.recover('a'), 'IGNORED');
  assert.equal((await row()).version, 2);
});

test('3DS y cierre del navegador: aviso y recuperación concurrentes dejan una sola aprobación', async () => {
  const initial = await history.read('a');
  assert.ok(initial);
  const card = cardTestCreator({
    merchantId: account.merchantId,
    async process({ invoice, value, currency, testMode }) {
      return { success: true, data: { transaction: { data: { invoice, value, currency, testMode,
        ref_payco: '99', franquicia: 'VISA', '3DS': 'sim_sesion', cc_network_response: 'sim_red' } } } };
    },
    async validate3ds() { throw new Error('Navegador cerrado'); },
  });
  const created = await card.createPayment(initial, { token: card.tokenize('success') });
  assert.equal(created.outcome.status, 'ACTION_REQUIRED');
  assert.equal(created.outcome.action.type, 'AUTHENTICATE');
  const event = { p_intento: 'a', p_version: initial.version, p_estado: created.outcome.status,
    p_externo: created.transactionId ?? null, p_motivo: null, p_revision: null };
  await history.register(event);
  const pending = await card.authenticate(created.outcome.action.challengeId);
  card.dispose();
  assert.equal(pending.outcome.status, 'PENDING');
  await history.register({ ...event, p_version: 2, p_estado: 'PENDING', p_motivo: pending.outcome.reason });
  const f = fixture();
  assert.equal(await f.notify(form({ x_amount: '8500.00' })), 'INVALID');
  assert.equal((await row()).estado, 'PENDING');
  assert.deepEqual((await Promise.all([f.notify(), f.recover('a')])).sort(), ['IGNORED', 'RECORDED']);
  const events = await db.query(`select estado_observado from eventos_pago
    where intento_id = (select id from transacciones_pago where referencia_intento='a') order by version`);
  assert.deepEqual(events.rows.map((e: { estado_observado: string }) => e.estado_observado),
    ['CREATED', 'ACTION_REQUIRED', 'PENDING', 'APPROVED']);
  assert.equal((await db.query("select estado_pago from ventas_realizadas where referencia_pedido='uno'")).rows[0].estado_pago, 'PENDIENTE');
});
