import { unlink } from 'node:fs/promises';
import { NextResponse } from 'next/server';
import { authorizeProductImages } from '@/app/lib/product-image-admin';
import { productImageFile, productImageId } from '@/app/lib/product-image-files';
import { normalizeImagenesLocales } from '@/app/lib/image-helper';

export const runtime = 'nodejs';

/** Solo borra fotos retiradas de una edición, después de comprobar las referencias persistidas. */
export async function POST(request: Request) {
  try {
    const auth = await authorizeProductImages(request);
    if (auth.response) return auth.response;
    const body = await request.json();
    let id: string;
    try {
      id = productImageId(body.producto_id);
    } catch {
      return NextResponse.json({ success: false, error: 'producto_id inválido' }, { status: 400 });
    }
    // Nunca interpretar una lista omitida o vacía como permiso para vaciar una carpeta.
    if (!Array.isArray(body.imagenes_anteriores)) {
      return NextResponse.json({ success: false, error: 'Falta la lista de imágenes anteriores' }, { status: 400 });
    }
    const { data: producto, error } = await auth.client.from('productos').select('imagenes_locales').eq('id', id).single();
    if (error || !producto) {
      return NextResponse.json({ success: false, error: 'No se pudieron comprobar las imágenes guardadas' }, { status: 409 });
    }
    const keep = new Set(normalizeImagenesLocales(producto.imagenes_locales).flatMap((image) => [image.thumb, image.detail]));
    const candidates = new Set(normalizeImagenesLocales(body.imagenes_anteriores).flatMap((image) => [image.thumb, image.detail]));
    // Validar todos los candidatos antes de borrar. Se incluyen carpetas antiguas slug-ID,
    // pero jamás imágenes de otro producto o rutas fuera del volumen configurado.
    const files = [...candidates].filter((src) => !keep.has(src)).map((src) => productImageFile(src, id));
    let deleted = 0;
    for (const file of files) {
      try {
        await unlink(file);
        deleted++;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }
    return NextResponse.json({ success: true, deleted });
  } catch (error) {
    console.error('[api/upload-cleanup]', error);
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Error al limpiar imágenes' }, { status: 500 });
  }
}
