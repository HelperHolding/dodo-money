import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BASE } from "@/lib/ruta";
import { esTipoLiga } from "@/lib/invitaciones";
import { Aviso } from "@/components/Aviso";
import { BotonEnviar } from "@/components/BotonEnviar";
import { confirmarLiga } from "./acciones";

export const dynamic = "force-dynamic";
// El token va en la URL: no se manda a otros sitios. «same-origin» y no «no-referrer», que dejaría el formulario sin origen.
export const metadata: Metadata = { title: "Crea tu contraseña", referrer: "same-origin", robots: { index: false, follow: false } };

/** Destino del correo de invitación. Abrir la página no gasta la liga (los antivirus de correo la abren antes): la gasta el botón. */
export default async function ConfirmarLiga({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token_hash: hash, type: tipo, aviso } = await searchParams;
  if (typeof hash !== "string" || !hash || !esTipoLiga(tipo)) redirect("/invitacion?error=enlace");
  return <main className="login"><div className="seccion invitacion">
    <img src={`${BASE}/logo-dodo.png`} alt="Dodo MX" width={60} height={60} />
    <h1>Bienvenido a Dodo MX</h1>
    <Aviso error={aviso === "reintenta" ? "No pudimos abrir tu invitación por un problema de conexión. Intenta otra vez." : undefined} />
    <form action={confirmarLiga}>
      <p>Para entrar solo falta que elijas tu contraseña.</p>
      <input type="hidden" name="token_hash" value={hash} />
      <input type="hidden" name="type" value={tipo} />
      <BotonEnviar pendiente="Abriendo…">Crear mi contraseña</BotonEnviar>
    </form>
  </div></main>;
}
