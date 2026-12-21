// Tras fase 7. Numeración visible de pedidos en Supabase. Conservar referencias de pago e historial.
// L1. Formatear ventas y enviar avisos por ntfy o Pushover usando el detalle normalizado.
// Solo servidor. La aprobación y la decisión de avisar pertenecen al llamador. No registrar datos del pedido.
import 'server-only';
import { normalizarDetalleCompra } from '@/app/lib/ventas-detalle-stock';

type Revision = Readonly<{ titulo: string }>;

export function mensajeVenta(pedido: {numero_pedido?:number|null;detalle_compra:unknown;monto_total:unknown;nombre_cliente:unknown;ciudad:unknown}) {
  const detalle = normalizarDetalleCompra(pedido.detalle_compra);

  let resumenArticulos = "";
  for (const line of detalle) {
    if (line.es_envio) continue;
    resumenArticulos += `• ${line.nombre} (Talla: ${(line.talla as { nombre?: string } | null)?.nombre || "Única"}) x${line.quantity}\n`;
  }
  const numero = pedido.numero_pedido ? `Pedido #${pedido.numero_pedido}\n` : "";
  return `${numero}¡Se ha realizado una venta por $${Number(pedido.monto_total as number).toLocaleString("es-CO")}!\n\nCliente: ${pedido.nombre_cliente}\nCiudad: ${pedido.ciudad}\n\nArtículos:\n${resumenArticulos}`;
}

async function enviarNotificacionPushover(mensaje: string, revision?: Revision) {
  const userKey = process.env.PUSHOVER_USER_KEY;
  const apiToken = process.env.PUSHOVER_API_TOKEN;

  if (!userKey || !apiToken) {
    console.warn("Pushover keys missing, skipping notification");
    return false;
  }

  try {
    const res = await fetch("https://api.pushover.net/1/messages.json", {
      signal: AbortSignal.timeout(8000),
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: apiToken,
        user: userKey,
        message: mensaje,
        title: revision?.titulo ?? "¡NUEVA VENTA SOFT LINGERIE! 💖",
        sound: revision ? "pushover" : "cashregister",
        priority: 1,
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload?.status !== 1) {
      console.error("Pushover rechazó el aviso", res.status);
      return false;
    }
    return true;
  } catch {
    console.error("No se pudo enviar el aviso por Pushover");
    return false;
  }
}

async function enviarNotificacionNtfy(mensaje: string, revision?: Revision) {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return false;
  const server = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/+$/, "");
  const basicAuthUser = process.env.NTFY_USERNAME;
  const basicAuthPass = process.env.NTFY_PASSWORD;
  const token = process.env.NTFY_TOKEN;

  const headers: Record<string, string> = {
    "Content-Type": "text/plain; charset=utf-8",
    "Title": revision?.titulo ?? "Nueva venta Soft Lingerie",
    "Priority": "urgent",
    "Tags": revision ? "warning" : "moneybag,shopping_cart",
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else if (basicAuthUser && basicAuthPass) {
    headers.Authorization = `Basic ${Buffer.from(`${basicAuthUser}:${basicAuthPass}`).toString("base64")}`;
  }

  try {
    const res = await fetch(`${server}/${encodeURIComponent(topic)}`, {
      signal: AbortSignal.timeout(8000),
      method: "POST",
      headers,
      body: mensaje,
    });
    if (!res.ok) {
      console.error("ntfy rechazó el aviso", res.status);
      return false;
    }
    return true;
  } catch {
    console.error("No se pudo enviar el aviso por ntfy");
    return false;
  }
}

export async function enviarNotificacionAdmin(mensaje: string, revision?: Revision) {
  // Preferimos canal gratuito (ntfy) y dejamos Pushover como fallback legado.
  if (await enviarNotificacionNtfy(mensaje, revision)) return true;
  return enviarNotificacionPushover(mensaje, revision);
}
