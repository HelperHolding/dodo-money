import { NextResponse, type NextRequest } from "next/server";
import { leerEntregados } from "@/lib/cumplimiento";
import { separarClaves } from "@/lib/dodois/inventarios";
import { conCuentaAutomatizacion } from "../../cuenta";

export const dynamic = "force-dynamic";

/**
 * n8n confirma lo que sí salió por un canal. Repetir el mismo POST no duplica nada. Las claves de inventarios de
 * Dodo IS («inv:…», «falta:…») se registran aparte; las demás son del calendario de cumplimiento.
 */
export async function POST(req: NextRequest) {
  return conCuentaAutomatizacion(req, async (supabase) => {
    const cuerpo = await req.json().catch(() => null) as { canal?: unknown; claves?: unknown } | null;
    const { inventario, resto } = separarClaves(Array.isArray(cuerpo?.claves) ? cuerpo.claves : []);
    let registrados = 0;
    // Sin claves de inventario, todo pasa por la validación de siempre (incluidos los errores de cuerpo o canal).
    if (resto.length || !inventario.length) {
      const r = leerEntregados(inventario.length ? { ...cuerpo, claves: resto } : cuerpo);
      if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
      const { data, error } = await supabase.rpc("registrar_avisos_cumplimiento", { p_claves: r.claves, p_canal: r.canal });
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      registrados += Number(data ?? 0);
    }
    if (inventario.length) {
      const canal = cuerpo?.canal;
      if (canal !== "correo" && canal !== "chat") return NextResponse.json({ error: "Canal inválido." }, { status: 400 });
      if (inventario.length > 500) return NextResponse.json({ error: "Envía de 1 a 500 claves." }, { status: 400 });
      const { data, error } = await supabase.rpc("registrar_avisos_inventario", { p_claves: [...new Set(inventario)], p_canal: canal });
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      registrados += Number(data ?? 0);
    }
    return NextResponse.json({ registrados });
  });
}
