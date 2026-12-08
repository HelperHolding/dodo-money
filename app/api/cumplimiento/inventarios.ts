import type { SupabaseClient } from "@supabase/supabase-js";
import { avisosInventario, cierresFaltantes, type InventarioGuardado } from "@/lib/dodois/inventarios";

/** Avisos de inventario pendientes por un canal, con la sesión de la cuenta de automatización (rol admin, RLS normal). */
export async function leerAvisosInventario(supabase: SupabaseClient, canal: "correo" | "chat", hoy: string, base: string) {
  const desde = new Date(Date.parse(`${hoy}T00:00:00Z`) - 45 * 86_400_000).toISOString().slice(0, 10);
  const [inv, suc, ent] = await Promise.all([
    supabase.from("inventarios_dodo").select("id, sucursal_id, terminado_en, insumos, con_existencia, plantilla").gte("terminado_en", `${desde}T00:00:00`)
      .order("terminado_en").returns<InventarioGuardado[]>(),
    supabase.from("sucursales").select("id, nombre").not("dodois_unit_id", "is", null).returns<{ id: string; nombre: string }[]>(),
    supabase.from("inventarios_dodo_avisos").select("clave").eq("canal", canal).returns<{ clave: string }[]>(),
  ]);
  for (const r of [inv, suc, ent]) if (r.error) throw new Error(r.error.message);
  const sucursales = suc.data ?? [];
  const lista = avisosInventario(inv.data ?? [], cierresFaltantes(inv.data ?? [], sucursales, hoy),
    new Map(sucursales.map((s) => [s.id, s.nombre])), new Set((ent.data ?? []).map((e) => e.clave)), hoy);
  return lista.map((a) => ({ ...a, url: `${base}${a.ruta}` }));
}
