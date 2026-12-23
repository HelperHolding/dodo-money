import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { Aviso } from "@/components/Aviso";
import { BotonEnviar } from "@/components/BotonEnviar";
import { MIN_CARACTERES } from "@/lib/contrasena";
import { obtenerPerfil } from "@/lib/contexto";
import { cambiarContrasena } from "./actions";
import { silenciarResumen } from "@/app/tareas/resumen/acciones";

export default async function PaginaCuenta({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { ok, error } = await searchParams;
  const { supabase, user, perfil } = await obtenerPerfil({ permitirCambioPendiente: true });
  // Solo quien lo tiene activado por un admin ve el interruptor; si la consulta falla, la página sigue.
  const { data: resumen } = perfil.debe_cambiar_contrasena ? { data: null }
    : await supabase.from("resumen_diario_destinatarios").select("silenciado").eq("perfil_id", perfil.id).eq("activo", true).maybeSingle<{ silenciado: boolean }>();
  return (
    <>
      <EncabezadoPagina titulo={<>{perfil.debe_cambiar_contrasena ? "Cambia tu contraseña" : "Mi contraseña"}</>} descripcion={<>{perfil.debe_cambiar_contrasena
            ? "Entraste con una contraseña temporal. Elige una nueva para empezar a usar la app; solo tú la vas a conocer."
            : `Cambia la contraseña con la que entras (${user.email}).`}</>} />
      <Aviso ok={ok} error={error} />
      <form action={cambiarContrasena} className="seccion formulario formulario-corto">
        <div className="campo">
          <label htmlFor="actual">{perfil.debe_cambiar_contrasena ? "Contraseña temporal" : "Contraseña actual"}</label>
          <input id="actual" name="actual" type="password" autoComplete="current-password" required />
        </div>
        <div className="campo">
          <label htmlFor="nueva">Contraseña nueva</label>
          <input id="nueva" name="nueva" type="password" autoComplete="new-password" minLength={MIN_CARACTERES} required />
          <small>Al menos {MIN_CARACTERES} caracteres. No la compartas con nadie.</small>
        </div>
        <div className="campo">
          <label htmlFor="confirmar">Escríbela otra vez</label>
          <input id="confirmar" name="confirmar" type="password" autoComplete="new-password" minLength={MIN_CARACTERES} required />
        </div>
        <BotonEnviar pendiente="Cambiando…">Cambiar contraseña</BotonEnviar>
      </form>
      {resumen && <section className="seccion"><h2>Resumen diario por correo</h2>
        <p>{resumen.silenciado ? "Lo tienes apagado." : `Te llega cada mañana a las 7:30 a ${user.email}, si tienes pendientes.`}</p>
        <form action={silenciarResumen}><input type="hidden" name="silenciado" value={resumen.silenciado ? "0" : "1"} />
          <BotonEnviar className="boton boton-secundario">{resumen.silenciado ? "Volver a recibirlo" : "Dejar de recibirlo"}</BotonEnviar></form></section>}
    </>
  );
}
