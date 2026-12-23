import Link from "next/link";
import { notFound } from "next/navigation";
import { Aviso } from "@/components/Aviso";
import { BotonEnviar } from "@/components/BotonEnviar";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { EstadoVacio } from "@/components/EstadoVacio";
import { moverTarea } from "@/app/tareas/acciones";
import { leerPersonas, leerTareas } from "@/app/tareas/datos";
import { esMes } from "@/lib/aperturasCalendario";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaTexto, hoyCalendarioMX } from "@/lib/formato";
import { VISTAS_PROYECTO, avance, faltanPara, leerVistaProyecto, porResponsable, type VistaProyecto } from "@/lib/proyectos";
import { ESTADOS, REPITE, abierta, avisoApertura, clave, ordenPendientes, siguientes, vencida, type EstadoTarea, type Quien, type Tarea } from "@/lib/tareas";
import { archivarProyectoInterno } from "../acciones";
import { CalendarioProyecto } from "../CalendarioProyecto";
import { leerAperturas, leerProyectos } from "../datos";
import { FormularioProyecto } from "../FormularioProyecto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PASO: Partial<Record<EstadoTarea, string>> = { en_revision: "Terminé: a revisión", hecho: "Aprobar" };

/** Un renglón del checklist: qué, quién, cuándo y el botón para avanzarla sin salir del proyecto. */
function Renglon({ t, hoy, quien, volverA }: { t: Tarea; hoy: string; quien: Quien; volverA: string }) {
  // Terminar es el paso que importa aquí; empezar, regresar y cancelar se hacen desde la tarea.
  const paso = siguientes(t, quien).find((a) => PASO[a]), aviso = avisoApertura(t);
  return <li data-hecha={t.estado === "hecho" || undefined} data-vencida={vencida(t, hoy) || undefined}>
    <div>
      <Link href={`/tareas/${t.numero}`}>{t.titulo}</Link>
      <p className="tarea-datos"><span>{clave(t.numero)}</span><span>{t.asignado}</span><span>{ESTADOS[t.estado]}</span>
        <span>{t.vence ? <>{vencida(t, hoy) ? "Venció" : "Vence"} {fechaTexto(t.vence)}</> : "Sin fecha"}</span>{t.repite && <span>{REPITE[t.repite]}</span>}
        {t.depende_apertura && !aviso && <span>Para {t.depende_apertura}</span>}</p>
      {aviso && <span className="insignia" data-tono="aviso">{aviso}</span>}
    </div>
    {paso && <form action={moverTarea}><input type="hidden" name="numero" value={t.numero} /><input type="hidden" name="revision" value={t.revision} /><input type="hidden" name="estado" value={paso} /><input type="hidden" name="volver_a" value={volverA} />
      <BotonEnviar className="boton boton-secundario">{PASO[paso]}</BotonEnviar></form>}
  </li>;
}

export default async function DetalleProyecto({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ vista?: string; mes?: string; ok?: string; error?: string }> }) {
  const [{ id }, q] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const { supabase, perfil } = await obtenerPerfil();
  const admin = perfil.rol === "admin", hoy = hoyCalendarioMX(), vista = leerVistaProyecto(q.vista), base = `/proyectos/${id}`;
  let p, tareas, personas, aperturas;
  try {
    [[p], tareas, personas, aperturas] = await Promise.all([leerProyectos(supabase, id), leerTareas(supabase, { proyecto: id }),
      admin ? leerPersonas(supabase, null) : Promise.resolve([]), admin ? leerAperturas(supabase) : Promise.resolve([])]);
  } catch { return <p className="aviso aviso-error">No se pudo consultar el proyecto. Vuelve a intentar en un momento.</p>; }
  if (!p) notFound();
  const quien: Quien = { id: perfil.id, rol: perfil.rol, sucursal_id: perfil.sucursal_id };
  const abiertas = ordenPendientes(tareas.filter((t) => abierta(t.estado)), hoy), hechas = tareas.filter((t) => t.estado === "hecho"), a = avance(p);
  const renglon = (t: Tarea) => <Renglon key={t.id} t={t} hoy={hoy} quien={quien} volverA={`${base}?vista=${vista}`} />;
  return <>
    <EncabezadoPagina titulo={p.nombre} descripcion={<>Responsable: {p.responsable}{p.archivado && " · Archivado"}</>}
      acciones={admin && !p.archivado ? <Link className="boton" href={`/tareas/nueva?proyecto=${id}`}>Nueva tarea</Link> : undefined} />
    <Aviso ok={q.ok} error={q.error} />
    {p.descripcion && <p className="texto-saltos">{p.descripcion}</p>}
    {!admin && perfil.rol !== "corporativo" && <p className="aviso">Ves solo las tareas de este proyecto en las que participas.</p>}
    <section className="seccion proyecto-resumen">
      <div className="ap-avance">
        <div className="ap-avance-cabeza"><b className="ap-avance-pct">{a === null ? "—" : `${a} %`}</b><span>{p.total ? `${p.hechas} de ${p.total} tareas hechas` : "sin tareas"}{p.vencidas > 0 && ` · ${p.vencidas} ${p.vencidas === 1 ? "vencida" : "vencidas"}`}</span></div>
        <div className="ap-avance-pista" role="progressbar" aria-label="Avance del proyecto" aria-valuemin={0} aria-valuemax={100} aria-valuenow={a ?? undefined}><i style={{ width: `${a ?? 0}%` }} /></div>
      </div>
      {p.aperturas.length > 0 && <div><h2>Aperturas de las que depende</h2><ul className="proyecto-ligadas">{p.aperturas.map((x) =>
        <li key={x.id}>{admin || perfil.rol === "corporativo" ? <Link href={`/aperturas/${x.id}`}>{x.nombre}</Link> : x.nombre} · {fechaTexto(x.desde)} · <strong>{faltanPara(x.desde, hoy)}</strong></li>)}</ul></div>}
    </section>
    <nav className="accesos" aria-label="Vista">{(Object.keys(VISTAS_PROYECTO) as VistaProyecto[]).map((k) =>
      <Link key={k} href={k === "checklist" ? base : `${base}?vista=${k}`} aria-current={vista === k ? "page" : undefined}>{VISTAS_PROYECTO[k]}</Link>)}</nav>
    {tareas.length === 0 ? <EstadoVacio titulo="Este proyecto todavía no tiene tareas" descripcion={admin ? "Agrégalas con «Nueva tarea», o abre una tarea que ya exista y elige este proyecto en «Editar»." : undefined} />
      : vista === "calendario" ? <CalendarioProyecto tareas={tareas} aperturas={p.aperturas} mes={esMes(q.mes) ? q.mes : hoy.slice(0, 7)} hoy={hoy} base={base} />
      : vista === "responsables" ? porResponsable(tareas, hoy).map((g) => <section className="seccion" key={g.id}>
          <h2>{g.nombre} {g.vencidas > 0 && <span className="insignia" data-tono="peligro">{g.vencidas} {g.vencidas === 1 ? "vencida" : "vencidas"}</span>}</h2>
          <p>{g.abiertas.length} {g.abiertas.length === 1 ? "pendiente" : "pendientes"} · {g.hechas} {g.hechas === 1 ? "hecha" : "hechas"}</p>
          <ul className="proyecto-lista">{ordenPendientes(g.abiertas, hoy).map(renglon)}</ul></section>)
      : <section className="seccion"><h2>Pendientes ({abiertas.length})</h2>
          {abiertas.length ? <ul className="proyecto-lista">{abiertas.map(renglon)}</ul> : <p>No hay tareas pendientes.</p>}
          {hechas.length > 0 && <details><summary>Hechas ({hechas.length})</summary><ul className="proyecto-lista">{hechas.map(renglon)}</ul></details>}</section>}
    {admin && <details className="seccion"><summary>{p.archivado ? "Proyecto archivado" : "Editar proyecto"}</summary>
      {!p.archivado && <FormularioProyecto p={p} personas={personas} aperturas={aperturas} />}
      <form action={archivarProyectoInterno} className="formulario"><input type="hidden" name="id" value={id} /><input type="hidden" name="revision" value={p.revision} /><input type="hidden" name="archivado" value={p.archivado ? "0" : "1"} />
        <p>{p.archivado ? "Reactívalo para volver a agregarle tareas." : "Al archivarlo sale de la portada. No se borra nada, y necesita no tener tareas abiertas."}</p>
        <BotonEnviar className="boton boton-secundario">{p.archivado ? "Reactivar proyecto" : "Archivar proyecto"}</BotonEnviar></form>
    </details>}
  </>;
}
