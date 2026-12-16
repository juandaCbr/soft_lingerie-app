/**
 * Fase 10. Verifica formularios de confirmación simulados con crypto de Node.
 * Usa la firma de Smart Checkout como referencia. No habilitar en Apify sin validar el contrato.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import type { WebhookVerifier } from '../../contracts/provider';

export function confirmationTestVerifier(merchantId: string, signingKey: string): WebhookVerifier {
  if (!/^\d{1,20}$/.test(merchantId) || !signingKey.trim() || signingKey.includes('^')) {
    throw new Error('Configuración de firma inválida.');
  }
  return {
    async verifyWebhook(body, headers) {
      if (process.env.NODE_ENV === 'production' || body.byteLength > 32768 ||
          headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
        return null;
      }
      let raw: string;
      try {
        raw = new TextDecoder('utf-8', { fatal: true }).decode(body);
      } catch {
        return null;
      }
      if (/%(?![a-f\d]{2})/i.test(raw)) return null;
      const form = new URLSearchParams(raw);
      const fields = new Set<string>();
      for (const [key] of form) {
        if (fields.has(key)) return null;
        fields.add(key);
      }
      const ref = form.get('x_ref_payco') ?? '';
      const id = form.get('x_transaction_id') ?? '';
      const amount = form.get('x_amount') ?? '';
      const invoice = form.get('x_id_invoice') ?? '';
      const signature = form.get('x_signature') ?? '';
      if (form.get('x_cust_id_cliente') !== merchantId || form.get('x_currency_code') !== 'COP' ||
          !/^[\w-]{1,128}$/.test(ref) || !/^[\w-]{1,128}$/.test(id) ||
          !/^[\w.-]{1,128}$/.test(invoice) || !/^[1-9]\d{0,15}(?:\.00?)?$/.test(amount) ||
          !Number.isSafeInteger(Number(amount)) || !/^[a-f\d]{64}$/i.test(signature)) return null;

      // Mantener los decimales originales. La factura y el estado NO están cubiertos por la firma.
      const expected = createHash('sha256').update([merchantId, signingKey, ref, id, amount, 'COP'].join('^')).digest();
      if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return null;
      return { provider: 'davipay', merchantId, environment: 'test', transactionId: ref, attemptReference: invoice };
    },
  };
}
