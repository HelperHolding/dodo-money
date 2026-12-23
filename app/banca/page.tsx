import Link from "next/link";
import { redirect } from "next/navigation";
import { Aviso } from "@/components/Aviso";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Icono } from "@/components/Icono";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaTexto, hoyCalendarioMX, pesos } from "@/lib/formato";
import { resumenBancos, type ResumenEfectivo } from "@/lib/banca/efectivo";
import { UUID } from "@/lib/banca/formulario";
import { leerFiltros, queryDe } from "@/lib/banca/lista";
import { esVistaAnterior, rutaAnterior, unicos, type Consulta } from "@/lib/banca/rutas";
import { leerRazonesSociales } from "@/lib/compras/razonesSociales";
import { leerCuentasBanca, leerEfectivo, pendientesPorCuenta } from "./datos";
import { leerFinancierosRappi } from "./rappi/datos";
import { FormularioFinRappi } from "./rappi/Formulario";
import { HistorialFinRappi } from "./rappi/Historial";
import { PanelFinancieroRappi } from "./rappi/Panel";
import styles from "./banca.module.css";

type Perfil = Awaited<ReturnType<typeof obtenerPerfil>>;
type Fuente = { id: string; nombre: string; descripcion: string; estado: string; columnas: readonly string[] };
const FUENTES: readonly Fuente[] = [
  { id: "rappi", nombre: "Rappi", descripcion: "Ventas, descuentos, comisiones y depósitos de Rappi.", estado: "Con reportes en Excel", columnas: [] },
  { id: "netpay", nombre: "NetPay", descripcion: "Cobros con tarjeta, devoluciones y liquidaciones.", estado: "Pendiente de reportes", columnas: ["Fecha de operación", "Razón social", "Sucursal", "Referencia / lote", "Cobros", "Devoluciones", "Comisiones", "Neto a recibir", "Depósito / estado"] },
  { id: "dlocal", nombre: "dLocal", descripcion: "Cobros, ajustes, comisiones y liquidaciones de dLocal.", estado: "Pendiente de reportes", columnas: ["Fecha de operación", "Razón social", "Sucursal", "Referencia", "Cobros", "Ajustes", "Comisiones", "Neto a recibir", "Depósito / estado"] },
];

export default async function PaginaBanca({ searchParams }: { searchParams: Promise<Consulta> }) {
  const q = unicos(await searchParams), { supabase, perfil } = await obtenerPerfil(), edita = perfil.rol === "admin";
  const fuente = FUENTES.find((f) => f.id === q.vista);
  if (fuente) return <div className={styles.pagina}>
    <EncabezadoPagina titulo={fuente.nombre} descripcion={fuente.descripcion} acciones={<Link className="boton boton-secundario" href="/banca">← Banca</Link>} />
    {fuente.id === "rappi" ? await vistaRappi(supabase, edita, q) : <SinReportes fuente={fuente} />}
  </div>;

  const [cuentas, reporte] = await Promise.all([leerCuentasBanca(supabase),
    esVistaAnterior(q.vista) && q.importacion && UUID.test(q.importacion) ? supabase.from("banca_importaciones").select("cuenta_id").eq("id", q.importacion).maybeSingle<{ cuenta_id: string }>() : null]);
  if (reporte?.error) throw Error("No se pudo consultar el reporte solicitado.");
  const destino = rutaAnterior(q, cuentas, reporte?.data?.cuenta_id ?? null);
  if (destino) redirect(destino);
  // El periodo con el que se llega (p. ej. desde Flujo) sigue en cada cuenta.
  const f = leerFiltros(q), periodo = queryDe(leerFiltros({ desde: f.desde, hasta: f.hasta }));
  const [pendientes, efectivo] = await Promise.all([pendientesPorCuenta(supabase, cuentas.map((c) => c.id)), leerEfectivo(supabase)]);
  const bancos = resumenBancos(cuentas);

  return <div className={styles.pagina}>
    <EncabezadoPagina titulo="Banca" info="Cuentas con sus movimientos por categorizar, efectivo de las sucursales y plataformas por liquidar. El saldo del banco es el del último reporte importado, no una consulta en vivo; el efectivo es el que lleva la app en este momento."
      acciones={<><Link className="boton boton-secundario" href="/compras/pagos"><Icono nombre="calendario" />Calendario de pagos</Link>{edita && cuentas.length > 0 && <Link className="boton" href="/banca/importar">Importar Excel</Link>}</>} />
    <Aviso ok={q.ok} error={q.error} />
    {(bancos.cuentas > 0 || efectivo) && <section aria-label="Resumen de saldos" className={styles.tarjetas}>
      {bancos.cuentas > 0 && <div className={styles.indicador}><h2>En Banregio</h2><strong>{pesos(bancos.total)}</strong>
        <p>{fechaBancos(bancos)}{bancos.sinSaldo > 0 && ` · ${bancos.sinSaldo} sin saldo reportado`}</p></div>}
      {efectivo && <div className={styles.indicador}><h2>En efectivo</h2><strong>{pesos(efectivo.total)}</strong>
        <p>{`Hoy · bóvedas ${pesos(efectivo.boveda)} · cajas chicas ${pesos(efectivo.cajaChica)}`}</p></div>}
    </section>}
    {cuentas.length > 0 ? <section aria-label="Cuentas bancarias" className={styles.tarjetas}>{cuentas.map((c) => {
      const n = pendientes.get(c.id);
      return <Link key={c.id} className={styles.fuente} href={`/banca/cuentas/${c.id}${periodo ? `?${periodo}` : ""}`}>
        <div className={styles.tituloFuente}><Icono nombre="banco" /><h2>{c.razon_social}</h2><Icono nombre="derecha" /></div>
        <span>{`Banregio ••${c.numero.slice(-4)}`}</span>
        <p>{c.saldo_final === null ? "Sin saldo reportado" : <><strong className={styles.saldo}>{pesos(Number(c.saldo_final))}</strong>{c.ultima_fecha && ` al ${fechaTexto(c.ultima_fecha)}`}</>}</p>
        <span className="insignia" data-tono={n === 0 ? "exito" : "aviso"}>{n === 0 ? "Todo categorizado" : `${n} sin categorizar`}</span>
      </Link>;
    })}</section>
      : <EstadoVacio icono="banco" titulo={edita ? "Importa tu primer reporte" : "Todavía no hay cuentas"} descripcion={edita ? "Sube el Excel de Banregio para dar de alta la cuenta y ver sus movimientos." : "Aparecen cuando administración importa el primer reporte de Banregio."}
        accion={edita && <Link className="boton" href="/banca/importar">Importar Excel</Link>} />}
    <SeccionEfectivo efectivo={efectivo} />
    <section aria-labelledby="plataformas"><h2 id="plataformas" className={styles.subtitulo}>Plataformas por liquidar</h2>
      <div className={styles.tarjetas}>{FUENTES.map((f) => <Link key={f.id} className={styles.fuente} href={`/banca?vista=${f.id}`}>
        <div className={styles.tituloFuente}><Icono nombre="cartera" /><h3>{f.nombre}</h3><Icono nombre="derecha" /></div>
        <p>{f.descripcion}</p><span className="insignia">{f.estado}</span>
      </Link>)}</div></section>
  </div>;
}

function fechaBancos({ desde, hasta }: { desde: string | null; hasta: string | null }) {
  if (!desde || !hasta) return "Según el último reporte";
  return desde === hasta ? `Al ${fechaTexto(hasta)}` : `Reportes del ${fechaTexto(desde)} al ${fechaTexto(hasta)}`;
}

function SeccionEfectivo({ efectivo }: { efectivo: ResumenEfectivo | null }) {
  return <section aria-labelledby="efectivo"><h2 id="efectivo" className={styles.subtitulo}>Efectivo</h2>
    {!efectivo ? <p role="alert" className="aviso aviso-error">No se pudieron consultar los saldos de efectivo. Recarga la página.</p> : <>
      {efectivo.filas.length > 0 ? <div className={styles.tarjetas}>{efectivo.filas.map((s) => <article key={s.id} className={styles.panel}>
        <div className={styles.tituloFuente}><Icono nombre="billete" /><h3>{s.nombre}</h3></div>
        <strong className={styles.saldo}>{pesos(s.total)}</strong>
        <dl className={styles.desglose}><div><dt>Bóveda</dt><dd>{pesos(s.boveda)}</dd></div><div><dt>Caja chica</dt><dd>{pesos(s.cajaChica)}</dd></div></dl>
      </article>)}</div> : <p className={styles.aclaracion}>Ninguna sucursal tiene efectivo registrado.</p>}
      <p className={styles.aclaracion}>{efectivo.filas.length > 0 && efectivo.sinEfectivo.length > 0 && `Sin efectivo registrado: ${efectivo.sinEfectivo.join(", ")}. `}
        No incluye la morralla ni lo que ya salió de bóveda y falta recibir. <Link href="/efectivo">Ver efectivo en camino</Link></p>
    </>}
  </section>;
}

async function vistaRappi(db: Perfil["supabase"], edita: boolean, q: Record<string, string | undefined>) {
  const f = leerFiltros(q), hoy = hoyCalendarioMX(), desde = f.desde || `${hoy.slice(0, 7)}-01`, hasta = f.hasta || hoy;
  const [financieros, empresas, sucursales] = await Promise.all([leerFinancierosRappi(db), edita ? leerRazonesSociales(db) : [],
    db.from("sucursales").select("id,nombre").order("nombre").returns<{ id: string; nombre: string }[]>()]);
  if (sucursales.error) throw Error("No se pudieron consultar las sucursales.");
  return <>
    <form className={styles.filtros}><input type="hidden" name="vista" value="rappi" />
      <label>Desde<input type="date" name="desde" required defaultValue={desde} /></label><label>Hasta<input type="date" name="hasta" required defaultValue={hasta} /></label><button className="boton">Filtrar</button></form>
    {desde > hasta ? <p role="alert" className="aviso aviso-error">La fecha inicial debe ser anterior a la final.</p> : <PanelFinancieroRappi reportes={financieros} desde={desde} hasta={hasta} />}
    {edita && <FormularioFinRappi empresas={empresas.filter((e) => e.activa)} sucursales={sucursales.data ?? []} />}
    <HistorialFinRappi db={db} />
  </>;
}

function SinReportes({ fuente }: { fuente: Fuente }) {
  return <section className={styles.panel}>
    <EstadoVacio titulo={`Todavía no hay movimientos de ${fuente.nombre}`} descripcion="La importación se habilitará cuando validemos el formato del reporte. No hay conexión automática activa." />
    <details className={styles.detalle}><summary>Qué necesitamos para continuar</summary>
      <p>{`Reporte de liquidaciones de ${fuente.nombre}, con referencias, importes brutos, descuentos, comisiones, neto y fechas de depósito. Confirmaremos las columnas con el archivo real.`}</p>
      <p>{`Datos previstos: ${fuente.columnas.join(", ")}.`}</p></details>
  </section>;
}
