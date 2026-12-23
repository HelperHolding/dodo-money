"use server";
import { redirect } from "next/navigation";
import { esTipoLiga, fallaPasajera } from "@/lib/invitaciones";
import { crearClienteServidor } from "@/lib/supabase/server";

/** Aquí se gasta la liga, con el clic de la persona. Destinos fijos: nada de la URL decide a dónde va. */
export async function confirmarLiga(form: FormData) {
  const hash = String(form.get("token_hash") ?? ""), tipo = String(form.get("type") ?? "");
  if (!hash || !esTipoLiga(tipo)) return redirect("/invitacion?error=enlace");
  const supabase = await crearClienteServidor();
  const { error } = await supabase.auth.verifyOtp({ token_hash: hash, type: tipo });
  if (!error) return redirect("/invitacion");
  if (fallaPasajera(error)) return redirect(`/auth/confirm?${new URLSearchParams({ token_hash: hash, type: tipo, aviso: "reintenta" })}`);
  return redirect("/invitacion?error=enlace");
}
