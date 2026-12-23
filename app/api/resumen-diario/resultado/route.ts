import { NextRequest, NextResponse } from "next/server";
import { llaveValida } from "@/lib/correos/llave";
import { crearClienteAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** n8n reporta cómo le fue a un resumen: { envio_id, ok, error? }. */
export async function POST(req: NextRequest) {
  if (!llaveValida(req.headers.get("x-api-key"), process.env.SOPORTE_API_KEY)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  let b: { envio_id?: unknown; ok?: unknown; error?: unknown } | null;
  try { b = await req.json(); } catch { return NextResponse.json({ error: "El cuerpo no es JSON válido." }, { status: 400 }); }
  if (typeof b?.envio_id !== "string" || !UUID.test(b.envio_id) || typeof b.ok !== "boolean") return NextResponse.json({ error: "Falta envio_id u ok." }, { status: 400 });
  const { error } = await crearClienteAdmin().rpc("resumen_diario_resultado", { p_envio: b.envio_id, p_ok: b.ok, p_error: typeof b.error === "string" ? b.error : null });
  if (error) { console.error("resumen_diario_resultado", error.code); return NextResponse.json({ error: "No se pudo registrar el resultado." }, { status: 500 }); }
  return NextResponse.json({ ok: true });
}
