/** Todas las páginas se pausan salvo mantenimiento y el acceso administrativo. */
export function isMaintenancePublicPage(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  // Evitar bucles y permitir iniciar sesión para desactivar la pausa desde /admin.
  if (['/mantenimiento', '/login'].includes(path)) return false;
  // Archivos operativos y recursos necesarios para que la página y el panel carguen.
  if (['/logo.jpg', '/home.jpg', '/icon.png', '/favicon.ico', '/apple-icon.png',
    '/robots.txt', '/sitemap.xml', '/manifest.webmanifest', '/google63e057e8b4079ab1.html'].includes(path)) return false;
  // Las APIs mantienen su propia autorización; pedidos y cobros tienen además su guardia de mantenimiento.
  // No excluir cualquier ruta con extensión: una página como /productos/oferta.html también debe bloquearse.
  return !['/admin', '/api', '/_next', '/uploads', '/images', '/.well-known']
    .some(prefix => path === prefix || path.startsWith(`${prefix}/`));
}
