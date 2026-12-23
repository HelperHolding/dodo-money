import Link from "next/link";
import { redirect } from "next/navigation";
import { Aviso } from "@/components/Aviso";
import { BotonEnviar } from "@/components/BotonEnviar";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaMX, fechaTexto, hora } from "@/lib/formato";
import { NOMBRE_ROL } from "@/lib/roles";
import type { Rol } from "@/lib/tipos";
import { guardarDestinatario } from "./acciones";

type Destinatario = { id: string; perfil_id: string | null; responsable_id: string | null; correo: string | null; activo: boolean; gerente: boolean; silenciado: boolean };
type Envio = { destinatario_id: string; fecha: string; estado: "enviando" | "enviado" | "fallido" | "vacio"; tomado_en: string; error: string | null };
const ENVIO: Record<Envio["estado"], string> = { enviado: "Enviado", fallido: "Falló", enviando: "Sin confirmar", vacio: "Sin pendientes, no se mandó" };

/** Quién recibe el resumen de las 7:30 (HD-26). Solo admin. */
export default async function ResumenDiario({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const p = await searchParams;
  const { supabase, perfil } = await obtenerPerfil();
  if (perfil.rol !== "admin") redirect("/tareas");
  const [dest, env, usuarios, externos] = await Promise.all([
    supabase.from("resumen_diario_destinatarios").select("id, perfil_id, responsable_id, correo, activo, gerente, silenciado").returns<Destinatario[]>(),
    supabase.from("resumen_diario_envios").select("destinatario_id, fecha, estado, tomado_en, error").order("fecha", { ascending: false }).limit(500).returns<Envio[]>(),
    supabase.from("perfiles").select("id, nombre, rol").eq("activo", true).order("nombre").returns<{ id: string; nombre: string | null; rol: Rol }[]>(),
    supabase.from("apertura_responsables").select("id, nombre").eq("activo", true).is("perfil_id", null).order("nombre").returns<{ id: string; nombre: string }[]>(),
  ]);
  if (dest.error || env.error || usuarios.error || externos.error)
    return <p className="aviso aviso-error">No se pudo consultar el resumen diario. Revisa que la migración 20261223180000_resumen_diario esté aplicada.</p>;
  const personas = [
    ...usuarios.data.map((u) => ({ clave: "perfil", id: u.id, nombre: u.nombre ?? "Usuario sin nombre", detalle: NOMBRE_ROL[u.rol] ?? u.rol, gerente: u.rol === "admin" || u.rol === "corporativo", d: dest.data.find((d) => d.perfil_id === u.id) })),
    ...externos.data.map((r) => ({ clave: "responsable", id: r.id, nombre: r.nombre, detalle: "Externo, sin usuario", gerente: false, d: dest.data.find((d) => d.responsable_id === r.id) })),
  ].sort((a, b) => Number(!!b.d?.activo) - Number(!!a.d?.activo) || a.nombre.localeCompare(b.nombre, "es-MX"));
  const activos = personas.filter((x) => x.d?.activo && !x.d.silenciado).length;
  return <>
    <EncabezadoPagina titulo="Resumen diario por correo"
      info="Cada mañana a las 7:30 le llega a cada persona lo de hoy, lo de los próximos 2 días y lo vencido. Si no tiene pendientes, no se le manda nada."
      acciones={<Link className="boton boton-secundario" href="/tareas/tablero">Volver al tablero</Link>} />
    <Aviso ok={p.ok} error={p.error} />
    <p>{activos === 0 ? "Nadie lo recibe todavía." : activos === 1 ? "1 persona lo recibe." : `${activos} personas lo reciben.`}</p>
    <div className="tarjetas">
      {personas.map((x) => {
        const ultimo = env.data.find((e) => e.destinatario_id === x.d?.id);
        return (
          <article className="tarjeta" key={x.id} data-alerta={ultimo?.estado === "fallido" || undefined}>
            <div className="tarjeta-encabezado"><h2>{x.nombre}</h2>
              <span className="insignia" data-tono={x.d?.activo && !x.d.silenciado ? "info" : undefined}>{x.d?.activo ? (x.d.silenciado ? "Lo apagó la persona" : "Lo recibe") : "Apagado"}</span></div>
            <p>{x.detalle}</p>
            {ultimo && <p className="saldo-nota">Último: {fechaTexto(ultimo.fecha)} · {ENVIO[ultimo.estado]} ({fechaTexto(fechaMX(ultimo.tomado_en))}, {hora(ultimo.tomado_en)}){ultimo.estado === "fallido" && ultimo.error ? `: ${ultimo.error}` : ""}</p>}
            <form action={guardarDestinatario} className="formulario">
              <input type="hidden" name={`${x.clave}_id`} value={x.id} />
              {x.clave === "responsable" && <div className="campo"><label htmlFor={`correo-${x.id}`}>Correo</label><input id={`correo-${x.id}`} name="correo" type="email" maxLength={254} defaultValue={x.d?.correo ?? ""} /><small>Su correo va sin enlaces, porque no puede entrar a Dodo MX.</small></div>}
              <label><input type="checkbox" name="activo" value="1" defaultChecked={x.d?.activo ?? false} /> Recibe el resumen</label>
              {x.gerente && <label><input type="checkbox" name="gerente" value="1" defaultChecked={x.d?.gerente ?? false} /> Incluir la vista de gerente (todas las aperturas)</label>}
              <div className="acciones"><BotonEnviar>Guardar</BotonEnviar><Link className="boton boton-secundario" href={`/tareas/resumen/vista?${x.clave}=${x.id}`}>Ver su correo de hoy</Link></div>
            </form>
          </article>
        );
      })}
    </div>
  </>;
}
