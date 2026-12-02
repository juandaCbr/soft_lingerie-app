import { mkdir, readdir, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { uploadRootDir, productImageFolders } from './product-image-files';
import { imageSecurityLimits } from './product-image-limits';
export { imageSecurityLimits } from './product-image-limits';

export class ImageRequestError extends Error {
  constructor(public status: number, message: string, public retryAfter?: number) {
    super(message);
  }
}

type SecurityState = { activeUpload: boolean; rates: Map<string, { count: number; until: number }> };
const globalState = globalThis as typeof globalThis & { __softImageSecurity?: SecurityState };
const state = globalState.__softImageSecurity ??= { activeUpload: false, rates: new Map() };

/** Por usuario validado, compartido entre rutas del mismo proceso; no usar cabeceras IP falsificables.
 * Con varios workers, el proxy debe imponer también un límite común (ver ejemplo Nginx).
 */
export function limitImageRequests(userId: string, upload = false) {
  const now = Date.now();
  for (const [key, value] of state.rates) if (value.until <= now) state.rates.delete(key);
  const key = `${upload ? 'upload' : 'api'}:${userId}`;
  const limit = upload ? imageSecurityLimits().uploadsPerMinute : imageSecurityLimits().requestsPerMinute;
  const rate = state.rates.get(key);
  if (rate && rate.count >= limit) {
    throw new ImageRequestError(429, 'Demasiadas solicitudes de imágenes. Espera un momento.', Math.max(1, Math.ceil((rate.until - now) / 1000)));
  }
  // Acotar memoria incluso si muchos usuarios autenticados consultan estas APIs.
  if (!rate && state.rates.size >= 2000) throw new ImageRequestError(429, 'Servidor ocupado. Intenta más tarde.', 60);
  state.rates.set(key, rate ? { ...rate, count: rate.count + 1 } : { count: 1, until: now + 60_000 });
}

/** Una subida por proceso: se rechaza el exceso en lugar de acumular cuerpos/imágenes en memoria. */
export function acquireImageUpload() {
  if (state.activeUpload) throw new ImageRequestError(429, 'Hay otra subida en curso. Espera unos segundos.', 3);
  state.activeUpload = true;
  return () => { state.activeUpload = false; };
}

export async function limitedImageBody(request: Request, maxBytes: number): Promise<Buffer> {
  const length = request.headers.get('content-length');
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBytes)) {
    throw new ImageRequestError(413, 'La solicitud de imágenes supera el tamaño permitido.');
  }
  if (!request.body) throw new ImageRequestError(400, 'La solicitud no contiene datos.');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const read = async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return Buffer.concat(chunks, size);
        size += value.byteLength;
        if (size > maxBytes) throw new ImageRequestError(413, 'La solicitud de imágenes supera el tamaño permitido.');
        chunks.push(value);
      }
    };
    return await Promise.race([
      read(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ImageRequestError(408, 'La recepción de imágenes tardó demasiado. Intenta de nuevo.')), 30_000);
      }),
    ]);
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
}

export async function imageJsonBody(request: Request) {
  const buffer = await limitedImageBody(request, 128 * 1024);
  try {
    const body = JSON.parse(buffer.toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch {
    throw new ImageRequestError(400, 'El cuerpo de la solicitud debe ser un objeto JSON válido.');
  }
}

async function directoryBytes(dir: string): Promise<number> {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw error;
  }
  let total = 0;
  for (const entry of entries) {
    const file = path.join(/* turbopackIgnore: true */ dir, entry.name);
    // No seguir symlinks hacia otros volúmenes. Cuenta también archivos huérfanos en disco.
    if (entry.isDirectory()) total += await directoryBytes(file);
    else if (entry.isFile()) {
      try { total += (await stat(file)).size; }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
  }
  return total;
}

export async function imageStorageBudget(productId: string) {
  const root = uploadRootDir();
  await mkdir(root, { recursive: true });
  const limits = imageSecurityLimits();
  const total = await directoryBytes(path.join(/* turbopackIgnore: true */ root, 'productos'));
  let product = 0;
  for (const dir of await productImageFolders(productId)) product += await directoryBytes(dir);
  let remaining = Math.min(limits.storageBytes - total, limits.productBytes - product);
  return async (additionalBytes: number) => {
    if (additionalBytes > remaining) throw new ImageRequestError(507, 'Se alcanzó la cuota de imágenes del producto o del almacenamiento. Retira fotos que no uses.');
    const disk = await statfs(root);
    if (Number(disk.bavail) * Number(disk.bsize) - additionalBytes < limits.freeBytes) {
      throw new ImageRequestError(507, 'No hay espacio suficiente para guardar imágenes de forma segura.');
    }
    remaining -= additionalBytes;
  };
}

/** Los detalles técnicos quedan en los registros, no se revelan rutas físicas al cliente. */
export function imageErrorResponse(error: unknown) {
  if (error instanceof ImageRequestError) return NextResponse.json({ success: false, error: error.message }, {
    status: error.status,
    headers: error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : undefined,
  });
  return NextResponse.json({ success: false, error: 'No se pudo completar la operación de imágenes. Revisa los registros del servidor.' }, { status: 500 });
}
