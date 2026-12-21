/**
 * Fase 7. Solo estilo: el panel admin usa la tipografía de la tienda (Outfit) y el fondo bg-cream.
 * El color se hereda en todas las rutas administrativas; no agrega lógica ni reemplaza proxy.ts.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-cream font-display text-ink">{children}</div>;
}
