import { readdir } from 'node:fs/promises';
import path from 'node:path';

/** Única raíz física: relativa al proceso en local, absoluta en el volumen persistente del VPS. */
export function uploadRootDir(): string {
  const root = process.env.UPLOAD_DIR?.trim() || 'uploads';
  if (/^[a-z]+:\/\//i.test(root)) throw new Error('UPLOAD_DIR debe ser una ruta de disco, no una URL HTTP');
  return path.resolve(/* turbopackIgnore: true */ root);
}

export function productImageId(value: unknown): string {
  const id = String(value ?? '').trim();
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
    throw new Error('producto_id debe ser un entero positivo');
  }
  return id;
}

export function productImagesDir(id: string): string {
  return path.join(/* turbopackIgnore: true */ uploadRootDir(), 'productos', productImageId(id));
}

/** También incluye carpetas antiguas slug-ID, aunque el nombre del producto haya cambiado. */
export async function productImageFolders(id: string): Promise<string[]> {
  const pid = productImageId(id);
  const root = path.join(/* turbopackIgnore: true */ uploadRootDir(), 'productos');
  try {
    const entries = await readdir(root, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && (entry.name === pid || entry.name.endsWith(`-${pid}`)))
      .map((entry) => path.join(/* turbopackIgnore: true */ root, entry.name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

/** Convierte solo URLs públicas de este producto, nunca URLs remotas ni rutas arbitrarias. */
export function productImageFile(src: string, id: string): string {
  const match = /^\/uploads\/productos\/([^/]+)\/([^/]+\.webp)$/.exec(src);
  if (!match || /[\\%?#]/.test(src)) throw new Error('Referencia de imagen local inválida');
  const pid = productImageId(id);
  const [, folder, file] = match;
  if (folder !== pid && !folder.endsWith(`-${pid}`)) throw new Error('La imagen pertenece a otro producto');
  if (folder === '.' || folder === '..') throw new Error('Carpeta de imagen inválida');
  return path.join(/* turbopackIgnore: true */ uploadRootDir(), 'productos', folder, file);
}
