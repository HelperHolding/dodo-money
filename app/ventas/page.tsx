import { BASE } from "@/lib/ruta";
import { ConInfo } from "@/components/ConInfo";
import Link from "next/link";
import { ResumenEjecutivoVentas } from "@/components/ResumenEjecutivoVentas";
import { HorasPicoDias } from "@/components/HorasPicoDias";
import { ventasMensuales, ventasHorarias } from "@/lib/ventas/graficasReporte";
import { cuentaComoVenta } from "@/lib/ventas/pedidos";
import { AvisoSinCosto } from "@/components/AvisoSinCosto";
import { BarraApilada } from "@/components/BarraApilada";
import { BarrasVerticales } from "@/components/BarrasVerticales";
import { CurvaAcumulada, type PasoCurva } from "@/components/CurvaAcumulada";
import { CalendarioVentas } from "@/components/CalendarioVentas";
import { Dona } from "@/components/Dona";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Icono } from "@/components/Icono";
import { Grafica } from "@/components/Grafica";
import { Indicadores } from "@/components/Indicadores";
import { RankingProductos } from "@/components/RankingProductos";
import { TarjetaDetalle } from "@/components/TarjetaDetalle";
import { obtenerPerfil } from "@/lib/contexto";
import { diaYNumero, fechaTexto, hoyMX, pesos, pesosRedondos, porcentaje } from "@/lib/formato";
import { puedeImportarVentas, veAvisoSinCosto, veVentasDeTodas } from "@/lib/roles";
import {
  costeo, descuentos, diasConCierre, MAX_DIAS, resumenSinCosto, NOMBRE_CATEGORIA, NOMBRE_TIPO, periodoAnterior, periodoElegido,
  porProducto, resumenVentas, separarDesglose, topProductos, ventaPorDia, type Categoria,
} from "@/lib/ventas/calculos";
import { indicadores } from "@/lib/ventas/tablero";
import { avancePorCanal, recortar, semanaPasada, ultimaHora } from "@/lib/ventas/avanceDia";
import { moverMes, periodosRapidos } from "@/lib/ventas/calendario";
import { datosPedidos, datosVentas, sucursalElegida, ultimoDiaConDatos, ventaDiariaDesde } from "./datos";
import { SeccionesPedidos } from "./SeccionesPedidos";
import { TarjetasCanales } from "@/components/VentasPorCanal";
import type { TipoDesglose } from "@/lib/ventas/extraer";
import { reporteCanales } from "./reporte-datos";

const categoria = (c: Categoria | null) => (c ? NOMBRE_CATEGORIA[c] : "Sin categoría");

// Color fijo por tipo en las barras de reparto: sigue al tipo, no a su lugar en la lista
const SERIE_TIPO: Record<TipoDesglose, 1 | 2 | 3 | 4> = { entrega: 1, llevadera: 2, restaurante: 3, centro_llamadas: 4, sitio: 2, app: 3, agregador: 1 };

export default async function PaginaVentas({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string; sucursal?: string }> }) {
  const q = await searchParams;
  const { supabase, perfil } = await obtenerPerfil();
  const todas = veVentasDeTodas(perfil.rol);
  // El aviso de productos sin costo lo ven admin y corporativo; asignar costos, solo el admin.
  const veAviso = veAvisoSinCosto(perfil.rol);
  const esAdmin = puedeImportarVentas(perfil.rol);
  const { data: dodois } = puedeImportarVentas(perfil.rol)
    ? await supabase.from("dodois_conexion").select("estado").maybeSingle<{ estado: string }>()
    : { data: null };
  const { data: ultimas } = puedeImportarVentas(perfil.rol)
    ? await supabase.from("dodois_sincronizaciones").select("estado").order("inicio", { ascending: false }).limit(3).returns<{ estado: string }[]>()
    : { data: null };
  const avisoDodo = dodois?.estado === "requiere_reconectar" ? "Hay que reconectar Dodo IS: las ventas no se están actualizando."
    : (ultimas ?? []).length === 3 && (ultimas ?? []).every((u) => u.estado === "error") ? "Las últimas 3 sincronizaciones con Dodo IS fallaron." : null;

  const { data: sucursales, error } = await supabase.from("sucursales").select("id, nombre").order("nombre").returns<{ id: string; nombre: string }[]>();
  if (error) throw new Error(`No se pudieron cargar las sucursales: ${error.message}`);
  const nombreDe = new Map((sucursales ?? []).map((s) => [s.id, s.nombre]));
  const sucursal = sucursalElegida(todas, q.sucursal, perfil.sucursal_id, (id) => nombreDe.has(id));

  const ultimo = await ultimoDiaConDatos(supabase, sucursal);
  if (!ultimo) {
    return (
      <>
        <EncabezadoPagina titulo="Ventas" />
        <EstadoVacio titulo={`Aún no hay ventas importadas${sucursal ? ` de ${nombreDe.get(sucursal)}` : ""}`}
          descripcion="Cuando se importe el reporte de Dodo IS, aquí verás la venta, los pedidos y el costo del periodo."
          accion={puedeImportarVentas(perfil.rol) && <Link className="boton" href="/ventas/importar">Importar ventas</Link>} />
      </>
    );
  }

  const hoy = hoyMX();
  // Sin fechas en la URL se abre en "Hoy": el día de operación en curso (corta a las 4:00).
  const periodo = periodoElegido(q.desde, q.hasta, periodosRapidos(hoy)[0].rango);
  // El calendario trae 13 meses de venta diaria de una vez: cambiar de mes no vuelve a consultar.
  const inicioCalendario = moverMes({ anio: Number(hoy.slice(0, 4)), mes: Number(hoy.slice(5, 7)) }, -12);
  // «Hoy» todavía abierto se compara con el mismo día de la semana pasada, recortado a la misma hora (más abajo);
  // cualquier otro periodo, con los mismos días justo antes.
  const enCurso = periodo.desde === periodo.hasta && periodo.hasta === hoy;
  const anterior = enCurso ? { desde: semanaPasada(hoy), hasta: semanaPasada(hoy) } : periodoAnterior(periodo);
  const [d, ventaDiaria, detalle, detallePrevio] = await Promise.all([
    datosVentas(supabase, sucursal, periodo, anterior),
    ventaDiariaDesde(supabase, sucursal, `${inicioCalendario.anio}-${String(inicioCalendario.mes).padStart(2, "0")}-01`),
    datosPedidos(supabase, sucursal, periodo),
    enCurso ? datosPedidos(supabase, sucursal, anterior) : null,
  ]);
  // Hora del último pedido de hoy y qué parte de su día llevaba el día de comparación a esa hora (por canal).
  const corte = enCurso ? ultimaHora(detalle.pedidos.filter(cuentaComoVenta)) : null;
  const avance = corte && detallePrevio ? avancePorCanal(detallePrevio.pedidos.filter(cuentaComoVenta), corte) : null;
  const comparacion = enCurso
    ? avance?.general ? `Contra el ${fechaTexto(anterior.desde)} hasta las ${corte}` : `Contra el ${fechaTexto(anterior.desde)} completo (sin pedidos por hora para recortarlo)`
    : "Contra el periodo anterior del mismo largo";
  const resumen = resumenVentas(d.dias);
  const productos = porProducto(d.renglones);
  const costos = costeo(d.renglones);
  const desc = descuentos(productos);
  const previoDia = resumenVentas(d.anterior.dias);
  const previo = avance?.general ? { ...previoDia, ...recortar(previoDia, avance.general) } : previoDia;
  const costoPrevio = costeo(d.anterior.renglones);
  const kpis = indicadores(
    { total: resumen.total, pedidos: resumen.pedidos, ticket: resumen.ticket, costoPct: costos.total.costoPct },
    previo.dias ? { total: previo.total, pedidos: previo.pedidos, ticket: previo.ticket, costoPct: costoPrevio.total.costoPct } : null,
  );
  const canales = reporteCanales(d.tablero, d.anterior.tablero).map((c) => {
    const a = avance ? (c.clave === "pos" ? avance.pos : avance.rappi) : null;
    return a && c.anterior ? { ...c, anterior: recortar(c.anterior, a) } : c;
  });
  const top = topProductos(productos, porProducto(d.anterior.renglones));
  const porDia = ventaPorDia(d.dias);
  const tipos = separarDesglose(d.dias.flatMap((x) => x.ventas_dia_desglose));
  const cierre = diasConCierre(d.dias, d.cierres);
  const conDiferencia = cierre.comparados.filter((c) => c.alerta);
  const m2 = sucursal ? d.dias.filter((x) => x.venta_m2 !== null) : [];
  const mayorCosto = productos.filter((p) => p.costoPct !== null).sort((a, b) => (b.costoPct ?? 0) - (a.costoPct ?? 0)).slice(0, 5);
  const semanas = new Map<string, number>();
  for (const [fecha,total] of Object.entries(ventaDiaria)) {
    if (fecha > periodo.hasta) continue;
    const dia = new Date(`${fecha}T12:00:00Z`);
    dia.setUTCDate(dia.getUTCDate() - (dia.getUTCDay()+6)%7);
    const lunes = dia.toISOString().slice(0,10);
    semanas.set(lunes,(semanas.get(lunes)??0)+total);
  }
  const diasSemana = ['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'].map((nombre,i)=>({
    clave:String(i),etiqueta:nombre,valor:porDia.filter(d=>(new Date(`${d.fecha}T12:00:00Z`).getUTCDay()+6)%7===i).reduce((n,d)=>n+d.total,0),
  }));
  const inicioHistorico = `${inicioCalendario.anio}-${String(inicioCalendario.mes).padStart(2, "0")}-01`;
  const mensuales = ventasMensuales(ventaDiaria, inicioHistorico, periodo.hasta);
  const horarias = ventasHorarias(detalle.pedidos.filter(cuentaComoVenta));
  // Venta acumulada: día por día contra el periodo anterior del mismo largo; en un solo día, hora por hora
  const fechasDe = (desde: string, hasta: string) => {
    const lista: string[] = [];
    for (let t = Date.parse(`${desde}T12:00:00Z`); t <= Date.parse(`${hasta}T12:00:00Z`); t += 86400000) lista.push(new Date(t).toISOString().slice(0, 10));
    return lista;
  };
  const unDia = periodo.desde === periodo.hasta;
  const ventaDe = new Map(porDia.map((x) => [x.fecha, x.total]));
  const ventaPrevia = new Map(ventaPorDia(d.anterior.dias).map((x) => [x.fecha, x.total]));
  const fechasPrevias = fechasDe(anterior.desde, anterior.hasta);
  const hh = (n: number) => String(n).padStart(2, "0");
  const horasDia = horarias.horas.map((h) => h.hora);
  const pasosCurva: PasoCurva[] = !unDia
    ? fechasDe(periodo.desde, periodo.hasta).map((f, i) => ({
        clave: f, rotulo: String(Number(f.slice(8))), detalle: `Al ${fechaTexto(f)}`,
        actual: f > hoy ? null : ventaDe.get(f) ?? 0, anterior: fechasPrevias[i] ? ventaPrevia.get(fechasPrevias[i]) ?? 0 : null,
      }))
    : horasDia.length ? Array.from({ length: Math.max(...horasDia) - Math.min(...horasDia) + 1 }, (_, k) => {
        const hora = Math.min(...horasDia) + k;
        return {
          clave: String(hora), rotulo: `${hh(hora)} h`, detalle: `Al cierre de ${hh(hora)}:59`, anterior: null,
          actual: horarias.horas.filter((h) => h.hora === hora).reduce((n, h) => n + h.total, 0),
        };
      }) : [];
  const nombreMes = (mes: string) => new Intl.DateTimeFormat("es-MX", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${mes}-01T12:00:00Z`));
  const titulo = sucursal ? nombreDe.get(sucursal) : "Todas las sucursales";
  const filtroReporte = new URLSearchParams({ desde: periodo.desde, hasta: periodo.hasta, ...(sucursal ? { sucursal } : {}) }).toString();
  // Días importados con el formato anterior: tienen venta pero no pedidos.
  const conDetalle = new Set(detalle.pedidos.map((p) => `${p.sucursal_id}|${p.fecha}`));
  const diasSinDetalle = d.dias.filter((x) => !conDetalle.has(`${x.sucursal_id}|${x.fecha}`)).length;

  return (
    <>
      <EncabezadoPagina titulo="Ventas"
        descripcion={`${titulo} · ${fechaTexto(periodo.desde)} a ${fechaTexto(periodo.hasta)} · ${resumen.dias} ${resumen.dias === 1 ? "día" : "días"} con datos${enCurso ? ` · cambios ${comparacion.charAt(0).toLowerCase()}${comparacion.slice(1)}` : ""}`}
        acciones={<>
          <Link className="boton boton-secundario" href={`/reporte/ventas?${filtroReporte}`} target="_blank"><Icono nombre="documento" /> Reporte PDF</Link>
          <a className="boton boton-secundario" href={`${BASE}/reporte/ventas/excel?${filtroReporte}`} download><Icono nombre="descargar" /> Descargar Excel</a>
          <a className="boton boton-secundario" href={`${BASE}/reporte/ventas/productos/excel?${filtroReporte}`} download><Icono nombre="descargar" /> Excel por producto</a>
        </>} />
      {avisoDodo && <p className="aviso aviso-error">{avisoDodo} <Link href="/ventas/dodois">Revisar</Link></p>}

      {/* Barra del periodo (Hoy, Semana, Mes o calendario plegado) y debajo lo primero que se busca al abrir Ventas:
          venta, pedidos y ticket del periodo, y cuánto vendió cada canal. */}
      <CalendarioVentas key={`${periodo.desde}|${periodo.hasta}|${sucursal ?? ""}`} venta={ventaDiaria} periodo={periodo} hoy={hoy}
        maxDias={MAX_DIAS} sucursal={sucursal} sucursales={todas ? sucursales ?? [] : null} />

      {/* Pantalla del periodo: los tres números principales y cómo se reparten por canal, en un solo bloque */}
      <section className="tablero-pantalla" aria-label="Resumen del periodo"><div className="tablero-pantalla-rejilla">
      <Indicadores columnas={3} comparacion={comparacion} lista={kpis.filter((k) => k.clave !== "costo")} detalle={{
        venta: `Neta ${pesosRedondos(resumen.neta)} · IVA ${pesosRedondos(resumen.iva)}`,
        pedidos: `${resumen.dias} ${resumen.dias === 1 ? "día" : "días"}`,
        ticket: "Con IVA",
      }} />
      <TarjetasCanales canales={canales} comparacion={comparacion} />
      </div></section>

      {conDiferencia.length > 0 && (
        <a className="atencion-tarjeta" data-tono="peligro" href="#cierre">
          <span className="atencion-icono"><Icono nombre="alerta" tamano={20} /></span>
          <span><strong>{conDiferencia.length} {conDiferencia.length === 1 ? "día no coincide" : "días no coinciden"} con el cierre del gerente</strong><small>Revisa el cierre contra Dodo IS</small></span>
          <Icono nombre="derecha" />
        </a>
      )}

      <div className="tablero-graficas"><div className="tablero-rejilla">
        {pasosCurva.length > 1 && (
          <section className="seccion tablero-ancha" aria-labelledby="t-acumulada">
            <div className="seccion-cabecera">
              <h2 id="t-acumulada">Venta acumulada</h2>
              <ConInfo titulo="Venta acumulada" etiqueta="Cómo leer esto">{unDia
                ? "Suma hora por hora de los pedidos con hora registrada del día; puede quedar abajo de la venta del día cuando faltan pedidos detallados."
                : "Suma día por día del periodo contra los mismos días justo antes del periodo. Los días que aún no llegan no se dibujan."}</ConInfo>
            </div>
            <CurvaAcumulada key={`${periodo.desde}|${periodo.hasta}|${sucursal ?? ""}`} titulo={unDia ? "Venta acumulada por hora" : "Venta acumulada por día"}
              pasos={pasosCurva} actual={unDia ? "Este día" : "Este periodo"} anterior={unDia || !previo.dias ? undefined : "Periodo anterior"} />
          </section>
        )}
        <ResumenEjecutivoVentas desde={periodo.desde} hasta={periodo.hasta} total={resumen.total} piezas={costos.total.piezas} pedidos={resumen.pedidos} global={!sucursal} />
        <section className="seccion tablero-ancha" aria-labelledby="t-diaria">
          <h2 id="t-diaria">Venta diaria</h2>
          <BarrasVerticales key={`${periodo.desde}|${periodo.hasta}|${sucursal ?? ""}`} titulo="Venta por día" dias={porDia.map((x) => ({
            clave: x.fecha, rotulo: diaYNumero(x.fecha), valor: x.total,
            detalle: `${fechaTexto(x.fecha)} · ${pesos(x.total)} · ${x.pedidos} pedidos`,
          }))} />
          {m2.length > 0 && (
            <p className="saldo-nota">Venta por m² de comedor: {pesos(m2.reduce((s, x) => s + Number(x.venta_m2), 0) / m2.length)} por día en promedio.</p>
          )}
        </section>
        <section className="seccion" aria-labelledby="t-mezcla">
          <h2 id="t-mezcla">Mezcla por categoría</h2>
          <Dona titulo="Mezcla por categoría" partes={costos.categorias.map((g) => ({
            clave: g.categoria ?? "sin", etiqueta: categoria(g.categoria), valor: g.importe,
            detalle: `${porcentaje(resumen.total ? g.importe / resumen.total : null)} · ${g.piezas} pzs`,
          }))} />
        </section>
        <section className="seccion"><h2>Venta por día de la semana</h2><Grafica titulo="Venta acumulada por día de la semana" barras={diasSemana.map(d=>({...d,texto:pesos(d.valor)}))}/></section>
        <section className="seccion"><h2>Ventas por semana</h2><BarrasVerticales titulo="Histórico semanal" dias={[...semanas].sort(([a],[b])=>a.localeCompare(b)).slice(-13).map(([lunes,total])=>({clave:lunes,rotulo:diaYNumero(lunes),valor:total,detalle:`Semana del ${fechaTexto(lunes)} · ${pesos(total)}`}))}/><ConInfo titulo="Ventas por semana" etiqueta="Cómo leer esto">Lunes a domingo. Semanas inicial y final pueden tener cobertura parcial.</ConInfo></section>
        <section className="seccion tablero-meses" aria-labelledby="t-meses">
          <div className="seccion-cabecera">
            <h2 id="t-meses">Ventas por mes y año</h2>
            <ConInfo titulo="Ventas por mes y año" etiqueta="Cómo leer esto">Histórico del {fechaTexto(inicioHistorico)} al {fechaTexto(periodo.hasta)}. Último mes hasta la fecha final del reporte; otros meses pueden tener cobertura parcial. Se muestran únicamente meses con datos importados.</ConInfo>
          </div>
          {mensuales.length ? <BarrasVerticales titulo="Venta por mes y año, con IVA" dias={mensuales.map((m) => ({
            clave: m.mes, rotulo: nombreMes(m.mes), valor: m.total, detalle: `${nombreMes(m.mes)}: ${pesos(m.total)} · ${m.dias} días con datos`,
          }))} /> : <p>Sin datos mensuales disponibles.</p>}
        </section>
        <section className="seccion tablero-ranking" aria-labelledby="productos">
          <div className="seccion-cabecera">
            <h2 id="productos">Los 10 que más vendieron</h2>
            <span className="plegable-resumen">{productos.length} productos</span>
          </div>
          <RankingProductos titulo="Productos que más vendieron" filas={top.map((p) => ({
            clave: String(p.dodo_id), nombre: p.nombre, importe: p.importe, piezas: p.piezas, cambio: p.cambio,
          }))} />
          <ConInfo titulo="Columna de cambio" etiqueta="Cómo leer esto">El cambio es contra los mismos días justo antes del periodo.</ConInfo>
        </section>
        <section className="seccion tablero-ancha tablero-pagos" aria-labelledby="t-pagos">
          <h2 id="t-pagos">Pagos, servicio y descuentos</h2>
          <div className="tablero-pagos-cuerpo">
            <div className="tablero-pagos-barras">
              <BarraApilada titulo="Por forma de pago" partes={[
                { clave: "efectivo", etiqueta: "Efectivo", valor: resumen.efectivo, detalle: pesos(resumen.efectivo), serie: 1 },
                { clave: "tarjeta", etiqueta: "Tarjeta", valor: resumen.tarjeta, detalle: pesos(resumen.tarjeta), serie: 2 },
                { clave: "en_linea", etiqueta: "En línea", valor: resumen.en_linea, detalle: pesos(resumen.en_linea), serie: 3 },
              ]} />
              <BarraApilada titulo="Por tipo de servicio" partes={tipos.servicio.map((t) => ({
                clave: t.tipo, etiqueta: NOMBRE_TIPO[t.tipo], valor: t.total, detalle: `${pesos(t.total)} · ${t.pedidos} ped.`, serie: SERIE_TIPO[t.tipo],
              }))} />
              {tipos.origen.length > 0 && (
                <BarraApilada titulo="Por origen del pedido" partes={tipos.origen.map((t) => ({
                  clave: t.tipo, etiqueta: NOMBRE_TIPO[t.tipo], valor: t.total, detalle: `${pesos(t.total)} · ${t.pedidos} ped.`, serie: SERIE_TIPO[t.tipo],
                }))} />
              )}
            </div>
            <div className="tablero-pagos-descuentos" id="descuentos">
              <h3>Descuentos</h3>
              <dl className="mini-cifras">
                <div><dt>Descuento otorgado</dt><dd>{pesos(desc.total)}</dd></div>
                <div><dt>% del precio de lista</dt><dd>{porcentaje(desc.pct)}</dd></div>
                <div><dt>Precio de lista</dt><dd>{pesos(desc.sinDescuento)}</dd></div>
              </dl>
              {desc.top.length > 0 && (
                <details className="mini-detalle">
                  <summary>Productos con más descuento</summary>
            <Grafica titulo="Productos con más descuento" barras={desc.top.map((p) => ({
              clave: String(p.dodo_id), etiqueta: p.nombre, valor: p.descuento,
              texto: `${pesos(p.descuento)} (${porcentaje(p.sinDescuento ? p.descuento / p.sinDescuento : null)})`,
            }))} />
                </details>
              )}
            </div>
          </div>
        </section>
        <HorasPicoDias {...horarias} totalPeriodo={resumen.total} />

        {/* Detalles del periodo, siempre abiertos: los de una columna junto a los dobles; al final, los de todo el ancho */}
        <TarjetaDetalle id="costos" ancho="doble" titulo="Costos" resumen={porcentaje(costos.total.costoPct)}
          insignia={veAviso && <AvisoSinCosto key="sin-costo" productos={costos.sinCosto} piezas={resumenSinCosto(costos.sinCosto).piezas} puedeAsignar={esAdmin} />}>
          <div className="detalle-rejilla">
            <div className="detalle-bloque">
              <h3>Costo por categoría</h3>
              <div className="costos-categorias">
                {costos.categorias.map((g) => (
                  <div key={g.categoria ?? "sin"} className="costo-categoria">
                    <span className={`dona-punto cat-${g.categoria ?? "sin"}`} aria-hidden="true" />
                    <strong>{categoria(g.categoria)}</strong>
                    <span>{porcentaje(g.costoPct)}</span>
                    <span className="saldo-nota">{g.costoPromedio === null ? "sin costo" : `${pesos(g.costoPromedio)} por pieza`}</span>
                  </div>
                ))}
              </div>
            </div>
            {mayorCosto.length > 0 && (
              <div className="detalle-bloque">
                <h3>Mayor costo %</h3>
                <Grafica titulo="Productos con mayor costo %" barras={mayorCosto.map((p) => ({
                  clave: String(p.dodo_id), etiqueta: p.nombre, valor: p.costoPct ?? 0, texto: porcentaje(p.costoPct),
                }))} />
              </div>
            )}
          </div>
        </TarjetaDetalle>
        <SeccionesPedidos pedidos={detalle.pedidos} lineas={detalle.lineas} diasSinDetalle={diasSinDetalle} />
        <TarjetaDetalle id="cierre" ancho="completo" titulo="Cierre contra Dodo IS" resumen={conDiferencia.length ? `${conDiferencia.length} con diferencia` : "Coinciden"}
          alerta={conDiferencia.length > 0}>
          {!cierre.comparados.length && <p className="vacio">Ningún día importado del periodo tiene cierre del gerente.</p>}
          {cierre.comparados.length > 0 && !conDiferencia.length && (
            <p className="aviso aviso-ok">Los {cierre.comparados.length} días con cierre coinciden con Dodo IS (diferencias de $1 o menos).</p>
          )}
          {conDiferencia.length > 0 && (
            <div className="tarjetas cierre-tarjetas">
              {conDiferencia.map((c) => (
                <article key={`${c.sucursal_id}|${c.fecha}`} className="tarjeta" data-alerta="si">
                  <h3>{nombreDe.get(c.sucursal_id)} · {fechaTexto(c.fecha)}</h3>
                  <dl className="tarjeta-datos">
                    {c.filas.filter((f) => f.alerta).map((f) => (
                      <div key={f.concepto} style={{ display: "contents" }}>
                        <dt>{f.concepto}</dt>
                        <dd className="cierre-cifras">
                          <span><small>Dodo IS</small> {f.esPedido ? f.dodo : pesos(f.dodo)}</span>
                          <span><small>Cierre</small> {f.esPedido ? f.cierre : pesos(f.cierre)}</span>
                          <span className="celda-alerta"><small>Diferencia</small> {f.esPedido ? f.diferencia : pesos(f.diferencia)}</span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </div>
          )}
          {cierre.sinCierre > 0 && <p className="saldo-nota">{cierre.sinCierre} {cierre.sinCierre === 1 ? "día importado no tiene" : "días importados no tienen"} cierre del gerente.</p>}
          <ConInfo titulo="Por forma de pago" etiqueta="Cómo leer esto">
            Dodo IS cuenta el día de 0:00 a 23:59 y el cierre de la app hasta las 4:00: las ventas después de medianoche
            pueden explicar una diferencia.
          </ConInfo>
        </TarjetaDetalle>
      </div></div>


    </>
  );
}
