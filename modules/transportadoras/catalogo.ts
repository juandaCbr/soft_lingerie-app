// Fase 7.3. Contrato compartido entre panel y API. Validar antes de persistir o abrir enlaces externos.
export const DOMICILIO_LOCAL_ID = 0;

export type Transportadora = {
  id: number;
  nombre: string;
  url_rastreo: string | null;
  activa: boolean;
  actualizado_en: string;
};

// Solo navegación manual a un dominio HTTPS, sin credenciales, puertos ni consultas desde el servidor.
export function enlaceRastreo(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!/^https:\/\/[^/?#]/i.test(raw) || raw.length > 2048 || /[\s\\]/.test(raw) ||
      /[\p{Cc}\p{Cf}]/u.test(raw) || raw.split(/[/?#]/)[2]?.includes('@')) return null;
  try {
    const url = new URL(raw);
    const labels = url.hostname.split('.');
    if (url.username || url.password || url.port || url.hostname.length > 253 ||
        labels.length < 2 || !/^[a-z]{2,}$/.test(labels[labels.length-1]) ||
        labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
        url.href.length > 2048) return null;
    return url.href;
  } catch { return null; }
}

export function nombreComercial(value: unknown): string | null {
  if (typeof value !== 'string' || /[\p{Cc}\p{Cf}]/u.test(value)) return null;
  const nombre = value.normalize('NFC').trim().replace(/\s+/g,' ');
  if (!nombre || nombre.length > 100 || /^(domicilio local|otro|envia)$/i.test(nombre)) return null;
  return nombre;
}
