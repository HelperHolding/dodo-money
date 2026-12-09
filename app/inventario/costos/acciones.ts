"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { obtenerPerfil } from "@/lib/contexto";
import { costoCapturado } from "@/lib/inventarioReportes";
import { puedeEditarCompras } from "@/lib/roles";

const RUTA = "/inventario/costos";
const volver = (conteo: string, clave: "ok" | "error", texto: string): never =>
  redirect(`${RUTA}?${new URLSearchParams({ ...(/^[0-9a-f]{32}$/.test(conteo) ? { conteo } : {}), [clave]: texto })}`);

/** Captura el costo sin IVA por unidad de un insumo desde una fecha: directo o como importe ÷ cantidad. Solo admin. */
export async function fijarCosto(fd: FormData) {
  const { supabase, perfil } = await obtenerPerfil();
  const conteo = String(fd.get("conteo") ?? ""), nombre = String(fd.get("nombre") ?? "").trim();
  if (!puedeEditarCompras(perfil.rol)) volver(conteo, "error", "Solo administración captura costos.");
  const costo = costoCapturado(String(fd.get("costo") ?? ""), String(fd.get("importe") ?? ""), String(fd.get("cantidad") ?? ""));
  if (costo === null) volver(conteo, "error", `${nombre}: escribe el costo por unidad, o el importe y la cantidad comprada.`);
  const { error } = await supabase.rpc("fijar_costo_inventario", {
    p_id: String(fd.get("id") ?? ""), p_nombre: nombre, p_unidad: String(fd.get("unidad") ?? ""), p_costo: costo,
    p_desde: String(fd.get("desde") ?? ""), p_nota: String(fd.get("nota") ?? ""),
  });
  if (error) volver(conteo, "error", `${nombre}: ${error.message}`);
  revalidatePath("/inventario", "layout");
  volver(conteo, "ok", `${nombre}: costo guardado.`);
}

export async function quitarCosto(fd: FormData) {
  const { supabase, perfil } = await obtenerPerfil();
  const conteo = String(fd.get("conteo") ?? ""), nombre = String(fd.get("nombre") ?? "");
  if (!puedeEditarCompras(perfil.rol)) volver(conteo, "error", "Solo administración captura costos.");
  const { error } = await supabase.rpc("quitar_costo_inventario", { p_id: String(fd.get("id") ?? ""), p_desde: String(fd.get("desde") ?? "") });
  if (error) volver(conteo, "error", `${nombre}: ${error.message}`);
  revalidatePath("/inventario", "layout");
  volver(conteo, "ok", `${nombre}: costo capturado quitado.`);
}
