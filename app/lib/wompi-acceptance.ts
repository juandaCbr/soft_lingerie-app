export type WompiContract = { acceptance_token: string; permalink: string };
export type WompiContracts = { terms: WompiContract; personalData: WompiContract };
export type WompiAcceptedContracts = { acceptance_token: string; accept_personal_auth: string };

/** Entregar al cliente únicamente los contratos públicos, nunca datos del comercio. */
export async function getWompiContracts(): Promise<WompiContracts> {
  const base = process.env.NEXT_PUBLIC_WOMPI_API_URL;
  const publicKey = process.env.NEXT_PUBLIC_WOMPI_PUBLIC_KEY;
  if (!base || !publicKey) throw new Error('Configuración Wompi incompleta');
  const response = await fetch(`${base}/merchants/info`, {
    headers: { 'x-merchant-public-key': publicKey },
    cache: 'no-store', signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error('No se pudieron consultar los contratos de Wompi');
  const { data } = await response.json();
  const terms = data?.presigned_acceptance;
  const personalData = data?.presigned_personal_data_auth;
  for (const contract of [terms, personalData]) {
    if (typeof contract?.acceptance_token !== 'string' || !contract.acceptance_token ||
        typeof contract?.permalink !== 'string' || new URL(contract.permalink).protocol !== 'https:') {
      throw new Error('Wompi no entregó ambos contratos válidos');
    }
  }
  return {
    terms: { acceptance_token: terms.acceptance_token, permalink: terms.permalink },
    personalData: { acceptance_token: personalData.acceptance_token, permalink: personalData.permalink },
  };
}
