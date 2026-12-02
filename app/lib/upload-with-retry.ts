import { supabase } from './supabase';
import type { ImagenLocal } from './image-helper';

/** El backend valida el token contra Auth y el perfil admin; no basta con estar en /admin. */
export async function fetchImagenesAdmin(url: string, init: RequestInit) {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session) throw new Error('Tu sesión venció. Inicia sesión de nuevo.');
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${session.access_token}`);
  return fetch(url, { ...init, headers });
}

export async function limpiarImagenesProducto(productoId: string | number, anteriores: ImagenLocal[]) {
  if (anteriores.length === 0) return;
  const res = await fetchImagenesAdmin('/api/upload-cleanup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ producto_id: productoId, imagenes_anteriores: anteriores }),
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'No se pudieron limpiar las imágenes retiradas');
}

type UploadResult = {
  success?: boolean;
  error?: string;
  detail?: string;
  imagenes_locales?: ImagenLocal[];
  errors?: { index: number; message: string }[];
};

/**
 * Llama a /api/upload con un reintento automático cuando el primer intento falla.
 *
 * En modo desarrollo con Turbopack, el primer request a una API route que aún se está compilando
 * puede fallar con "Failed to parse body as FormData" (el body stream llega antes de que el
 * handler esté listo). El segundo intento siempre funciona porque la ruta ya está compilada.
 * En producción esto nunca ocurre (rutas pre-compiladas).
 */
export async function uploadConReintento(
  fd: FormData,
  intentos = 2,
): Promise<{ ok: boolean; json: UploadResult }> {
  let ultimoError = 'Error al conectar con el servidor de imágenes';

  for (let i = 0; i < intentos; i++) {
    try {
      // FormData puede reutilizarse en varios fetch porque es un contenedor en memoria,
      // no un stream que se consume al leer.
      const res = await fetchImagenesAdmin('/api/upload', { method: 'POST', body: fd });
      const json: UploadResult = await res.json().catch(() => ({
        error: res.status === 413 ? 'Las imágenes superan el tamaño permitido por el servidor' : `El servidor de imágenes respondió HTTP ${res.status}`,
      }));

      if (res.ok && json.success) {
        return { ok: true, json };
      }

      // Fallo no-500 (validación, mime type, etc.): no vale la pena reintentar.
      if (res.status !== 500) {
        return { ok: false, json: { ...json, error: json.errors?.map((item) => `Imagen ${item.index}: ${item.message}`).join('; ') || json.error } };
      }

      // 500 (posible race de compilación): esperar antes del siguiente intento.
      ultimoError = [json.error ?? 'Error 500 del servidor', json.detail].filter(Boolean).join(': ');
    } catch (err) {
      ultimoError = err instanceof Error ? err.message : String(err);
    }

    if (i < intentos - 1) {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  return {
    ok: false,
    json: { success: false, error: ultimoError ?? 'Error al conectar con el servidor de imágenes' },
  };
}
