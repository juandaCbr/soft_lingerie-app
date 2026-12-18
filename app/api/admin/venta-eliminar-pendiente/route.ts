// Posmigración DaviPay. Validar IDs del panel antes de operar en Supabase sin omitir controles de pago.
// Posmigración DaviPay. Limpiar pendientes mediante la RPC de Supabase sin borrar pagos ni tocar stock.
// L4. Retirar bloques históricos sin cambiar el flujo activo.
// Fase 14. Eliminación administrativa con Supabase y Next. Verificar el estado al borrar, sin tocar stock.
import { normalizarVentaId } from "@/app/lib/venta-id";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

async function assertAdminSession(): Promise<{ ok: true } | { ok: false; status: number }> {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            /* ignore */
          }
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, status: 401 };

  const { data: perfil } = await supabase.from("perfiles").select("es_admin").eq("id", user.id).single();
  if (!perfil?.es_admin) return { ok: false, status: 403 };

  return { ok: true };
}


export async function POST(request: Request) {
  const session = await assertAdminSession();
  if (!session.ok) {
    return NextResponse.json({ error: "No autorizado" }, { status: session.status });
  }

  const admin = getServiceClient();
  if (!admin) {
    return NextResponse.json({ error: "Servidor sin service role" }, { status: 500 });
  }

  let body: { ventaId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const ventaId = normalizarVentaId(body?.ventaId);
  if (!ventaId) {
    return NextResponse.json({ error: "ventaId requerido" }, { status: 400 });
  }

  // El bloqueo y la decisión se realizan en una sola transacción.
  const { data, error } = await admin.rpc("limpiar_pedido_pendiente", { p_id: ventaId });
  if (error || !["eliminado", "archivado", "conflicto"].includes(data)) {
    console.error("venta-eliminar-pendiente:", error?.code);
    return NextResponse.json({ error: "No se pudo retirar el pedido." }, { status: 500 });
  }
  if (data === "conflicto") {
    return NextResponse.json({ error: "El pedido cambió o ya no se puede retirar. Actualiza la lista." }, { status: 409 });
  }
  return NextResponse.json({ ok: true, archivado: data === "archivado" });
}
