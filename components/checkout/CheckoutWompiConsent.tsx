"use client";

import { useEffect, useState } from 'react';
import type { WompiAcceptedContracts, WompiContracts } from '@/app/lib/wompi-acceptance';

export function CheckoutWompiConsent({ onChange }: {
  onChange: (acceptance: WompiAcceptedContracts | undefined) => void;
}) {
  const [contracts, setContracts] = useState<WompiContracts | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [dataAccepted, setDataAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    void fetch('/api/wompi/acceptance', { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'No se pudieron cargar los documentos.');
        if (!cancelled) setContracts(result);
      })
      .catch(error => {
        if (!cancelled) setError(error instanceof Error ? error.message : 'No se pudieron cargar los documentos.');
      });
    return () => { cancelled = true; controller.abort(); };
  }, [attempt]);

  const updateConsent = (terms: boolean, personalData: boolean) => {
    setTermsAccepted(terms);
    setDataAccepted(personalData);
    onChange(terms && personalData && contracts ? {
      acceptance_token: contracts.terms.acceptance_token,
      accept_personal_auth: contracts.personalData.acceptance_token,
    } : undefined);
  };

  if (error) return (
    <div role="alert" className="space-y-2 text-sm text-rose-700">
      <p>{error}</p>
      <button type="button" className="underline" onClick={() => {
        setError(null); setContracts(null); updateConsent(false, false); setAttempt(value => value + 1);
      }}>Volver a cargar documentos</button>
    </div>
  );
  if (!contracts) return <p role="status" className="text-sm text-ink/65">Cargando documentos de Wompi…</p>;

  return (
    <fieldset className="space-y-3 rounded-2xl bg-cream p-4 text-sm leading-relaxed text-ink">
      <legend className="px-1 font-semibold">Autorizaciones de Wompi</legend>
      <div className="flex items-start gap-3">
        <input id="wompi-terms" type="checkbox" checked={termsAccepted}
          onChange={event => updateConsent(event.target.checked, dataAccepted)} className="mt-1 h-4 w-4 shrink-0 accent-[#4a1d44]" />
        <div>
          <label htmlFor="wompi-terms">He leído y acepto los </label>
          <a href={contracts.terms.permalink} target="_blank" rel="noopener noreferrer" className="underline">términos y condiciones de Wompi</a>.
        </div>
      </div>
      <div className="flex items-start gap-3">
        <input id="wompi-personal-data" type="checkbox" checked={dataAccepted}
          onChange={event => updateConsent(termsAccepted, event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[#4a1d44]" />
        <div>
          <label htmlFor="wompi-personal-data">He leído y acepto la </label>
          <a href={contracts.personalData.permalink} target="_blank" rel="noopener noreferrer" className="underline">autorización para el tratamiento de datos personales de Wompi</a>.
        </div>
      </div>
    </fieldset>
  );
}
