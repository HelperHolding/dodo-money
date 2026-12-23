import type { SupabaseClient } from "@supabase/supabase-js";

export type InvitacionReservada = { id: string; correo: string; usuario_id: string | null };
export type TipoLiga = "invite" | "recovery";
export const esTipoLiga = (t: unknown): t is TipoLiga => t === "invite" || t === "recovery";

/** Envía la liga: invitación, o recuperación si el correo ya se confirmó. Devuelve el motivo si falló; null si salió. */
export async function enviarLigaInvitacion(admin: SupabaseClient, invitacion: InvitacionReservada, destino: string): Promise<string | null> {
  try {
    let recuperacion = false;
    if (invitacion.usuario_id) {
      const usuario = await admin.auth.admin.getUserById(invitacion.usuario_id);
      if (usuario.error) throw new Error("No se pudo verificar la cuenta de la invitación.");
      recuperacion = Boolean(usuario.data.user.email_confirmed_at);
    }
    const resultado = recuperacion
      ? await admin.auth.resetPasswordForEmail(invitacion.correo, { redirectTo: destino })
      : await admin.auth.admin.inviteUserByEmail(invitacion.correo, { redirectTo: destino, data: { dodo_invitacion_id: invitacion.id } });
    return resultado.error ? resultado.error.message : null;
  } catch {
    return "No se pudo confirmar el envío. Puedes reintentarlo en un minuto.";
  }
}

/** Sin conexión, saturado o caído: la liga sigue sirviendo y basta reintentar. Lo demás es liga vencida o usada. */
export const fallaPasajera = (error: { status?: number }) => !error.status || error.status === 429 || error.status >= 500;
