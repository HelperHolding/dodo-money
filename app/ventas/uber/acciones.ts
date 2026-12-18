"use server";
import {revalidatePath} from "next/cache";
import {obtenerPerfil} from "@/lib/contexto";
import {puedeImportarVentas} from "@/lib/roles";
import {volver} from "@/app/finanzas/servidor";

/** Excepción: un pedido que también se capturó en Dodo IS deja de sumar en Uber Eats (o vuelve a sumar). */
export async function fuenteOrdenUber(fd:FormData){
  const {supabase,perfil}=await obtenerPerfil();
  if(!puedeImportarVentas(perfil.rol))volver("/ventas/uber","error","Solo el admin cambia la fuente.");
  const {error}=await supabase.rpc("fuente_orden_uber",{p_id:fd.get("id"),p_sumar:fd.get("sumar")==="si"});
  if(error)volver("/ventas/uber","error",error.message);
  revalidatePath("/ventas","layout");revalidatePath("/finanzas","layout");revalidatePath("/reporte");
  volver("/ventas/uber","ok","Fuente actualizada para el pedido.");
}
