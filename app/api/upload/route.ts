import { randomBytes } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import path from 'path';
import { NextResponse, type NextRequest } from 'next/server';
import sharp from 'sharp';
import { slugify } from '@/app/lib/utils';
import { generarThumbYDetailWebp } from '@/app/lib/product-image-sharp';
import { productImageId, productImagesDir } from '@/app/lib/product-image-files';
import { authorizeProductImages } from '@/app/lib/product-image-admin';

/** sharp requiere runtime Node (no Edge). */
export const runtime = 'nodejs';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']);

type FileError = { index: number; message: string };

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
    const contentType = request.headers.get('content-type') || '';
    if (!contentType.includes('multipart/form-data')) {
      return NextResponse.json(
        { success: false, error: 'Content-Type debe ser multipart/form-data' },
        { status: 415 },
      );
    }

    const formData = await request.formData();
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

      if (file.size > MAX_FILE_BYTES) {
        fileErrors.push({
          index,
          message: `El archivo supera el límite de ${MAX_FILE_BYTES / (1024 * 1024)}MB`,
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
        const meta = await sharp(buffer).metadata();
        if (!meta.width || !meta.height) {
          fileErrors.push({
            index,
            message: 'Imagen inválida: no se pudieron obtener dimensiones',
          });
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

    const slug = slugify(nombreRaw.trim());
    if (!slug) {
      return NextResponse.json(
        { success: false, error: 'nombre_producto no genera un slug válido para la URL' },
        { status: 400 },
      );
    }

    // El ID no cambia al editar el nombre. Las fotos antiguas mantienen sus URLs originales.
    const folderName = productoId;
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
        const detail =
          perFileErr instanceof Error ? perFileErr.message : 'Error desconocido';
        console.error('[api/upload] process index', n, perFileErr);
        return NextResponse.json(
          {
            success: false,
            error: `Falló el procesamiento de la imagen en la posición ${n}`,
            failedIndex: n,
            detail,
          },
          { status: 500 },
        );
      }
    }

    return NextResponse.json({
      success: true,
      imagenes_locales: imagenesLocales,
      folder: publicBase,
    });
  } catch (err) {
    await Promise.all(writtenFiles.map((file) => unlink(file).catch(() => {})));
    console.error('[api/upload]', err);
    const message = err instanceof Error ? err.message : 'Error interno al procesar la subida';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
