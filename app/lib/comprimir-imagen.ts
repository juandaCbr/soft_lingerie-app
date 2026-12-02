/**
 * Prepara en el NAVEGADOR las fotos de producto antes de subirlas (admin: nuevo y editar).
 *
 * Una foto de cámara o exportada puede pesar 20-70 MB. Aquí se reduce a 1200 px de lado mayor y
 * JPEG 0.8 (≈ 200-400 KB), así la subida es rápida y cabe en los límites del servidor
 * (MAX_FILE_BYTES de /api/upload y client_max_body_size de nginx). El servidor después genera
 * thumb y detail en WebP.
 *
 * - Se decodifica con createImageBitmap (o un <img> con URL de objeto) en vez de leer el archivo
 *   como data URL: una foto de 70 MB como data URL ocupa ~93 MB más de texto en memoria y en
 *   celulares puede fallar.
 * - Si el navegador NO puede abrir el formato (RAW/DNG, TIFF, HEIC en algunos equipos), antes se
 *   enviaba la foto original sin avisar y el servidor la rechazaba por tamaño. Ahora: si es liviana
 *   y de un tipo que el servidor acepta, se envía tal cual; si no, se descarta con un mensaje que
 *   dice qué hacer (exportarla como JPG).
 */

const LADO_MAXIMO = 1200;
const CALIDAD_JPEG = 0.8;
/** Debe coincidir con MAX_FILE_BYTES de app/api/upload/route.ts */
const MAX_BYTES_SERVIDOR = 5 * 1024 * 1024;
/** Tipos que /api/upload acepta tal cual */
const TIPOS_SERVIDOR = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']);

export type ResultadoFotos = {
  /** Fotos listas para subir, en el mismo orden en que se eligieron */
  listas: File[];
  /** Mensajes para las fotos que no se pudieron preparar (una por línea) */
  rechazadas: string[];
};

const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
const extension = (nombre: string) => nombre.split('.').pop()?.toUpperCase() ?? '';

/** Decodifica la foto; null si el navegador no puede abrir este formato. */
async function decodificar(file: File): Promise<{ fuente: CanvasImageSource; ancho: number; alto: number; liberar: () => void } | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { fuente: bmp, ancho: bmp.width, alto: bmp.height, liberar: () => bmp.close() };
    } catch {
      /* sigue con <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { fuente: img, ancho: img.naturalWidth, alto: img.naturalHeight, liberar: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
}

/** Reduce una foto a JPEG liviano; null si el navegador no puede abrirla. */
async function reducir(file: File): Promise<File | null> {
  const imagen = await decodificar(file);
  if (!imagen) return null;
  try {
    const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.ancho, imagen.alto));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(imagen.ancho * escala));
    canvas.height = Math.max(1, Math.round(imagen.alto * escala));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    // Fondo blanco: un PNG con transparencia no queda negro al pasarlo a JPEG
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imagen.fuente, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', CALIDAD_JPEG));
    if (!blob) return null;
    const nombre = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], nombre, { type: 'image/jpeg', lastModified: Date.now() });
  } finally {
    imagen.liberar();
  }
}

/** Prepara una foto: reducida, original (si ya sirve) o el motivo por el que no se puede usar. */
async function prepararFoto(file: File): Promise<File | string> {
  const reducida = await reducir(file);
  if (reducida) return reducida;

  const tipo = (file.type || '').toLowerCase();
  if (TIPOS_SERVIDOR.has(tipo) && file.size <= MAX_BYTES_SERVIDOR) return file;

  return `«${file.name}» (${mb(file.size)}${extension(file.name) ? `, ${extension(file.name)}` : ''}) está en un formato que el navegador no puede abrir (por ejemplo RAW/DNG, TIFF o HEIC). Guárdala o expórtala como JPG y vuelve a intentarlo.`;
}

/** Prepara varias fotos, una por una (así una foto enorme no deja al celular sin memoria). */
export async function prepararFotosProducto(files: File[]): Promise<ResultadoFotos> {
  const listas: File[] = [];
  const rechazadas: string[] = [];
  for (const file of files) {
    const r = await prepararFoto(file);
    if (typeof r === 'string') rechazadas.push(r);
    else listas.push(r);
  }
  return { listas, rechazadas };
}
