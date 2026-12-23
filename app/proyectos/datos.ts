import type { SupabaseClient } from "@supabase/supabase-js";
import type { AperturaLigada, ProyectoInterno } from "@/lib/proyectos";

/** Los proyectos que puede ver quien consulta (la base decide cuáles). */
export async function leerProyectos(supabase: SupabaseClient, id?: string): Promise<ProyectoInterno[]> {
  const { data, error } = await supabase.rpc("proyectos_internos_visibles", { p_id: id ?? null });
  if (error) throw new Error(error.message);
  return ((data ?? []) as ProyectoInterno[]).map((p) => ({ ...p, total: Number(p.total), hechas: Number(p.hechas), vencidas: Number(p.vencidas) }));
}

/** Aperturas de las que puede depender un proyecto o una tarea, por fecha. Solo la usan pantallas de admin. */
export async function leerAperturas(supabase: SupabaseClient): Promise<AperturaLigada[]> {
  const { data, error } = await supabase.from("apertura_proyectos").select("id, objetivo_desde, objetivo_hasta, sucursales(nombre)").order("objetivo_desde")
    .returns<{ id: string; objetivo_desde: string; objetivo_hasta: string; sucursales: { nombre: string } | null }[]>();
  if (error) throw new Error(error.message);
  return (data ?? []).map((a) => ({ id: a.id, nombre: a.sucursales?.nombre ?? "Sucursal", desde: a.objetivo_desde, hasta: a.objetivo_hasta }));
}
