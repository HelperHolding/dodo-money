import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Aviso } from "@/components/Aviso";
import { BotonEnviar } from "@/components/BotonEnviar";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { EstadoVacio } from "@/components/EstadoVacio";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaTexto, pesos } from "@/lib/formato";
import { BASE } from "@/lib/ruta";
import { UUID } from "@/lib/banca/formulario";
import { leerFiltros, PESTANAS, POR_PAGINA, queryDe, type Filtros } from "@/lib/banca/lista";
import { unicos, type Consulta } from "@/lib/banca/rutas";
import { leerCuentasBanca, pendientesPorCuenta } from "../../datos";
import { confirmarExactas } from "./acciones";
import { leerLista, leerPanel } from "./datos";
import { Lista } from "./Lista";
import { PanelMovimiento } from "./PanelMovimiento";
import styles from "./cuenta.module.css";

const NOMBRE = { pendientes: "Sin categorizar", categorizados: "Categorizados", todos: "Todos" };
const VACIO = {
  pendientes: ["Todo categorizado", "No quedan movimientos por revisar en esta cuenta."],
  categorizados: ["Todavía no hay movimientos categorizados", "Los que emparejes o categorices aparecen aquí."],
  todos: ["Todavía no hay movimientos", "Aparecen al importar un reporte de Banregio."],
};
type Importacion = { id: string; archivo: string; periodo_desde: string; periodo_hasta: string; primera_fecha: string; ultima_fecha: string; nuevos: number; repetidos: number; saldo_final: number };

export default async function CuentaBancaria({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Consulta> }) {
  const [{ id }, consulta] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const q = unicos(consulta), f = leerFiltros(q), mov = q.mov && UUID.test(q.mov) ? q.mov : null;
  const { supabase, perfil } = await obtenerPerfil();
  const edita = perfil.rol === "admin";
  // La lista y el panel solo esperan a la cuenta; lo demás sale al mismo tiempo.
  const buscada = leerCuentasBanca(supabase).then((cs) => cs.find((c) => c.id === id));
  const [cuenta, lista, panel, pendientes, historial] = await Promise.all([
    buscada,
    buscada.then((c) => c ? leerLista(supabase, c, f) : null),
    buscada.then((c) => c && mov ? leerPanel(supabase, c, mov) : null),
    pendientesPorCuenta(supabase, [id]),
    supabase.from("banca_importaciones").select("id,archivo,periodo_desde,periodo_hasta,primera_fecha,ultima_fecha,nuevos,repetidos,saldo_final").eq("cuenta_id", id)
      .order("creado_en", { ascending: false }).returns<Importacion[]>(),
  ]);
  if (!cuenta || !lista) notFound();

  const filtros: Filtros = { ...f, pagina: lista.pagina }, base = `/banca/cuentas/${id}`, filtrada = !!(f.q || f.desde || f.hasta), alReves = !!f.desde && !!f.hasta && f.desde > f.hasta;
  const url = (x: Partial<Filtros> = {}, extra: Record<string, string> = {}) => { const s = queryDe({ ...filtros, ...x }, extra); return s ? `${base}?${s}` : base; };
  const [vacio, detalleVacio] = filtrada ? ["Sin movimientos con estos filtros", "Cambia las fechas o el texto de búsqueda."] : VACIO[f.pestana];

  return <div className={styles.pagina}>
    <EncabezadoPagina titulo={`${cuenta.razon_social} · Banregio ••${cuenta.numero.slice(-4)}`}
      descripcion={cuenta.saldo_final === null ? "Sin saldo reportado" : `Saldo en banco ${pesos(Number(cuenta.saldo_final))}${cuenta.ultima_fecha ? ` al ${fechaTexto(cuenta.ultima_fecha)}` : ""}`}
      info={`RFC ${cuenta.rfc} · cuenta en ${cuenta.moneda}. El saldo es el del último reporte importado, no una consulta en vivo al banco.`}
      acciones={edita && <Link className="boton" href="/banca/importar">Importar Excel</Link>} />
    <Aviso ok={q.ok} error={q.error} />
    {mov && !panel && <p role="alert" className="aviso aviso-error">Ese movimiento no es de esta cuenta.</p>}
    <nav className={`segmentos ${styles.pestanas}`} aria-label="Movimientos">{PESTANAS.map((p) =>
      <Link key={p} href={url({ pestana: p, pagina: 1 })} aria-current={f.pestana === p ? "page" : undefined}>{p === "pendientes" ? `${NOMBRE[p]} · ${pendientes.get(id)}` : NOMBRE[p]}</Link>)}</nav>
    <form className={`barra-filtros ${styles.filtros}`} role="search">
      {f.pestana !== "pendientes" && <input type="hidden" name="pestana" value={f.pestana} />}
      <label className="campo">Desde<input type="date" name="desde" defaultValue={f.desde} /></label>
      <label className="campo">Hasta<input type="date" name="hasta" defaultValue={f.hasta} /></label>
      <label className="campo">Buscar<input type="search" name="q" defaultValue={f.q} placeholder="Descripción o referencia" maxLength={100} /></label>
      <button className="boton boton-secundario">Filtrar</button>
      {filtrada && <Link href={url({ desde: "", hasta: "", q: "", pagina: 1 })}>Quitar filtros</Link>}
    </form>
    {alReves && <p role="alert" className="aviso aviso-error">La fecha inicial debe ser anterior a la final.</p>}
    {/* Con una búsqueda activa se confirmarían coincidencias que no están a la vista. */}
    {edita && !f.q && lista.exactas > 0 && lista.rango && <form action={confirmarExactas}>
      <input type="hidden" name="cuenta" value={id} /><input type="hidden" name="volver" value={queryDe(filtros)} />
      <input type="hidden" name="rango_desde" value={lista.rango.desde} /><input type="hidden" name="rango_hasta" value={lista.rango.hasta} />
      <BotonEnviar className="boton boton-secundario" pendiente="Confirmando…">{`Confirmar ${lista.exactas} ${lista.exactas === 1 ? "exacta" : "exactas"}`}</BotonEnviar>
    </form>}
    <div className={styles.columnas} data-panel={panel ? "si" : undefined}>
      <div className={styles.movimientosCuenta}>
        {lista.filas.length > 0 ? <Lista filas={lista.filas} elegido={mov} enlace={(m) => url({}, { mov: m })} /> : !alReves && <EstadoVacio icono={f.pestana === "pendientes" && !filtrada ? "ok" : "bandeja"} titulo={vacio} descripcion={detalleVacio} />}
        {lista.total > POR_PAGINA && <nav className="acciones" aria-label="Páginas">
          {lista.pagina > 1 && <Link href={url({ pagina: lista.pagina - 1 })}>← Anterior</Link>}
          <span>{`Página ${lista.pagina} de ${Math.ceil(lista.total / POR_PAGINA)}`}</span>
          {lista.pagina * POR_PAGINA < lista.total && <Link href={url({ pagina: lista.pagina + 1 })}>Siguiente →</Link>}
        </nav>}
      </div>
      {panel && <PanelMovimiento key={mov} datos={panel} cuentaId={id} edita={edita} cerrar={url()} volver={queryDe(filtros)} solicitud={randomUUID()} />}
    </div>
    <details className={styles.historial}><summary>Historial de importaciones</summary>
      {historial.error ? <p role="alert" className="aviso aviso-error">No se pudo consultar el historial de importaciones. Recarga la página.</p>
        : !historial.data?.length ? <p>Todavía no hay reportes importados.</p>
        : <ul className={styles.movimientos}>{historial.data.map((i) => <li key={i.id}>
          <span className={styles.texto}>{i.archivo}<small>{`Periodo ${fechaTexto(i.periodo_desde)} a ${fechaTexto(i.periodo_hasta)} · movimientos del ${fechaTexto(i.primera_fecha)} al ${fechaTexto(i.ultima_fecha)}`}</small>
            <small>{`${i.nuevos} nuevos, ${i.repetidos} repetidos · saldo final ${pesos(Number(i.saldo_final))}`}</small></span>
          <a href={`${BASE}/banca/importaciones/${i.id}/archivo`}>Descargar Excel</a></li>)}</ul>}
    </details>
  </div>;
}
