/**
 * Sube fotos de producto a /api/upload.
 *
 * - UNA FOTO POR PETICIÓN: aunque el formulario traiga varias, se envían de a una. Así cada petición
 *   pesa poco (≈ 200-400 KB tras la compresión del navegador) y no choca con el límite de tamaño del
 *   proxy del VPS (nginx `client_max_body_size`, 1 MB por defecto) ni con su tiempo máximo de espera.
 *   La API no cambia: cada foto va con su `indice_inicio` y las respuestas se juntan en una sola.
 * - Reintento: en desarrollo con Turbopack, el primer request a una API route que aún se está
 *   compilando puede fallar ("Failed to parse body as FormData"); el segundo intento funciona.
 * - Errores legibles: si el proxy responde con HTML (413, 502, 504…) se traduce a un mensaje claro
 *   en vez de un error genérico, para que en el admin se sepa qué pasó.
 */

type RespuestaUpload = { ok: boolean; json: any };

/** Mensaje claro cuando la respuesta no trae JSON de la API (la cortó el proxy u otro intermediario). */
function mensajeHttp(status: number): string {
  if (status === 413) {
    return 'La foto pesa más de lo que permite el servidor (límite de subida del proxy, nginx client_max_body_size).';
  }
  if (status === 502 || status === 503) return 'El servidor de la tienda no respondió (502/503). Intenta de nuevo en un momento.';
  if (status === 504) return 'El servidor tardó demasiado procesando la foto (504). Intenta de nuevo.';
  if (status === 401 || status === 403) return 'Sin permiso para subir fotos. Vuelve a iniciar sesión.';
  return `Error ${status} al subir la foto.`;
}

async function enviarConReintento(fd: FormData, intentos: number): Promise<RespuestaUpload> {
  let ultimoError: unknown = null;

  for (let i = 0; i < intentos; i++) {
    try {
      // FormData puede reutilizarse en varios fetch porque es un contenedor en memoria,
      // no un stream que se consume al leer.
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const json = await res.json().catch(() => null);

      if (res.ok && json?.success) {
        return { ok: true, json };
      }

      const error = json?.error ? String(json.error) : mensajeHttp(res.status);
      // Validación (tipo, tamaño, archivo dañado): la API manda el motivo de cada foto en `errors`
      const motivo = json?.detail ?? json?.errors?.[0]?.message;
      const conDetalle = motivo ? `${error} (${motivo})` : error;

      // Fallo no-500 (validación, tamaño, permisos…): no vale la pena reintentar.
      if (res.status !== 500) {
        return { ok: false, json: { ...(json ?? {}), success: false, error: conDetalle } };
      }

      // 500 (posible race de compilación en desarrollo): esperar antes del siguiente intento.
      ultimoError = conDetalle;
    } catch (err) {
      ultimoError = err instanceof Error ? err.message : err;
    }

    if (i < intentos - 1) {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  return {
    ok: false,
    json: { success: false, error: ultimoError ? String(ultimoError) : 'Error al conectar con el servidor de imágenes' },
  };
}

/**
 * Misma firma que antes: recibe el FormData del formulario (nombre_producto, producto_id,
 * indice_inicio opcional y una o varias `files`) y devuelve `{ ok, json }` con
 * `json.imagenes_locales` de TODAS las fotos, en orden.
 */
export async function uploadConReintento(fd: FormData, intentos = 2): Promise<RespuestaUpload> {
  const archivos = fd.getAll('files');
  if (archivos.length <= 1) return enviarConReintento(fd, intentos);

  const inicioRaw = parseInt(String(fd.get('indice_inicio') ?? '1'), 10);
  const inicio = Number.isNaN(inicioRaw) || inicioRaw < 1 ? 1 : inicioRaw;
  const imagenesLocales: { thumb: string; detail: string }[] = [];
  let folder: string | undefined;

  for (let i = 0; i < archivos.length; i++) {
    const una = new FormData();
    fd.forEach((valor, clave) => {
      if (clave !== 'files' && clave !== 'indice_inicio') una.append(clave, valor);
    });
    una.append('indice_inicio', String(inicio + i));
    una.append('files', archivos[i]!);

    const { ok, json } = await enviarConReintento(una, intentos);
    if (!ok) {
      const error = archivos.length > 1 ? `Foto ${i + 1} de ${archivos.length}: ${json.error}` : json.error;
      return { ok: false, json: { ...json, error, imagenes_locales: imagenesLocales } };
    }
    imagenesLocales.push(...(json.imagenes_locales ?? []));
    folder = json.folder ?? folder;
  }

  return { ok: true, json: { success: true, imagenes_locales: imagenesLocales, folder } };
}
