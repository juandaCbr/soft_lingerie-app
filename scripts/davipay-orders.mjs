// Fase 14.11. Persistencia y panel de lectura exclusivos del lanzador PostgreSQL local.
// Solo se reciben resultados calculados en Node. Nunca reenviar el cuerpo del navegador a SQL.
const text = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const money = value => '$'+Number(value).toLocaleString('es-CO');
const channel = {CARD:'Tarjeta',PSE:'PSE',NEQUI:'Nequi · PSE',DAVIPLATA:'DaviPlata'};
const status = {APPROVED:'Aprobado',DECLINED:'Rechazado',FAILED:'Fallido',CANCELLED:'Cancelado',
  ACTION_REQUIRED:'Por autorizar',PENDING:'Pendiente',CREATED:'Creado'};

export function localOrders(query, summary) {
  const read = sql => JSON.parse(query(sql,'service_role'));
  function record({id,channel}, {total,status,reason}) {
    // Solo UUID y selección ya validados por localSimulation. Hex evita interpolar texto en psql.
    const hex = Buffer.from(JSON.stringify({id,channel,total,status,reason})).toString('hex');
    return read(`select registrar_simulacion(convert_from(decode('${hex}','hex'),'UTF8')::jsonb)`);
  }
  function admin(res) {
    const {orders,inventory} = read(`select json_build_object(
      'orders',coalesce((select json_agg(row_to_json(r) order by r.id desc) from (
        select v.id,v.canal_local,v.monto_total,v.ciudad,v.stock_descontado,v.estado_pago,
          t.estado,t.en_revision from ventas_realizadas v join transacciones_pago t using(referencia_pedido)
        where t.proveedor='simulator' and t.comercio='local-only') r),'[]'),
      'inventory',(select json_agg(row_to_json(i) order by i.id,i.talla_id) from
        (select p.id,p.nombre,t.talla_id,t.stock_talla from productos p
          join producto_tallas t on t.producto_id=p.id) i))`);
    const paid = orders.filter(o=>o.estado_pago==='APROBADO');
    const rows = orders.map(o=>{
      const state = summary(o.estado_pago==='APROBADO',o.stock_descontado,[{status:o.estado,review:o.en_revision}]);
      const stock = state==='PAID'?'Descontado':state==='STOCK'?'Falta descontar':state==='REVIEW'?'Revisar':'Sin descuento';
      return `<article id="SL-${o.id}"><strong>SL-${o.id}</strong><span>${channel[o.canal_local]}</span>
        <span>${text(o.ciudad)}</span><b>${money(o.monto_total)}</b><span>${status[o.estado]}</span>
        <span>${stock}</span></article>`;
    }).join('');
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"});
    res.end(`<!doctype html><html lang="es-CO"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Pedidos locales · Soft Lingerie</title><style>
      body{background:#fdf8f6;color:#4a1d44;font:16px/1.5 system-ui;margin:3rem auto;padding:0 1rem;max-width:1060px}
      a{color:inherit}nav,section{display:flex;flex-wrap:wrap;gap:1rem;justify-content:space-between}
      section,article{border-radius:18px;background:white;padding:1rem;margin:.6rem 0}
      article{display:grid;gap:.6rem;grid-template-columns: .7fr 1fr 1.2fr 1fr 1fr 1.2fr}
      article:target{outline:2px solid #64435a}h1{margin-bottom:0}h2{margin-top:2rem}
      @media(max-width:800px){article{grid-template-columns:1fr 1fr}section{flex-direction:column}}
      </style><main><nav>Soft Lingerie · Simulación local<a href="/checkout">Ir al checkout</a></nav>
      <h1>Pedidos de prueba</h1><p>Solo datos ficticios de esta sesión. <a href="/admin">Actualizar</a></p>
      <section><b>${orders.length} pedidos</b><b>${paid.length} aprobados</b>
      <b>Total aprobado · ${money(paid.reduce((sum,o)=>sum+o.monto_total,0))} COP</b></section>
      <h2>Inventario por talla</h2><section>${inventory.map(i=>`<span>${text(i.nombre)} · Talla ${i.talla_id} · <b>${i.stock_talla} uds.</b></span>`).join('')}</section>
      <h2>Pagos e inventario</h2>${rows||'<p>Aún no has iniciado una simulación de pago.</p>'}</main></html>`);
  }
  return {record,admin};
}
