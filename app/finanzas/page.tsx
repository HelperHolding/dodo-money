import { BASE } from "@/lib/ruta";
import { ConInfo } from "@/components/ConInfo";
import Link from "next/link";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaTexto, hoyMX } from "@/lib/formato";
import { elegirPeriodo, etiquetaSemana, paramsPeriodo, semanasDesde } from "@/lib/finanzas/periodo";
import { INICIO_FECHA, INICIO_PL } from "@/lib/finanzas/pl";
import { comparativoPL, plAsesores, plConHistoria } from "./datos";
import { TablaAsesores } from "./TablaAsesores";
import { TablaComparativo } from "./TablaComparativo";
import TablaCuentas from "./TablaCuentas";
import { cuentasPL } from "./cuentasDatos";
import { ListaAjustes } from "./ListaAjustes";
import AdvertenciasPL from "./AdvertenciasPL";
import { IndicadoresAkton, LecturaAkton, TablaAkton, repartirAvisos } from "./PLAkton";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Icono } from "@/components/Icono";
import { Aviso } from "@/components/Aviso";
import { puedeEditarFinanzas } from "@/lib/roles";
import { esAjustable, type AjustePL } from "@/lib/finanzas/ajustes";
import type { FilaPL } from "@/lib/finanzas/pl";
import { FormAjuste } from "./FormAjuste";
import { anularAjustePL } from "./ajustes/acciones";

type Filtros = { periodo?: string; mes?: string; semana?: string; sucursal?: string; vista?: string; ok?: string; error?: string };

export default async function PaginaPL({ searchParams }: { searchParams: Promise<Filtros> }) {
  const q = await searchParams;
  const { supabase, perfil } = await obtenerPerfil();
  const admin = puedeEditarFinanzas(perfil.rol);
  const hoy = hoyMX();
  const p = elegirPeriodo(q, hoy, INICIO_FECHA);
  const asesores = q.vista === "asesores";
  const cuentas = !q.vista || q.vista === "cuentas";
  const contable = cuentas ? await cuentasPL(supabase,p,q.sucursal) : null;
  const comparativo = q.vista === "comparativo";
  const meta = comparativo || cuentas || asesores ? null : await plConHistoria(supabase, p, q.sucursal);
  const comp = comparativo ? await comparativoPL(supabase, p, q.sucursal) : null;
  const ases = asesores ? await plAsesores(supabase, p, q.sucursal) : null;
  const titulo = contable?.titulo ?? meta?.titulo ?? comp?.titulo ?? ases?.titulo ?? "Consolidado";
  const sucId = contable ? contable.sucursal : meta ? meta.suc?.id : comp ? comp.suc?.id : ases?.suc?.id;
  const sucursales = contable ? contable.sucursales : meta ? meta.datos.porSucursal : comp ? comp.sucursales : ases?.datos.porSucursal ?? [];
  const suc: Record<string, string> = sucId ? { sucursal: sucId } : {};
  const vista: Record<string, string> = {vista:cuentas?"cuentas":comparativo?"comparativo":asesores?"asesores":"meta"};
  const filtro = new URLSearchParams({ ...paramsPeriodo(p), ...suc, ...vista }).toString();
  const enCurso = !p.vacio && p.hasta < p.finNominal;
  const pestana = (activa: boolean, href: string, texto: string) => (
    <Link aria-current={activa ? "page" : undefined} href={href}>{texto}</Link>
  );

  const volverA = `/finanzas?${filtro}`;
  const conAjuste = new Set(meta?.ajustado?.lista.map((a) => a.renglon) ?? []);
  const captura = admin && meta?.suc && p.tipo === "mes" && !p.vacio
    ? (f: FilaPL) => esAjustable(f.clave) && !conAjuste.has(f.clave) && (
      <FormAjuste sucursal={meta.suc!.id} mes={`${p.clave}-01`} renglon={f.clave} real={f.monto ?? 0} ventaNeta={meta.entrada.ventaNeta} volverA={volverA} />)
    : undefined;
  const anular = admin ? (a: AjustePL) => (
    <details className="pl-ajustar">
      <summary className="saldo-nota">Anular</summary>
      <form action={anularAjustePL} className="pl-ajustar-form">
        <input type="hidden" name="id" value={a.id} />
        <input type="hidden" name="volver" value={volverA} />
        <label>Motivo<input name="motivo" required minLength={5} maxLength={500} /></label>
        <button className="boton boton-secundario boton-compacto" type="submit">Anular ajuste</button>
      </form>
    </details>
  ) : undefined;

  return (
    <div className="panel-admin">
      <EncabezadoPagina
        titulo={<>P&L · {titulo}</>}
        descripcion={<>{comp ? comp.periodoTitulo : <>{p.titulo}{enCurso && ` · hasta el ${fechaTexto(p.hasta)}`}</>}.{ases
            ? " Ventas brutas y netas sin IVA; % sobre ventas brutas (o netas si la bruta no está completa); criterio devengado."
            : " Venta neta sin IVA, después de descuentos; criterio devengado."}
          {meta && " Meta: PL Base del modelo de Dodo."}{((meta && !meta.suc) || (ases && !ases.suc)) && " Elige una sucursal para ver de dónde sale cada renglón."}</>}
        acciones={<>
          <Link className="boton boton-secundario boton-compacto" href="/finanzas/catalogo">Catálogo contable</Link>
          <Link className="boton boton-secundario boton-compacto" href="/finanzas/facturacion">Facturación de tickets</Link>
          <Link className="boton boton-secundario boton-compacto" href="/finanzas/asignacion">Asignar cuentas</Link>
          {meta?.ajustado ? (
            <form action={`${BASE}/reporte/pl`} method="get" target="_blank" className="pl-pdf-columnas">
              {[...new URLSearchParams(filtro)].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
              <select name="columnas" defaultValue="ambas" aria-label="Columnas del PDF">
                <option value="ambas">Real y ajustado</option><option value="real">Solo real</option><option value="ajustado">Solo ajustado</option>
              </select>
              <button className="boton boton-secundario boton-compacto" type="submit"><Icono nombre="documento" />PDF</button>
            </form>
          ) : !asesores && <Link className="boton boton-secundario boton-compacto" href={`/reporte/pl?${filtro}`} target="_blank"><Icono nombre="documento" />{cuentas?"PDF operativo":"PDF"}</Link>}
          <a className="boton boton-secundario boton-compacto" href={`${BASE}/reporte/pl/excel?${filtro}`} download><Icono nombre="descargar" />Excel</a>
        </>}
      />
      <Aviso ok={q.ok} error={q.error} />
      <div className="barra-filtros">
        <nav className="segmentos" aria-label="Periodo">
          {pestana(p.tipo === "mes", `/finanzas?${new URLSearchParams({ periodo: "mes", ...suc, ...vista })}`, "Mes")}
          {pestana(p.tipo === "semana", `/finanzas?${new URLSearchParams({ periodo: "semana", ...suc, ...vista })}`, "Semana")}
        </nav>
        <nav className="segmentos" aria-label="Vista">
          {pestana(cuentas, `/finanzas?${new URLSearchParams({ ...paramsPeriodo(p), ...suc, vista: "cuentas" })}`, "Por cuentas")}
          {pestana(!comparativo&&!cuentas&&!asesores, `/finanzas?${new URLSearchParams({ ...paramsPeriodo(p), ...suc, vista: "meta" })}`, "Contra meta")}
          {pestana(comparativo, `/finanzas?${new URLSearchParams({ ...paramsPeriodo(p), ...suc, vista: "comparativo" })}`, "Comparativo")}
          {pestana(asesores, `/finanzas?${new URLSearchParams({ ...paramsPeriodo(p), ...suc, vista: "asesores" })}`, "Formato asesores")}
        </nav>
        <form className="barra-filtros" method="get" aria-label="Periodo y sucursal">
          <input type="hidden" name="periodo" value={p.tipo} />
          <input type="hidden" name="vista" value={vista.vista} />
          {p.tipo === "mes" ? (
            <>
              <label htmlFor="mes" className="solo-lector">Mes</label>
              <input id="mes" name="mes" type="month" defaultValue={p.clave} min={INICIO_PL} max={hoy.slice(0, 7)} />
            </>
          ) : (
            <>
              <label htmlFor="semana" className="solo-lector">Semana</label>
              <select id="semana" name="semana" defaultValue={p.clave}>
                {semanasDesde(INICIO_FECHA, hoy).map((s) => <option key={s} value={s}>{etiquetaSemana(s)}</option>)}
              </select>
            </>
          )}
          <label htmlFor="sucursal" className="solo-lector">Sucursal</label>
          <select id="sucursal" name="sucursal" defaultValue={sucId ?? ""}>
            <option value="">Consolidado</option>
            {sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
          <button className="boton boton-secundario boton-compacto" type="submit">Ver</button>
        </form>
        <details className="nota-plegable">
          <summary><Icono nombre="info" />Cómo leer este P&L</summary>
          <p>El desglose Dodo IS / POS y Rappi corresponde a la fuente de importación. Los subtotales por fuente ya están incluidos en los totales. {ases ? "En Formato asesores, los porcentajes son sobre ventas brutas sin IVA (o netas si la bruta no está completa)." : "Los porcentajes son sobre la venta neta total."}</p>
          <ConInfo titulo="Merma en el P&L" etiqueta="Cómo leer esto">Merma: productos terminados e insumos adicionales al BOM, sin IVA. Ambos descuentan del resultado; los costos desconocidos quedan pendientes. En Contra meta, con sucursal y mes elegidos, admin puede ajustar un renglón de gasto con nota; el real no cambia.</ConInfo>
          {p.tipo === "semana" && <ConInfo titulo="Gastos mensuales por semana" etiqueta="Cómo leer esto">Lo que se registra por mes (nómina, renta, servicios, facturas, oficina) se reparte por días; si llega una factura de ese mes, la semana se ajusta.</ConInfo>}
          <p><Link href="/ventas/conciliacion">Revisar diferencias y conciliaciones de Dodo IS →</Link></p>
        </details>
      </div>
      {ases ? (
        p.vacio ? <EstadoVacio icono="calendario" titulo={p.tipo === "semana" ? "La semana apenas empieza" : "El mes apenas empieza"} descripcion="Todavía no hay días cerrados. Elige un periodo anterior para ver resultados." />
        : !ases.formato ? <AdvertenciasPL avisos={[`No se muestra el formato de asesores: ${ases.error}`]} />
        : <>
          <ConInfo titulo="Formato asesores" etiqueta="Cómo leer esto">Estructura de la plantilla de los asesores con cifras reales. Los renglones debajo de EBITDA quedan pendientes hasta tener su fuente.</ConInfo>
          <AdvertenciasPL avisos={[...ases.formato.avisos, ...ases.avisos]} />
          <TablaAsesores formato={ases.formato} ajustado={ases.formatoAjustado} detalleDe={ases.detalleDe} />
          {ases.ajustado && <ListaAjustes lista={ases.ajustado.lista} conSucursal={!ases.suc} anular={anular} />}
        </>
      ) : contable ? <>
        <ConInfo titulo="Por cuentas" etiqueta="Cómo leer esto">Cuentas exactas confirmadas del catálogo Helper. Los documentos pendientes y las fuentes calculadas se muestran por separado y permanecen incluidos en los totales. Insumos, inversiones y regalías facturadas se presentan en memo, fuera del resultado.</ConInfo>
        <AdvertenciasPL avisos={contable.avisos}/>
        {contable.columnas.length?<TablaCuentas filas={contable.filas} columnas={contable.columnas}/>:<EstadoVacio icono="calendario" titulo="Todavía no hay días cerrados" descripcion="Elige un periodo anterior."/>}
      </> : comp ? (
        comp.columnas.length === 0
          ? <EstadoVacio icono="calendario" titulo="Todavía no hay días cerrados" descripcion="El comparativo aparece cuando el periodo tenga al menos un día cerrado." />
          : <TablaComparativo columnas={comp.columnas} total={comp.total} />
      ) : meta && p.vacio ? (
        <EstadoVacio icono="calendario" titulo={p.tipo === "semana" ? "La semana apenas empieza" : "El mes apenas empieza"} descripcion="Todavía no hay días cerrados. Elige un periodo anterior para ver resultados." />
      ) : meta && (() => {
        const avisos = repartirAvisos(meta.avisos);
        const dias = Math.round((Date.parse(p.hasta) - Date.parse(p.desde)) / 864e5) + 1;
        return (
          <div className="akton">
            <IndicadoresAkton entrada={meta.entrada} filas={meta.filas} dias={dias} />
            <LecturaAkton filas={meta.filas} />
            <AdvertenciasPL avisos={avisos.generales} />
            <TablaAkton r={meta} ajustado={meta.ajustado?.filas ?? null} ajustes={meta.ajustado?.lista ?? []}
              avisos={avisos} conSucursal={!meta.suc} captura={captura} />
            {meta.ajustado && <ListaAjustes lista={meta.ajustado.lista} conSucursal={!meta.suc} anular={anular} />}
          </div>
        );
      })()}
    </div>
  );
}
