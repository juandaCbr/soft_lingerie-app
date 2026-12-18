// L2. Conservar tipos de envío y carrito compartidos. El SDK alojado recoge los datos de pago.
/** Datos del formulario de contacto y envío (paso 1 del checkout). */
export type CheckoutFormData = {
  nombre: string;
  email: string;
  telefono: string;
  documento_cliente: string;
  departamento: string;
  ciudad: string;
  direccion: string;
  barrio: string;
  apartamento: string;
};

import type { ProductoImagenes } from '@/app/lib/image-helper';

/** Línea del carrito en checkout (producto + cantidad + talla; imágenes para miniatura). */
export type CheckoutCartLine = ProductoImagenes & {
  id: number | string;
  nombre: string;
  precio: number;
  quantity: number;
  talla_id?: number | string | null;
  talla?: { nombre?: string | null; id?: number | string | null } | null;
  cart_item_id?: string | number;
};
