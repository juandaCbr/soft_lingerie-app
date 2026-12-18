// L2. Informar disponibilidad del selector sin exponer credenciales.
// SC1. Exponer la disponibilidad pública sin revelar secretos para verificar el despliegue.
// SC1. Indicar si el servidor autorizó el piloto para la comprobación de despliegue. Sin claves ni factura.
import { pilotOpen, publicSales } from "@/modules/payments/server/smart-config";
// SC1. Publicar solo el identificador del checkout alojado. Nunca las llaves.
// Fase 14.8. Estado del selector privado para Next.js. Solo estadísticas del clúster aislado mediante local-card-stats.
import { checkoutProvider } from '@/modules/payments/server/checkout-provider';

import { localCardStats } from '@/modules/payments/server/local-card-stats';

export async function GET(req: Request) {
  const provider = checkoutProvider(req);
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  let database;
  if (provider === 'davipay' && process.env.LOCAL_CARD_PG_PORT) {
    try {
      database = await localCardStats();
    } catch {
      return Response.json({error:'La base de prueba no está disponible.'}, {status:503,headers});
    }
  }
  const status = provider === 'blocked' ? 503 : 200;
  if (provider !== 'smart' && req.headers.get('accept')?.includes('text/html')) {
    const [title, detail] = provider === 'davipay'
      ? ['DaviPay · Simulación local', 'El formulario de prueba aún no está habilitado. No se crearán pedidos ni cobros desde esta pantalla.']
      : ['Checkout deshabilitado', 'Revisa la configuración de la pasarela y la dirección local de la tienda.'];
    return new Response(`<!doctype html><html lang="es-CO"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
      <style>body{background:#fdf8f6;color:#4a1d44;font:1rem/1.6 system-ui;margin:12vh auto;max-width:34rem;padding:1rem}</style>
      <main><strong>Soft Lingerie</strong><h1>${title}</h1>
      ${database ? `<p>PostgreSQL local · ${database.products} productos · ${database.units} unidades · ${database.orders} pedido(s) de prueba</p>` : ''}
      <p>${detail}</p></main></html>`,
      {status, headers:{ ...headers, 'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" }});
  }
  return Response.json({ provider, database, simulation: provider === 'davipay', ...(publicSales()?{live:true}:{}), ...(pilotOpen()?{pilot:true}:{}) }, { status, headers });
}
