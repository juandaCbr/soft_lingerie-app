import { randomBytes } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import path from 'path';
import { NextResponse, type NextRequest } from 'next/server';
import sharp from 'sharp';
import { slugify } from '@/app/lib/utils';
import { generarThumbYDetailWebp } from '@/app/lib/product-image-sharp';
import { productImageId, productImagesDir } from '@/app/lib/product-image-files';
import { authorizeProductImages } from '@/app/lib/product-image-admin';
import { acquireImageUpload, imageErrorResponse, imageSecurityLimits, imageStorageBudget, ImageRequestError, limitedImageBody, limitImageRequests } from '@/app/lib/product-image-security';

/** sharp requiere runtime Node (no Edge). */
export const runtime = 'nodejs';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']);

type FileError = { index: number; message: string };

/** El formulario consulta los límites reales antes de preparar fotos o crear una fila. */
export async function GET(request: Request) {
  try {
    const auth = await authorizeProductImages(request);
    if (auth.response) return auth.response;
    const { files, originalBytes, fileBytes, requestBytes } = imageSecurityLimits();
    return NextResponse.json({ success: true, limits: { files, originalBytes, fileBytes, requestBytes } }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return imageErrorResponse(error);
  }
}

/**
 * POST multipart → guarda en UPLOAD_DIR/productos/{producto_id}/ (nunca en Supabase Storage).
 * Campos: nombre_producto, producto_id, files; opcional indice_inicio (default 1).
 *
 * Procesamiento de imagen: ver `app/lib/product-image-sharp.ts` (EXIF, thumb 250px, detail 700px, detail ≤100KB).
 *
 * No elimina archivos previos: al quitar/reemplazar fotos en el admin, el borrado en disco lo hace
 * POST /api/upload-cleanup tras guardar el producto (sincroniza carpeta con imagenes_locales).
 */
export async function POST(request: NextRequest) {
  let releaseUpload: (() => void) | undefined;
  // Ante un fallo solo se retiran archivos de esta petición, nunca la carpeta completa:
  // otra subida simultánea puede haber escrito en el mismo producto.
  const writtenFiles: string[] = [];
  async function writeNewImage(file: string, buffer: Buffer) {
    try {
      await writeFile(file, buffer, { flag: 'wx' });
    } catch (error) {
      // Una colisión nunca autoriza a borrar el archivo que ya existía.
      // Otros fallos pueden dejar un archivo parcial que sí debemos retirar.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') writtenFiles.push(file);
      throw error;
    }
    writtenFiles.push(file);
  }

  try {
    const auth = await authorizeProductImages(request);
    if (auth.response) return auth.response;
    limitImageRequests(auth.userId, true);
    releaseUpload = acquireImageUpload();
    const limits = imageSecurityLimits();
    const contentType = request.headers.get('content-type') || '';
    if (!contentType.includes('multipart/form-data')) {
      return NextResponse.json(
        { success: false, error: 'Content-Type debe ser multipart/form-data' },
        { status: 415 },
      );
    }

    // Contar bytes del stream antes de parsear multipart, incluso sin Content-Length.
    const body = await limitedImageBody(request, limits.requestBytes);
    let formData: FormData;
    try { formData = await new Response(new Uint8Array(body), { headers: { 'Content-Type': contentType } }).formData(); }
    catch { throw new ImageRequestError(400, 'El formulario de imágenes no es válido.'); }
    const nombreRaw = formData.get('nombre_producto');
    const productoIdRaw = formData.get('producto_id');

    if (typeof nombreRaw !== 'string' || !nombreRaw.trim()) {
      return NextResponse.json(
        { success: false, error: 'nombre_producto es obligatorio' },
        { status: 400 },
      );
    }

    if (productoIdRaw == null || String(productoIdRaw).trim() === '') {
      return NextResponse.json(
        { success: false, error: 'producto_id es obligatorio' },
        { status: 400 },
      );
    }

    let productoId: string;
    try {
      productoId = productImageId(productoIdRaw);
    } catch {
      return NextResponse.json({ success: false, error: 'producto_id inválido' }, { status: 400 });
    }
    const { data: producto, error: productoError } = await auth.client.from('productos').select('id').eq('id', productoId).single();
    if (productoError || !producto) {
      return NextResponse.json({ success: false, error: 'No se pudo consultar el producto para subir sus imágenes' }, { status: 404 });
    }
    const indiceInicioRaw = formData.get('indice_inicio');
    let indiceInicio = 1;
    if (typeof indiceInicioRaw === 'string' && indiceInicioRaw.trim() !== '') {
      const parsed = parseInt(indiceInicioRaw, 10);
      if (!Number.isNaN(parsed) && parsed >= 1) {
        indiceInicio = parsed;
      }
    }

    const files = formData.getAll('files').filter((x): x is File => x instanceof File);
    if (files.length > limits.files) throw new ImageRequestError(413, `Puedes subir máximo ${limits.files} imágenes por solicitud.`);
    if (files.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'Se requiere al menos una imagen en el campo files',
        },
        { status: 400 },
      );
    }

    const fileErrors: FileError[] = [];
    const buffers: Buffer[] = [];

    // Leer y validar con sharp (dimensiones reales) antes de tocar el disco.
    for (let i = 0; i < files.length; i++) {
      const index = i + 1;
      const file = files[i];

      if (!(file instanceof File)) {
        fileErrors.push({ index, message: 'La entrada no es un archivo válido' });
        continue;
      }

      if (file.size === 0) {
        fileErrors.push({ index, message: 'El archivo está vacío' });
        continue;
      }

      if (file.size > limits.fileBytes) {
        fileErrors.push({
          index,
          message: `"${file.name}" pesa ${(file.size / (1024 * 1024)).toFixed(2)} MB y supera el límite de ${limits.fileBytes / (1024 * 1024)} MB por imagen`,
        });
        continue;
      }

      const mime = (file.type || '').toLowerCase();
      if (!mime || !ALLOWED_MIME.has(mime)) {
        fileErrors.push({
          index,
          message: 'Tipo no permitido (use JPEG, PNG, GIF, WebP o AVIF)',
        });
        continue;
      }

      try {
        const buffer = Buffer.from(await file.arrayBuffer());
        const meta = await sharp(buffer, { limitInputPixels: limits.pixels, pages: 1 }).metadata();
        if (!meta.width || !meta.height) {
          fileErrors.push({
            index,
            message: 'Imagen inválida: no se pudieron obtener dimensiones',
          });
          continue;
        }
        if (meta.width * (meta.pageHeight || meta.height) > limits.pixels) {
          fileErrors.push({ index, message: `La imagen supera ${limits.pixels / 1_000_000} megapíxeles` });
          continue;
        }
        if (!['jpeg', 'png', 'gif', 'webp', 'heif'].includes(meta.format || '')) {
          fileErrors.push({ index, message: 'El contenido real del archivo no es un formato de imagen permitido' });
          continue;
        }
        buffers.push(buffer);
      } catch {
        fileErrors.push({
          index,
          message: 'No se pudo leer la imagen (archivo corrupto o no válido)',
        });
      }
    }

    if (fileErrors.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'Uno o más archivos no superaron la validación',
          errors: fileErrors,
        },
        { status: 400 },
      );
    }

    const slug = slugify(nombreRaw.trim()).slice(0, 80);
    if (!slug) {
      return NextResponse.json(
        { success: false, error: 'nombre_producto no genera un slug válido para la URL' },
        { status: 400 },
      );
    }

    // El ID no cambia al editar el nombre. Las fotos antiguas mantienen sus URLs originales.
    const folderName = productoId;
    const reserveStorage = await imageStorageBudget(productoId);
    await reserveStorage(0);
    const destDir = productImagesDir(productoId);
    await mkdir(destDir, { recursive: true });

    const publicBase = `/uploads/productos/${folderName}`;
    const imagenesLocales: { thumb: string; detail: string }[] = [];

    // indice_inicio = posición lógica (1,2,3…). Cada subida añade un sufijo único para que la URL
    // en BD cambie siempre; así se evita caché del navegador/next/image al "reemplazar" una foto
    // en el mismo índice (antes se sobrescribía el mismo nombre de archivo).
    for (let i = 0; i < buffers.length; i++) {
      const n = indiceInicio + i;
      const uniq = randomBytes(12).toString('hex');
      const thumbName = `${slug}-${n}-${uniq}-thumb.webp`;
      const detailName = `${slug}-${n}-${uniq}-detail.webp`;
      const buffer = buffers[i]!;

      try {
        const { thumbBuf, detailBuf } = await generarThumbYDetailWebp(buffer);
        await reserveStorage(thumbBuf.length + detailBuf.length);

        const thumbPath = path.join(/* turbopackIgnore: true */ destDir, thumbName);
        const detailPath = path.join(/* turbopackIgnore: true */ destDir, detailName);
        await writeNewImage(thumbPath, thumbBuf);
        await writeNewImage(detailPath, detailBuf);

        imagenesLocales.push({
          thumb: `${publicBase}/${thumbName}`,
          detail: `${publicBase}/${detailName}`,
        });
      } catch (perFileErr) {
        await Promise.all(writtenFiles.map((file) => unlink(file).catch(() => {})));
        console.error('[api/upload] process index', n, perFileErr);
        return imageErrorResponse(perFileErr);
      }
    }

    console.info('[imagenes] Subida completada', { usuario: auth.userId, producto: productoId, fotos: imagenesLocales.length });
    return NextResponse.json({
      success: true,
      imagenes_locales: imagenesLocales,
      folder: publicBase,
    });
  } catch (err) {
    await Promise.all(writtenFiles.map((file) => unlink(file).catch(() => {})));
    console.error('[api/upload]', err);
    return imageErrorResponse(err);
  } finally {
    releaseUpload?.();
  }
}
