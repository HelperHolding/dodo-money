"use server";
import { redirect } from "next/navigation";
import { crearClienteServidor } from "@/lib/supabase/server";
import { crearClienteAdmin,urlInvitacion } from "@/lib/supabase/admin";
import { enviarLigaInvitacion,type InvitacionReservada } from "@/lib/invitaciones";
/** Sin sesión: la persona pide otra liga. Responde lo mismo exista o no la invitación, para no revelar quién está invitado. */
export async function pedirOtraLiga(form:FormData) {
  const correo=String(form.get("correo")??"").trim().toLowerCase();
  if(correo.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) redirect("/invitacion?error=correo");
  let listo=false;
  try {
    const admin=crearClienteAdmin(),destino=urlInvitacion(),envio=crypto.randomUUID();
    const {data,error}=await admin.rpc("reservar_reenvio_invitacion",{p_correo:correo,p_envio:envio});
    if(error) throw error;
    if(data) {
      const invitacion=data as InvitacionReservada,fallo=await enviarLigaInvitacion(admin,invitacion,destino);
      const cierre=await admin.rpc("finalizar_envio_invitacion",{p_id:invitacion.id,p_envio:envio,p_error:fallo});
      if(fallo||cierre.error) console.error("Otra liga de invitación:",fallo??cierre.error?.message);
    }
    listo=true;
  } catch(e) {console.error("Otra liga de invitación:",e instanceof Error?e.message:e);}
  redirect(listo?"/invitacion?ok=liga":"/invitacion?error=servicio");
}
export async function establecerContrasena(form:FormData) {
  const supabase=await crearClienteServidor(),{data:{user}}=await supabase.auth.getUser();
  const volver=(texto:string):never=>redirect(`/invitacion?error=${encodeURIComponent(texto)}`);
  if(!user) volver("Abre el enlace de tu invitación.");
  const {data:pendiente,error}=await supabase.rpc("mi_invitacion_pendiente");
  if(error||!pendiente) volver("No hay una invitación pendiente para esta cuenta.");
  const nueva=String(form.get("nueva")??""),confirmar=String(form.get("confirmar")??"");
  if(nueva.length<8||nueva!==confirmar) volver("Escribe una contraseña de al menos ocho caracteres y confírmala.");
  const resultado=await supabase.auth.updateUser({password:nueva});
  if(resultado.error) volver(resultado.error.message);
  const {error:marca}=await supabase.rpc("contrasena_cambiada");
  if(marca) volver("La contraseña cambió, pero el acceso sigue pendiente. Contacta a administración.");
  redirect("/");
}
