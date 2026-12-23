import Link from "next/link";
import { redirect } from "next/navigation";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { obtenerPerfil } from "@/lib/contexto";
import { hoyCalendarioMX } from "@/lib/formato";
import { armarResumenDiario, type DatosResumen } from "@/lib/resumenDiario";
import { BASE } from "@/lib/ruta";
import { crearClienteAdmin, urlInvitacion } from "@/lib/supabase/admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El correo de hoy de una persona, tal como saldría. No manda nada. Solo admin. */
export default async function VistaResumen({ searchParams }: { searchParams: Promise<{ perfil?: string; responsable?: string }> }) {
  const p = await searchParams;
  const { perfil } = await obtenerPerfil();
  if (perfil.rol !== "admin") redirect("/tareas");
  const id = p.perfil ?? p.responsable ?? "";
  if (!UUID.test(id)) redirect("/tareas/resumen");
  const hoy = hoyCalendarioMX();
  const { data, error } = await crearClienteAdmin().rpc("resumen_diario_datos", { p_fecha: hoy, p_perfil: p.perfil ? id : null, p_responsable: p.perfil ? null : id });
  const datos = data as DatosResumen | null, persona = datos?.personas[0];
  const correo = datos && persona ? armarResumenDiario(datos, persona, hoy, new URL(urlInvitacion()).origin + BASE) : null;
  return <>
    <EncabezadoPagina titulo={persona ? `Correo de ${persona.nombre}` : "Vista previa"} descripcion="Así saldría hoy. Esta pantalla no manda nada."
      acciones={<Link className="boton boton-secundario" href="/tareas/resumen">Volver</Link>} />
    {error || !persona ? <p className="aviso aviso-error">No se pudo armar la vista previa.</p>
      : !correo ? <p className="vacio">Hoy no tiene pendientes: no se le mandaría correo.</p>
      : <section className="seccion"><p><strong>Asunto:</strong> {correo.asunto}</p><p><strong>Para:</strong> {persona.para ?? "Falta su correo"}</p>
        <iframe title="Vista previa del correo" sandbox="allow-popups" srcDoc={correo.html} style={{ width: "100%", height: "70vh", border: "1px solid var(--linea)", background: "#fff" }} /></section>}
  </>;
}
