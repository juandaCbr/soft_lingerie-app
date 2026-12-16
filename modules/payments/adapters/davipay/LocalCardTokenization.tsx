/**
 * Fase 14.3. Conecta el formulario con ePayco.js y jQuery en una página local aislada.
 * El entorno de pruebas sirve copias verificadas y simula la red. No montar en la tienda.
 * El SDK guarda la llave pública y un identificador de sesión en el navegador.
 */
'use client';

import { useEffect, useState, type ComponentProps } from 'react';
import { DaviPayCardForm } from './DaviPayCardForm';

type Browser = Window & {
  ePayco?: ComponentProps<typeof DaviPayCardForm<HTMLFormElement>>['sdk'];
  $?: { ajax?: unknown };
};

export function LocalCardTokenization({ onToken }: { onToken(token: string): void }) {
  const [stage, setStage] = useState<'jquery' | 'sdk' | 'ready' | 'failed'>('jquery');
  const key = process.env.NEXT_PUBLIC_DAVIPAY_TOKENIZATION_KEY?.trim();
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' || !key ||
        !['localhost', '127.0.0.1'].includes(window.location.hostname) ||
        (stage !== 'jquery' && stage !== 'sdk')) return;

    // El SDK analiza el DOM nativo pero usa $.ajax para ambas solicitudes.
    const jquery = stage === 'jquery';
    const script = document.createElement('script');
    script.integrity = jquery ? 'sha256-/JqT3SQfawRcv/BIHPThkBvs0OEvtFFmqPF/lYI/Cxo='
      : 'sha384-TKNUM9+fr3+81Y06tm9Y/4LWaUOPOurtvy/YMFPivfpxsId/kzEIXM5io/Uvw2Fe';
    script.src = jquery ? '/preview/jquery-3.7.1.min.js' : '/preview/epayco.min.js';
    script.onload = () => setStage(typeof (window as Browser).$?.ajax !== 'function'
      ? 'failed' : jquery ? 'sdk' : 'ready');
    script.onerror = () => setStage('failed');
    document.head.append(script);
    return () => {
      script.onload = script.onerror = null;
      script.remove();
    };
  }, [key, stage]);

  if (!key || stage === 'jquery' || stage === 'sdk') return null;
  const sdk = (window as Browser).ePayco;
  if (stage === 'failed' || typeof sdk?.setPublicKey !== 'function' || typeof sdk.token?.create !== 'function') {
    return <p role="alert">El SDK de tarjeta no está disponible.</p>;
  }
  return <DaviPayCardForm publicKey={key} sdk={sdk} wrapForm={form => form} onToken={onToken} />;
}
