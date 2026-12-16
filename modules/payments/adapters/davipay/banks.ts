// Fase 6. Catálogo PSE de Apify. Excluye la opción vacía y conserva el código del proveedor como texto.
export type PseBank = Readonly<{ code: string; name: string }>;

export async function listPseBanks(token: string, send: typeof fetch): Promise<PseBank[]> {
  const error = new Error('No se pudo validar la lista de bancos PSE.');
  if (!token.trim()) throw error;
  let body: unknown;
  try {
    const response = await send('https://apify.epayco.co/payment/pse/banks', {
      method: 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw error;
    body = await response.json();
  } catch { throw error; }
  if (!body || typeof body !== 'object' || !('success' in body) || body.success !== true ||
      !('data' in body) || !Array.isArray(body.data)) throw error;
  const banks = new Map<string, string>();
  for (const row of body.data) {
    const code = String(row?.bankCode);
    if (code === '0') continue;
    const name = typeof row?.bankName === 'string' ? row.bankName.trim() : '';
    if (!/^\d{1,12}$/.test(code) || !name || banks.has(code)) throw error;
    banks.set(code, name);
  }
  if (!banks.size) throw error;
  return Array.from(banks, ([code, name]) => ({ code, name })).sort((a,b) => a.name.localeCompare(b.name,'es-CO'));
}
