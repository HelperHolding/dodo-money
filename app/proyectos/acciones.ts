"use server";
import { revalidatePath } from "next/cache";
import { mensajeDe } from "@/app/tareas/datos";
import { volver } from "@/app/compras/servidor";
import { obtenerPerfil } from "@/lib/contexto";

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Alta (sin `id`) o edición. guardar_proyecto_interno vuelve a validar todo y exige admin. */
export async function guardarProyectoInterno(fd: FormData) {
  const id = texto(fd, "id"), ruta = UUID.test(id) ? `/proyectos/${id}` : "/proyectos/nuevo";
  const { supabase } = await obtenerPerfil();
  const responsable = texto(fd, "responsable_id"), aperturas = fd.getAll("aperturas").map(String);
  if (!UUID.test(responsable)) return volver(ruta, "error", "Elige a un responsable.");
  if (!aperturas.every((a) => UUID.test(a))) return volver(ruta, "error", "Apertura inválida.");
  const { data, error } = await supabase.rpc("guardar_proyecto_interno", {
    p_id: UUID.test(id) ? id : null, p_revision: Number(texto(fd, "revision")) || null, p_nombre: texto(fd, "nombre"), p_descripcion: texto(fd, "descripcion"),
    p_responsable: responsable, p_aperturas: aperturas,
  });
  if (error) return volver(ruta, "error", mensajeDe(error));
  revalidatePath("/proyectos", "layout"); revalidatePath("/tareas", "layout");
  return volver(`/proyectos/${data}`, "ok", UUID.test(id) ? "Cambios guardados." : "Proyecto creado. Agrega su primera tarea.");
}

export async function archivarProyectoInterno(fd: FormData) {
  const id = texto(fd, "id"), archivar = texto(fd, "archivado") === "1";
  if (!UUID.test(id)) return volver("/proyectos", "error", "Proyecto no encontrado.");
  const { supabase } = await obtenerPerfil();
  const { error } = await supabase.rpc("archivar_proyecto_interno", { p_id: id, p_revision: Number(texto(fd, "revision")), p_archivado: archivar });
  if (error) return volver(`/proyectos/${id}`, "error", mensajeDe(error));
  revalidatePath("/proyectos", "layout"); revalidatePath("/tareas", "layout");
  return volver(`/proyectos/${id}`, "ok", archivar ? "Proyecto archivado." : "Proyecto reactivado.");
}
