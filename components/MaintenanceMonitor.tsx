"use client";

import { useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/app/lib/supabase';
import { isMaintenanceStorefrontPath } from '@/app/lib/maintenance-paths';

/** Actualiza también pestañas abiertas y páginas recuperadas de la caché del router. */
export function MaintenanceMonitor() {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const preview = params.get('vista') === 'previa';
  useEffect(() => {
    if (!isMaintenanceStorefrontPath(pathname) && pathname !== '/mantenimiento') return;
    if (pathname === '/mantenimiento' && preview) return;
    const controller = new AbortController();
    let running = false;
    let disposed = false;
    const check = async () => {
      if (running || document.visibilityState === 'hidden') return;
      running = true;
      try {
        const response = await fetch('/api/site-status', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) return;
        const state = await response.json();
        if (disposed) return;
        if (pathname === '/mantenimiento') {
          if (state.configured && !state.enabled) { router.replace('/'); router.refresh(); }
        } else if (state.enabled) {
          const { data: { user } } = await supabase.auth.getUser();
          const perfil = user ? (await supabase.from('perfiles').select('es_admin').eq('id', user.id).single()).data : null;
          if (!disposed && !perfil?.es_admin) { router.replace('/mantenimiento'); router.refresh(); }
        }
      } catch { /* El servidor sigue protegiendo navegación, pedidos y pagos. */ }
      finally { running = false; }
    };
    void check();
    const timer = setInterval(check, 15_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      disposed = true; controller.abort(); clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [pathname, preview, router]);
  return null;
}
