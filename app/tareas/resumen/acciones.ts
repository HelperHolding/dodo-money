"use server";
import { revalidatePath } from "next/cache";
import { obtenerPerfil } from "@/lib/contexto";
import { volver } from "../../compras/servidor";
import { mensajeDe } from "../datos";

const RUTA = "/tareas/resumen";
const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();

export async function guardarDestinatario(fd: FormData) {
  const { supabase, perfil } = await obtenerPerfil();
  if (perfil.rol !== "admin") return volver("/tareas", "error", "Solo un administrador configura el resumen diario.");
  const { error } = await supabase.rpc("guardar_resumen_diario", { p_perfil: texto(fd, "perfil_id") || null, p_responsable: texto(fd, "responsable_id") || null,
    p_activo: fd.get("activo") === "1", p_gerente: fd.get("gerente") === "1", p_correo: texto(fd, "correo") || null });
  if (error) return volver(RUTA, "error", mensajeDe(error));
  revalidatePath(RUTA);
  return volver(RUTA, "ok", "Resumen diario actualizado.");
}

/** Cada quien apaga o prende el suyo desde Mi cuenta. */
export async function silenciarResumen(fd: FormData) {
  const { supabase } = await obtenerPerfil();
  const silenciar = fd.get("silenciado") === "1";
  const { error } = await supabase.rpc("silenciar_resumen_diario", { p_silenciado: silenciar });
  if (error) return volver("/cuenta", "error", mensajeDe(error));
  revalidatePath("/cuenta");
  return volver("/cuenta", "ok", silenciar ? "Ya no te llegará el resumen diario." : "Te llegará el resumen diario a las 7:30.");
}
