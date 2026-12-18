// L2. Bloquear rutas retiradas y validar el selector antes de acceder al checkout.
// SC1. Cerrar la tienda durante la compra restringida incluso si Supabase pierde la pausa.
// SC1. Reutilizar la sesión SSR del panel para la prueba. No compartir respuestas de admin.
// SC1. Reservar el checkout y el alta de pedido al proveedor activo. El modo alojado bloquea las rutas Wompi.
// Fase 14.8. Consultar el selector privado antes del checkout. La simulación nunca abre Wompi ni consulta mantenimiento remoto.
import { liveRestricted, smartPreviewEnabled } from '@/modules/payments/server/smart-config';
import { checkoutProvider } from '@/modules/payments/server/checkout-provider';
/**
 * Next.js 16: convención `proxy.ts` (sustituye `middleware.ts` deprecado).
 * Supabase SSR: cookies con `getAll`/`setAll` (la API `get`/`set`/`remove` está deprecada en @supabase/ssr).
 * La protección del panel usa Supabase SSR; las APIs admin validan su sesión con app/lib/admin-auth.ts.
 */
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getMaintenanceState } from '@/app/lib/maintenance';
import { isMaintenancePublicPage } from '@/app/lib/maintenance-paths';

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
// LEGACY-WOMPI | L2 | INICIO · Rechazar clientes antiguos sin ejecutar una pasarela.
//   if (/^\/api\/(?:wompi(?:\/|$)|pagos\/?$|checkout\/order\/?$)/.test(pathname)) {
//     const blocked = /^\/api\/checkout\/order\/?$/.test(pathname) && checkoutProvider(request)==='smart'
//       ? null : guardWompi(request);
//     if (blocked) return blocked;
//   }
//   if (/^\/checkout\/?$/.test(pathname) && !['wompi','smart'].includes(checkoutProvider(request))) {
// LEGACY-WOMPI | L2 | FIN
  if (/^\/api\/(?:wompi|pagos)(?:\/|$)/.test(pathname) ||
      (/^\/api\/checkout\/order\/?$/.test(pathname) && checkoutProvider(request)!=='smart')) {
    return NextResponse.json({error:'Checkout no disponible.'},{status:403,headers:{'Cache-Control':'no-store'}});
  }
  if (/^\/checkout\/?$/.test(pathname) && checkoutProvider(request)!=='smart') {
    // Hasta integrar la interfaz, mostrar el estado local sin renderizar scripts del checkout anterior.
    const response = NextResponse.redirect(new URL('/api/checkout/provider', request.url), 307);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
  const adminRoute = pathname === '/admin' || pathname.startsWith('/admin/');
  // Durante la pausa exigir el interruptor de prueba y la sesión del panel.
  if (!adminRoute) {
    if (!isMaintenancePublicPage(pathname)) return NextResponse.next();
    try {
      // Leer sin caché para que activar la pausa bloquee la siguiente navegación.
      if (!(await getMaintenanceState(true)).enabled) return liveRestricted() ? maintenanceRedirect(request) : NextResponse.next();
    } catch {
      // La página de ayuda sigue disponible aun si la configuración no responde.
      return maintenanceRedirect(request);
    }
    if (!smartPreviewEnabled()) return maintenanceRedirect(request);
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

  if (!user) {
    if (!adminRoute) return maintenanceRedirect(request);
    const redirect = NextResponse.redirect(new URL('/login', request.url));
    response.cookies.getAll().forEach(cookie => redirect.cookies.set(cookie));
    return redirect;
  }

  const { data: perfil, error } = await supabase
    .from('perfiles')
    .select('es_admin')
    .eq('id', user.id)
    .single();

  if (error || perfil?.es_admin !== true) {
    if (!adminRoute) return maintenanceRedirect(request);
    return NextResponse.redirect(new URL('/', request.url));
  }
  if (!adminRoute) response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

function maintenanceRedirect(request: NextRequest) {
  const target = request.nextUrl.clone();
  target.pathname = '/mantenimiento';
  target.search = '';
  // Temporal y sin caché: al reabrir la tienda no debe persistir la redirección.
  const response = NextResponse.redirect(target, 307);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export const config = {
  // Cubrir también páginas futuras: las excepciones operativas se resuelven arriba.
  matcher: ['/:path*'],
};
