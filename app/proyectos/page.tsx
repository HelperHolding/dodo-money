import Link from "next/link";
import { Aviso } from "@/components/Aviso";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { EstadoVacio } from "@/components/EstadoVacio";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaTexto, hoyCalendarioMX } from "@/lib/formato";
import { avance, faltanPara, type ProyectoInterno } from "@/lib/proyectos";
import { leerProyectos } from "./datos";

/** Portada de proyectos internos: una tarjeta por proyecto con su avance, vencidas y próxima fecha. */
export default async function Proyectos({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const avisos = await searchParams;
  const { supabase, perfil } = await obtenerPerfil();
  const admin = perfil.rol === "admin", todos = admin || perfil.rol === "corporativo", hoy = hoyCalendarioMX();
  const encabezado = <EncabezadoPagina titulo="Proyectos internos" info={todos ? "Proyectos de área, como RH o Marketing. Cada uno junta sus tareas y puede depender de una apertura." : "Los proyectos donde participas. El avance cuenta solo las tareas que puedes ver."}
    acciones={admin ? <Link className="boton" href="/proyectos/nuevo">Nuevo proyecto</Link> : undefined} />;
  let proyectos: ProyectoInterno[];
  try { proyectos = await leerProyectos(supabase); }
  catch { return <>{encabezado}<p className="aviso aviso-error">No se pudieron consultar los proyectos. Revisa que la migración 20261223200000_proyectos_internos esté aplicada y vuelve a intentar.</p></>; }
  const activos = proyectos.filter((p) => !p.archivado), archivados = proyectos.filter((p) => p.archivado);
  return <>{encabezado}<Aviso {...avisos} />
    {activos.length === 0
      ? <EstadoVacio titulo="Sin proyectos internos" descripcion={admin ? "Crea el primero, por ejemplo RH, y agrégale sus tareas." : "Cuando te asignen una tarea de un proyecto aparecerá aquí."} />
      : <div className="ap-portada">{activos.map((p) => {
        const a = avance(p), apertura = p.aperturas.find((x) => x.desde >= hoy);
        return <Link key={p.id} href={`/proyectos/${p.id}`} className="ap-tarjeta ap-tarjeta-akton">
          <strong className="proyecto-nombre">{p.nombre}</strong>
          <small className="ap-tarjeta-dato">{p.responsable}</small>
          <div className="ap-avance">
            <div className="ap-avance-cabeza"><b className="ap-avance-pct">{a === null ? "—" : `${a} %`}</b><span>{p.total ? `${p.hechas} de ${p.total} hechas` : "sin tareas"}</span></div>
            <div className="ap-avance-pista" role="progressbar" aria-label={`Avance de ${p.nombre}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={a ?? undefined}><i style={{ width: `${a ?? 0}%` }} /></div>
          </div>
          {p.vencidas > 0 && <span className="insignia" data-tono="peligro">{p.vencidas} {p.vencidas === 1 ? "vencida" : "vencidas"}</span>}
          <span className="ap-tarjeta-linea">{p.proxima ? `Próxima fecha: ${fechaTexto(p.proxima)}` : "Sin próxima fecha"}</span>
          {apertura && <span className="ap-tarjeta-linea">{apertura.nombre}: {faltanPara(apertura.desde, hoy).toLowerCase()}</span>}
        </Link>;
      })}</div>}
    {archivados.length > 0 && <details className="seccion"><summary>Archivados ({archivados.length})</summary><ul>{archivados.map((p) => <li key={p.id}><Link href={`/proyectos/${p.id}`}>{p.nombre}</Link> · {p.responsable}</li>)}</ul></details>}
  </>;
}
