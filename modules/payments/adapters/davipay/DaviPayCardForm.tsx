/**
 * Fase 14.2. Formulario aislado para tokenizar con ePayco.js y su envoltorio jQuery.
 * Depende de React y del SDK inyectado. Sin carga externa, llaves del servidor ni cobros.
 * No montar en el checkout. En esta fase solo se prueba con datos y SDK ficticios.
 */
'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';

type Props<T> = {
  sdk: {
    setPublicKey(key: string): void;
    token: { create(form: T, done: (error: unknown, token?: unknown) => void): void };
  };
  wrapForm(form: HTMLFormElement): T;
  publicKey: string;
  onToken(token: string): void;
};

const fields = [
  ['name', 'Nombre del titular', 'text', 100, undefined],
  ['email', 'Correo electrónico', 'email', 254, undefined],
  ['number', 'Número de tarjeta', 'text', 19, '[0-9]{12,19}'],
  ['exp_month', 'Mes (MM)', 'text', 2, '0[1-9]|1[0-2]'],
  ['exp_year', 'Año (AAAA)', 'text', 4, '[0-9]{4}'],
  ['cvc', 'Código de seguridad', 'password', 4, '[0-9]{3,4}'],
] as const;

export function DaviPayCardForm<T>({ sdk, wrapForm, publicKey, onToken }: Props<T>) {
  const active = useRef<AbortController | null>(null);
  const [state, setState] = useState<'ready' | 'busy' | 'failed' | 'done'>('ready');
  useEffect(() => () => active.current?.abort(), []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (active.current || state === 'done' || !form.reportValidity()) return;

    const attempt = new AbortController();
    active.current = attempt;
    setState('busy');
    const timer = window.setTimeout(() => finish(true), 30000);
    attempt.signal.addEventListener('abort', () => {
      window.clearTimeout(timer);
      form.reset();
    }, { once: true });

    function finish(error: unknown, token?: unknown) {
      // Ignorar respuestas tardías y duplicadas. Nunca mostrar errores crudos del proveedor.
      if (attempt.signal.aborted) return;
      attempt.abort();
      if (error || typeof token !== 'string' || !/^\S{1,512}$/.test(token) || /^[0-9]{12,19}$/.test(token)) {
        active.current = null;
        setState('failed');
        return;
      }
      setState('done');
      onToken(token);
    }

    try {
      if (!publicKey.trim()) return finish(true);
      sdk.setPublicKey(publicKey);
      sdk.token.create(wrapForm(form), finish);
    } catch {
      finish(true);
    }
  }

  if (process.env.NODE_ENV === 'production') return null;
  if (state === 'done') return <p role="status">Tarjeta tokenizada. No se ha realizado ningún cobro.</p>;
  return (
    <form onSubmit={submit} autoComplete="off" className="grid gap-4">
      {/* Sin atributo name para excluir los datos de FormData y del envío HTML. */}
      {fields.map(([key, label, type, maxLength, pattern]) => (
        <label key={key}>{label}
          <input required type={type} data-epayco={`card[${key}]`} maxLength={maxLength}
            pattern={pattern} inputMode={pattern ? 'numeric' : undefined} readOnly={state === 'busy'}
            className="mt-1 block w-full rounded-xl border p-3" />
        </label>
      ))}
      {state === 'failed' && <p role="alert">No pudimos tokenizar la tarjeta. Vuelve a ingresar los datos.</p>}
      <button type="submit" disabled={state === 'busy'} className="rounded-xl bg-ink p-3 text-white">
        {state === 'busy' ? 'Validando…' : 'Validar tarjeta'}
      </button>
    </form>
  );
}
