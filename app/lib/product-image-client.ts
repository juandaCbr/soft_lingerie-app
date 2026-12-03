import { fetchImagenesAdmin } from './upload-with-retry';

type UploadLimits = { files: number; originalBytes: number; fileBytes: number; requestBytes: number };
const MB = 1024 * 1024;
const peso = (bytes: number) => `${(bytes / MB).toFixed(2)} MB`;

async function limitesDeSubida(): Promise<UploadLimits> {
  const res = await fetchImagenesAdmin('/api/upload', { method: 'GET', cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.error || 'No se pudieron consultar los límites de imágenes. Intenta de nuevo.');
  const limits = data.limits as UploadLimits | undefined;
  if (!limits || ![limits.files, limits.originalBytes, limits.fileBytes, limits.requestBytes].every((value) => Number.isSafeInteger(value) && value > 0)) {
    throw new Error('El servidor devolvió límites de imágenes inválidos.');
  }
  return limits;
}

export function validarLoteImagenes(files: File[], limits: UploadLimits) {
  if (files.length > limits.files) throw new Error(`Puedes subir máximo ${limits.files} fotos nuevas por guardado. Seleccionaste ${files.length}.`);
  for (const file of files) {
    if (file.size === 0) throw new Error(`La imagen "${file.name}" está vacía. Selecciona otra foto.`);
    if (file.size > limits.fileBytes) throw new Error(`"${file.name}" pesa ${peso(file.size)}; el límite es ${peso(limits.fileBytes)} por imagen.`);
  }
  // Reservar espacio para nombres, campos y cabeceras multipart antes de crear el producto.
  const total = files.reduce((bytes, file) => bytes + file.size, 0);
  if (total + 64 * 1024 > limits.requestBytes) {
    throw new Error(`Las fotos suman ${peso(total)} y superan el espacio disponible en una solicitud de ${peso(limits.requestBytes)}. Selecciona menos fotos.`);
  }
}

export async function validarImagenesProducto(files: File[]) {
  validarLoteImagenes(files, await limitesDeSubida());
}

/** Nunca enviar silenciosamente el original si el navegador no pudo leerlo o comprimirlo. */
export async function optimizarImagenProducto(file: File, maxBytes: number, maxOriginalBytes: number): Promise<File> {
  if (!file.size) throw new Error(`La imagen "${file.name}" está vacía.`);
  // Este tope es del original en el dispositivo, no del archivo que recibe la API.
  // Las fotos de cámara pueden pesar 40–76 MB; deben reducirse antes de enviarlas.
  if (file.size > maxOriginalBytes) throw new Error(`"${file.name}" pesa ${peso(file.size)}. El límite configurado para fotos originales es ${peso(maxOriginalBytes)}.`);
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      const timer = setTimeout(() => { img.onload = null; img.onerror = null; img.src = ''; reject(new Error('La lectura de la foto tardó demasiado.')); }, 30_000);
      img.onload = () => { clearTimeout(timer); resolve(img); };
      img.onerror = () => { clearTimeout(timer); reject(new Error('El navegador no pudo leerla. Expórtala como JPG, PNG o WebP e intenta de nuevo.')); };
      img.src = url;
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('No se pudieron obtener las dimensiones de la foto.');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('El navegador no pudo preparar la imagen.');
    let maxDim = 1200;
    for (let attempt = 0; attempt < 4; attempt++) {
      const ratio = Math.min(1, maxDim / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
      // JPEG no soporta transparencia: usar un fondo blanco en lugar de negro.
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.82, 0.65, 0.45]) {
        const blob = await new Promise<Blob>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('La compresión de la foto tardó demasiado.')), 15_000);
          try {
            canvas.toBlob((result) => {
              clearTimeout(timer);
              if (result?.size) resolve(result);
              else reject(new Error('El navegador no pudo comprimir la foto.'));
            }, 'image/jpeg', quality);
          } catch (error) { clearTimeout(timer); reject(error); }
        });
        if (blob.size <= maxBytes) {
          const name = file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'foto';
          return new File([blob], `${name}.jpg`, { type: blob.type || 'image/jpeg', lastModified: Date.now() });
        }
      }
      maxDim = Math.round(maxDim * 0.75);
    }
    throw new Error(`No se logró reducir la foto al límite de ${peso(maxBytes)}.`);
  } catch (error) {
    throw new Error(`No se pudo preparar "${file.name}": ${error instanceof Error ? error.message : 'Selecciona otra foto.'}`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepararImagenesProducto(files: File[], existentes: File[]): Promise<File[]> {
  const limits = await limitesDeSubida();
  if (files.length + existentes.length > limits.files) {
    throw new Error(`Puedes subir máximo ${limits.files} fotos nuevas por guardado. Ya tienes ${existentes.length} seleccionadas.`);
  }
  const prepared: File[] = [];
  for (const file of files) prepared.push(await optimizarImagenProducto(file, limits.fileBytes, limits.originalBytes));
  validarLoteImagenes([...existentes, ...prepared], limits);
  return prepared;
}
