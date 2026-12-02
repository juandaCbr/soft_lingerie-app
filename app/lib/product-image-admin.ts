import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { imageErrorResponse, limitImageRequests } from './product-image-security';

/** Valida el token con Auth y consulta el perfil con RLS; nunca usa Storage ni service role. */
export async function authorizeProductImages(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return { response: NextResponse.json({ success: false, error: 'Inicia sesión para gestionar imágenes' }, { status: 401 }) };
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) return { response: NextResponse.json({ success: false, error: 'Sesión inválida o vencida' }, { status: 401 }) };
  try { limitImageRequests(user.id); }
  catch (error) { return { response: imageErrorResponse(error) }; }
  const { data: perfil, error: perfilError } = await client.from('perfiles').select('es_admin').eq('id', user.id).single();
  if (perfilError || !perfil?.es_admin) return { response: NextResponse.json({ success: false, error: 'No autorizado' }, { status: 403 }) };
  return { client, userId: user.id };
}
