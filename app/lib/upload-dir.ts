import path from 'path';

/**
 * Carpeta de las fotos subidas desde el admin (UPLOAD_DIR del .env). Un solo lugar para todas las
 * rutas que la usan: subir, servir (/uploads/...), renombrar, limpiar, borrar producto y el PDF.
 *
 * - En el VPS es una ruta absoluta fuera del proyecto (UPLOAD_DIR=/home/…/uploads); en local, relativa
 *   (./uploads). `path.resolve` respeta las absolutas (path.join las volvería relativas al proyecto).
 * - `turbopackIgnore`: que el build no intente incluir ese árbol de fotos dentro del artefacto.
 * - Se lee en cada llamada (no al importar), así sirve el valor del .env con el que arrancó el servidor.
 */
export function carpetaUploads(): string {
  const raw = process.env.UPLOAD_DIR?.trim() || 'uploads';
  return path.resolve(/* turbopackIgnore: true */ raw.replace(/^\.\//, ''));
}

/**
 * Ruta absoluta de `partes` dentro de la carpeta de fotos, o null si intenta salir de ella (../).
 * Ej.: rutaEnUploads('productos', 'conjunto-venus-163', 'foto.webp').
 */
export function rutaEnUploads(...partes: string[]): string | null {
  const raiz = carpetaUploads();
  const ruta = path.resolve(/* turbopackIgnore: true */ raiz, ...partes);
  const raizConSep = raiz.endsWith(path.sep) ? raiz : `${raiz}${path.sep}`;
  return ruta === raiz || ruta.startsWith(raizConSep) ? ruta : null;
}

/**
 * Traduce un error del disco (crear carpeta, escribir, renombrar) a un mensaje que diga qué revisar
 * en el servidor. null si no es un error de disco conocido.
 */
export function mensajeErrorDisco(err: unknown): string | null {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  const carpeta = carpetaUploads();
  switch (code) {
    case 'EACCES':
    case 'EPERM':
      return `El servidor no tiene permiso para escribir en la carpeta de fotos (${carpeta}). Revisa el dueño y los permisos de UPLOAD_DIR.`;
    case 'EROFS':
      return `La carpeta de fotos (${carpeta}) está en un disco de solo lectura.`;
    case 'ENOSPC':
    case 'EDQUOT':
      return `El disco del servidor está lleno: no hay espacio para guardar fotos en ${carpeta}.`;
    case 'ENOENT':
    case 'ENOTDIR':
      return `No existe la carpeta de fotos (${carpeta}). Revisa UPLOAD_DIR en el .env del servidor.`;
    default:
      return null;
  }
}
