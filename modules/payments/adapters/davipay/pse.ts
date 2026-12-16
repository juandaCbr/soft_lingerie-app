// Fase 14.1. La política privada exige simulación explícita antes de usar callbacks locales.
import { assertSimulation } from './policy';
// Fase 6. Preparación PSE de prueba. El transporte se inyecta y permanece desconectado de la tienda.
import { isIP } from 'node:net';
import type { PaymentCreator } from '../../contracts/provider';
import { redirectAction } from '../../core/action';
import { cop } from '../../core/money';
import { pendingVerification, type PaymentOutcome } from '../../core/outcome';
import type { PseBank } from './banks';

type Payer = Readonly<{
  bank: string; docType: string; docNumber: string; name: string; lastName: string;
  email: string; cellPhone: string; ip: string;
}>;

type Options = {
  merchantId: string;
  urlResponse: string;
  urlConfirmation: string;
  bankOrigins: readonly string[];
  banks: () => Promise<readonly PseBank[]>;
  simulate: (path: '/payment/process/pse', payload: Payer & {
    invoice: string; value: string; urlResponse: string; urlConfirmation: string;
    methodConfirmation: 'POST'; testMode: true;
  }) => Promise<unknown>;
};

// Solo una respuesta pendiente coherente puede abrir el banco. Nunca aprobar desde la redirección.
function parseRedirect(raw: unknown, invoice: string, pesos: number, origins: readonly string[]): PaymentOutcome {
  if (!raw || typeof raw !== 'object' || !('success' in raw) || raw.success !== true ||
      !('data' in raw) || !raw.data || typeof raw.data !== 'object') return pendingVerification;
  const d = raw.data as Record<string, unknown>;
  if (d.factura !== invoice || d.moneda !== 'COP' || d.valor !== pesos ||
      d.estado !== 'Pendiente' || typeof d.urlbanco !== 'string') return pendingVerification;
  return { status: 'ACTION_REQUIRED', action: redirectAction(d.urlbanco, origins) };
}

export function pseTestCreator(options: Options): PaymentCreator<Payer> {
  return {
    // LEGACY-WOMPI | FASE 14 | INICIO · 14.1. Comprobar la política también al listar. Ver policy.test.ts.
    // async getPaymentMethods() { return ['PSE']; },
    // LEGACY-WOMPI | FASE 14 | FIN
    async getPaymentMethods() { assertSimulation(); return ['PSE']; },
    async createPayment(attempt, payer) {
      assertSimulation();
      const { provider, merchantId, environment, attemptReference } = attempt;
      if (process.env.NODE_ENV === 'production' || environment !== 'test' || provider !== 'davipay' ||
          !merchantId.trim() || merchantId !== options.merchantId || attempt.method !== 'PSE' ||
          !attemptReference.trim() || attempt.amount.currency !== 'COP') throw new Error('Intento PSE inválido.');
      const amount = cop(attempt.amount.pesos);
      const { bank, docType, docNumber, name, lastName, email, cellPhone, ip } = payer;
      if (!isIP(ip) || !/^3\d{9}$/.test(cellPhone) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
          email.length > 50 || !/^[A-Z]{1,4}$/.test(docType) || !/^[A-Za-z0-9]{1,20}$/.test(docNumber) ||
          [name,lastName].some(s => !s.trim() || s.length > 50)) throw new Error('Datos del pagador inválidos.');
      for (const url of [options.urlResponse, options.urlConfirmation]) {
        const dest = new URL(url);
        if (dest.protocol !== 'https:' || dest.username || dest.password) throw new Error('Destino PSE inválido.');
      }
      // Nequi es una entidad del catálogo. Revalidar la selección antes de crear el intento externo.
      if (!(await options.banks()).some(item => item.code === bank)) throw new Error('Banco PSE no disponible.');
      // El entorno puede cambiar mientras se resuelve el catálogo.
      assertSimulation();
      const base = { provider, merchantId, environment, attemptReference, amount };
      try {
        const raw = await options.simulate('/payment/process/pse', {
          bank, docType, docNumber, name, lastName, email, cellPhone, ip,
          invoice: attemptReference, value: String(amount.pesos), testMode: true,
          urlResponse: options.urlResponse, urlConfirmation: options.urlConfirmation, methodConfirmation: 'POST',
        });
        return { ...base, outcome: parseRedirect(raw, attemptReference, amount.pesos, options.bankOrigins) };
      } catch {
        // Una respuesta perdida o un destino dudoso exige consultar el intento, sin reenviarlo.
        return { ...base, outcome: pendingVerification };
      }
    },
  };
}
