/**
 * Fase 14.6. Historial local de tarjeta. Requiere PostgreSQL temporal, RPC de fases 2 y 13
 * y consultas parametrizadas con sesión service_role. Sin conexiones propias ni datos de tarjeta.
 */
import 'server-only';
import { sessionFields } from '../../checkout/server/session';
import { assertSimulation } from '../adapters/davipay/policy';
import { cop } from '../core/money';
import type { LocalCardHistory } from './local-card';
import type { PaymentHistory } from './reconcile';

// Cada operación se confirma por separado. No mantener transacciones durante el envío simulado.
type Query = <T>(sql: string, params: readonly (string | number | null)[]) => Promise<T[]>;
type History = LocalCardHistory & PaymentHistory & { pending(): Promise<string[]> };

export function postgresCardHistory(merchantId: string, execute: Query): History {
  assertSimulation();
  const scope = "proveedor='davipay' and ambiente='test' and metodo='CARD' and comercio=$1";
  const active = "estado in ('CREATED','PENDING','ACTION_REQUIRED') and not en_revision";
  async function query<T>(sql: string, ...params: Parameters<Query>[1]) {
    assertSimulation();
    return execute<T>(sql, params);
  }
  const history: History = {
    async order(reference) {
      type Order = Awaited<ReturnType<LocalCardHistory['order']>>;
      const [row] = await query<Order>(`select referencia_pedido,${sessionFields}
        from ventas_realizadas where referencia_pedido=$1`, reference);
      return row ?? null;
    },
    async reserve(attempt, version) {
      if (attempt.merchantId !== merchantId || attempt.environment !== 'test' ||
          attempt.provider !== 'davipay' || attempt.method !== 'CARD') throw Error('Cuenta incompatible.');
      try {
        const [row] = await query<{ id: string }>(
          "select iniciar_intento_pago_verificado($1,$2,'davipay',$3,'test','CARD',$4,$5::jsonb)::text as id",
          attempt.orderReference, attempt.attemptReference, merchantId, attempt.amount.pesos, JSON.stringify(version));
        if (row && /^[1-9]\d*$/.test(row.id)) return attempt.attemptReference;
      } catch {
        // Una desconexión puede ocultar un COMMIT. La lectura posterior nunca autoriza enviar.
      }
      const [prior] = await query<{ref: string}>(`select referencia_intento as ref from transacciones_pago
        where ${scope} and referencia_pedido=$2 and ${active}`, merchantId, attempt.orderReference);
      if (prior && prior.ref !== attempt.attemptReference) return prior.ref;
      throw Error('Reserva sin confirmar. Verifica el historial antes de continuar.');
    },
    async pending() {
      const rows = await query<{ref: string}>(`select referencia_intento as ref from transacciones_pago
        where ${scope} and ${active} order by id`, merchantId);
      return rows.map(row => row.ref);
    },
    async read(reference) {
      type Row = { pedido: string; monto: number; externo: string | null; version: number;
        estado: 'CREATED' | 'PENDING' | 'ACTION_REQUIRED' };
      const [row] = await query<Row>(`select referencia_pedido as pedido, monto_cop as monto,
        id_externo as externo, version, estado from transacciones_pago
        where ${scope} and referencia_intento=$2 and ${active}`, merchantId, reference);
      if (!row) return null;
      return { provider: 'davipay', merchantId, environment: 'test', method: 'CARD',
        orderReference: row.pedido, attemptReference: reference, amount: cop(Number(row.monto)),
        transactionId: row.externo ?? undefined, version: row.version, status: row.estado };
    },
    async register(event) {
      const { p_intento, p_version, p_estado, p_externo, p_motivo, p_revision } = event;
      const rows = await query(`select registrar_evento_pago(referencia_intento,$3,$4,$5,$6,$7)
        from transacciones_pago where ${scope} and referencia_intento=$2 and ${active} and version=$3`,
        merchantId, p_intento, p_version, p_estado, p_externo, p_motivo, p_revision);
      return rows.length === 1 ? 'RECORDED' : 'STALE';
    },
    async record(reference, outcome, external) {
      const status = outcome.status;
      if (await history.register({ p_intento: reference, p_version: 1, p_estado: status,
        p_externo: external, p_revision: null,
        p_motivo: outcome.status === 'PENDING' ? outcome.reason : null }) !== 'RECORDED') return false;
      // La RPC puede registrar un conflicto sin aplicar el estado solicitado.
      const rows = await query(`select id from transacciones_pago where ${scope} and referencia_intento=$2
        and estado=$3 and not en_revision and id_externo is not distinct from $4`,
        merchantId, reference, status, external);
      return rows.length === 1;
    },
  };
  return history;
}
