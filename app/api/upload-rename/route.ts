import { NextResponse } from 'next/server';
import { authorizeProductImages } from '@/app/lib/product-image-admin';
import { productImageId } from '@/app/lib/product-image-files';
import { imageErrorResponse, imageJsonBody } from '@/app/lib/product-image-security';

export const runtime = 'nodejs';

/** Compatibilidad con formularios anteriores: cambiar el nombre ya no mueve archivos.
 * Así, un UPDATE fallido nunca deja las URLs guardadas apuntando a una carpeta renombrada.
 */
export async function POST(request: Request) {
  try {
    const auth = await authorizeProductImages(request);
    if (auth.response) return auth.response;
    const body = await imageJsonBody(request);
    let id: string;
    try {
      id = productImageId(body.producto_id);
    } catch {
      return NextResponse.json({ success: false, error: 'producto_id inválido' }, { status: 400 });
    }
    const { data, error } = await auth.client.from('productos').select('id').eq('id', id).single();
    if (error || !data) return NextResponse.json({ success: false, error: 'Producto no encontrado' }, { status: 404 });
    return NextResponse.json({ success: true, changed: false, message: 'Las imágenes conservan sus rutas al cambiar el nombre' });
  } catch (error) {
    console.error('[api/upload-rename]', error);
    return imageErrorResponse(error);
  }
}
