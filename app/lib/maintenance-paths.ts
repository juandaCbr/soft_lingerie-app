/** Rutas comerciales que se pausan; ayuda, autenticación y pagos anteriores siguen accesibles. */
export function isMaintenanceStorefrontPath(pathname: string): boolean {
  return pathname === '/' || ['/productos', '/carrito', '/checkout', '/tallas', '/registro']
    .some(path => pathname === path || pathname.startsWith(`${path}/`));
}
