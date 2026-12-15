/**
 * Next.js 16: convención `proxy.ts` (sustituye `middleware.ts` deprecado).
 * Supabase SSR: cookies con `getAll`/`setAll` (la API `get`/`set`/`remove` está deprecada en @supabase/ssr).
 * Este archivo es el único que usa `createServerClient`; el resto de la app usa `createBrowserClient` en app/lib/supabase.ts.
 */
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getMaintenanceState } from '@/app/lib/maintenance';
import { isMaintenanceStorefrontPath } from '@/app/lib/maintenance-paths';

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const adminRoute = pathname === '/admin' || pathname.startsWith('/admin/');
  if (!adminRoute) {
    if (!isMaintenanceStorefrontPath(pathname)) return NextResponse.next();
    try {
      if (!(await getMaintenanceState()).enabled) return NextResponse.next();
    } catch {
      // La página de ayuda sigue disponible aun si la configuración no responde.
      return maintenanceRedirect(request);
    }
    // En mantenimiento solo necesitamos autenticar a quien tiene cookies de sesión.
    if (!request.cookies.getAll().some(cookie => cookie.name.startsWith('sb-') && cookie.name.includes('-auth-token'))) {
      return maintenanceRedirect(request);
    }
  }
  // Clonar respuesta para poder adjuntar Set-Cookie cuando Supabase refresca la sesión.
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        // getAll/setAll: necesarios para sesiones partidas en varias cookies (chunks); evita estado obsoleto.
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            request.cookies.set({ name, value, ...options });
          });
          response = NextResponse.next({
            request: {
              headers: request.headers,
            },
          });
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set({ name, value, ...options });
          });
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (adminRoute) {
    if (!user) {
      const redirect = NextResponse.redirect(new URL('/login', request.url));
      response.cookies.getAll().forEach(cookie => redirect.cookies.set(cookie));
      return redirect;
    }

    const { data: perfil } = await supabase
      .from('perfiles')
      .select('es_admin')
      .eq('id', user.id)
      .single();

    if (!perfil?.es_admin) {
      return NextResponse.redirect(new URL('/', request.url));
    }
  }

  if (!adminRoute) {
    if (!user) return maintenanceRedirect(request, response);
    const { data: perfil } = await supabase.from('perfiles').select('es_admin').eq('id', user.id).single();
    if (!perfil?.es_admin) return maintenanceRedirect(request, response);
    // No permitir que una respuesta reservada para admin entre en caché compartida.
    response.headers.set('Cache-Control', 'private, no-store');
  }

  return response;
}

function maintenanceRedirect(request: NextRequest, source?: NextResponse) {
  const target = request.nextUrl.clone();
  target.pathname = '/mantenimiento';
  target.search = '';
  const response = NextResponse.redirect(target, 307);
  response.headers.set('Cache-Control', 'private, no-store');
  source?.cookies.getAll().forEach(cookie => response.cookies.set(cookie));
  return response;
}

export const config = {
  matcher: ['/', '/productos/:path*', '/carrito/:path*', '/checkout/:path*', '/tallas/:path*', '/registro/:path*', '/admin', '/admin/:path*'],
};
