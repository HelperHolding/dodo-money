import type { ReactNode } from "react";
import { BarraApilada } from "@/components/BarraApilada";
import { BarrasVerticales } from "@/components/BarrasVerticales";
import { ConInfo } from "@/components/ConInfo";
import { CurvaAcumulada, type PasoCurva } from "@/components/CurvaAcumulada";
import { Grafica } from "@/components/Grafica";
import { Cambio } from "@/components/Indicadores";
import { MapaCalor } from "@/components/MapaCalor";
import { TarjetaDetalle } from "@/components/TarjetaDetalle";
import { fechaTexto, pesos, pesosRedondos, porcentaje } from "@/lib/formato";
import { comoPedido, resumenAgregador, type EstadoAgregador, type PedidoAgregador } from "@/lib/ventas/agregador";
import { periodoAnterior, type Periodo } from "@/lib/ventas/calculos";
import { DIAS_SEMANA, ventaPorHora } from "@/lib/ventas/pedidos";
import type { DiaTienda } from "@/lib/ventas/rappi";
import { cambioRelativo, type Indicador } from "@/lib/ventas/tablero";

const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const hh = (n: number) => String(n).padStart(2, "0");
const fechasDe = (desde: string, hasta: string) => {
  const lista: string[] = [];
  for (let t = Date.parse(`${desde}T12:00:00Z`); t <= Date.parse(`${hasta}T12:00:00Z`); t += 86400000) lista.push(new Date(t).toISOString().slice(0, 10));
  return lista;
};
const sumaEntre = (m: Record<string, number>, desde: string, hasta: string) =>
  Object.entries(m).reduce((n, [f, v]) => (f >= desde && f <= hasta ? n + v : n), 0);
/** El cambio se lee como en el tablero de Ventas: verde si sube, rojo si baja. */
const comparado = (clave: Indicador["clave"], valor: number | null, antes: number | null): Indicador => {
  const cambio = valor === null ? null : cambioRelativo(valor, antes);
  return { clave, etiqueta: "", valor, cambio, unidad: "fraccion", favorable: cambio === null || cambio === 0 ? null : cambio > 0 };
};
const SERIE_ESTADO = { Finalizado: "bien", Cancelado: "mal", "Con reclamo": "aviso" } as const;

export type TextosAgregador = {
  /** «Rappi» o «Uber Eats». */
  nombre: string;
  /** «pedido» u «orden». */
  pedido: [string, string];
  /** Lo que suma a la venta: «Subtotal restaurante» o «Subtotal». */
  base: string;
  /** «Venta acumulada»; sin él, «<base> acumulado». */
  acumulado?: string;
  venta: string;
  notaVenta: string;
  notaPedidos: string;
  notaTicket: string;
  notaPorDia: string;
  notaEstado: string;
};

/**
 * Tablero de un agregador leído de su portal (Rappi o Uber Eats): arriba las cuatro cifras del periodo contra el periodo
 * anterior del mismo largo y debajo la rejilla de gráficas del tablero de Ventas. `diario` es la venta y los pedidos por
 * día del calendario; con él se compara solo si el periodo anterior ya tenía pedidos del portal. `share` va justo debajo
 * de las cuatro cifras; `cuarto` es la cuarta cifra y `extra` las tarjetas propias de cada agregador (descuentos de Rappi,
 * del subtotal al depósito de Uber). Con `comparar` en falso (Hoy en vivo) no se compara contra el día anterior completo.
 */
export function PanelAgregador({ pedidos, turbo = [], periodo, hoy, diario, share, textos: t, cuarto, extra, estados, comparar = true, graficaDia }: {
  pedidos: readonly PedidoAgregador[]; turbo?: readonly DiaTienda[]; periodo: Periodo; hoy: string;
  diario: { venta: Record<string, number>; ordenes: Record<string, number> }; share?: ReactNode;
  textos: TextosAgregador; cuarto: ReactNode; extra?: ReactNode; estados: readonly EstadoAgregador[]; comparar?: boolean;
  /** Reemplaza la gráfica por día (o por hora) y va después del estado (Delivery la parte por agregador). */
  graficaDia?: ReactNode;
}) {
  const acum = t.acumulado ?? `${t.base} acumulado`;
  const cuantos = (n: number) => `${n.toLocaleString("es-MX")} ${n === 1 ? t.pedido[0] : t.pedido[1]}`;
  // Turbo por día (sumando sucursales); en días de Dodo IS es estimado con la proporción del portal.
  const turboDia = new Map<string, { total: number; pedidos: number; estimado: boolean }>();
  for (const x of turbo) { const d = turboDia.get(x.fecha) ?? { total: 0, pedidos: 0, estimado: false }; d.total = Math.round((d.total + x.total) * 100) / 100; d.pedidos += x.pedidos; d.estimado ||= x.estimado; turboDia.set(x.fecha, d); }
  const turboTotal = Math.round([...turboDia.values()].reduce((n, x) => n + x.total, 0) * 100) / 100, turboEstimado = [...turboDia.values()].some((x) => x.estimado);
  const r = resumenAgregador(pedidos), portal = pedidos.filter((p) => !p.deDodo);

  // Contra el periodo anterior: solo si los pedidos del portal ya llegaban desde su primer día
  const anterior = periodoAnterior(periodo);
  const primerDia = Object.keys(diario.venta).sort()[0];
  const hayAnterior = comparar && primerDia !== undefined && primerDia <= anterior.desde;
  const antes = hayAnterior ? { total: sumaEntre(diario.venta, anterior.desde, anterior.hasta), ordenes: sumaEntre(diario.ordenes, anterior.desde, anterior.hasta) } : null;
  const kpi = {
    total: comparado("venta", r.venta, antes?.total ?? null),
    ordenes: comparado("pedidos", r.pedidos, antes?.ordenes ?? null),
    ticket: comparado("ticket", r.ticket, antes?.ordenes ? antes.total / antes.ordenes : null),
  };
  const cambio = (i: Indicador) => comparar ? (
    <span className="indicador-cambio" data-favorable={i.favorable === null ? undefined : i.favorable ? "si" : "no"} title="Contra el periodo anterior del mismo largo">
      <Cambio i={i} />
    </span>
  ) : null;

  // Por día (todo el periodo hasta hoy, también los días sin ventas) o, en un solo día, por hora
  const unDia = periodo.desde === periodo.hasta;
  const porDia = new Map(r.dias.map((d) => [d.fecha, d]));
  const conHora = [...r.horas.keys()];
  const rangoHoras = conHora.length ? Array.from({ length: Math.max(...conHora) - Math.min(...conHora) + 1 }, (_, k) => Math.min(...conHora) + k) : [];
  const fechasPrevias = fechasDe(anterior.desde, anterior.hasta);
  const pasos: PasoCurva[] = !unDia
    ? fechasDe(periodo.desde, periodo.hasta).map((f, i) => ({
        clave: f, rotulo: String(Number(f.slice(8))), detalle: `Al ${fechaTexto(f)}`,
        actual: f > hoy ? null : porDia.get(f)?.total ?? 0, anterior: hayAnterior && fechasPrevias[i] ? diario.venta[fechasPrevias[i]] ?? 0 : null,
      }))
    : rangoHoras.map((h) => ({ clave: String(h), rotulo: `${hh(h)} h`, detalle: `Al cierre de ${hh(h)}:59`, actual: r.horas.get(h)?.total ?? 0, anterior: null }));
  const barras = !unDia
    ? fechasDe(periodo.desde, periodo.hasta < hoy ? periodo.hasta : hoy).map((f) => {
        const d = porDia.get(f), x = turboDia.get(f);
        return { clave: f, rotulo: String(Number(f.slice(8))), valor: d?.total ?? 0, parte: x?.total,
          detalle: d ? `${fechaTexto(f)} · ${pesos(d.total)} · ${cuantos(d.ordenes)} · ticket ${pesos(d.total / d.ordenes)}${x?.total ? ` · Turbo ${pesos(x.total)}${x.estimado ? " (estimado)" : ""}` : ""}` : `${fechaTexto(f)} · sin ventas sumadas` };
      })
    : rangoHoras.map((h) => {
        const x = r.horas.get(h);
        return { clave: String(h), rotulo: `${hh(h)} h`, valor: x?.total ?? 0,
          detalle: x ? `${hh(h)}:00–${hh(h)}:59 · ${pesos(x.total)} · ${cuantos(x.ordenes)}` : `${hh(h)}:00–${hh(h)}:59 · sin ${t.pedido[1]}` };
      });

  const semana = DIAS.map((nombre, i) => {
    const delDia = r.dias.filter((d) => (new Date(`${d.fecha}T12:00:00Z`).getUTCDay() + 6) % 7 === i);
    const total = delDia.reduce((n, d) => n + d.total, 0), n = delDia.reduce((s, d) => s + d.ordenes, 0);
    const parte = Math.round(delDia.reduce((s, d) => s + (turboDia.get(d.fecha)?.total ?? 0), 0) * 100) / 100;
    return { clave: String(i), etiqueta: nombre, valor: total, parte, texto: n ? `${pesos(total)} · ${cuantos(n)}${parte ? ` · Turbo ${pesos(parte)}` : ""}` : "—" };
  });
  const hora = ventaPorHora(pedidos.filter((p) => p.suma).map(comoPedido));
  const estado = (e: EstadoAgregador) => portal.filter((p) => p.estado === e);
  const ventaDe = (e: EstadoAgregador) => Math.round(estado(e).reduce((n, p) => n + p.venta, 0) * 100) / 100;
  const perdidos = estados.filter((e) => e !== "Finalizado");

  return (
    <>
      <section className="tablero-pantalla rappi-pantalla" aria-label="Resumen del periodo">
        <div className="indicadores-marco">
          <div className="indicadores">
            <div className="indicador">
              <span className="indicador-etiqueta">{t.venta}</span>
              <strong className="indicador-valor">{pesosRedondos(r.venta)}</strong>
              {cambio(kpi.total)}
              <span className="indicador-detalle">{t.notaVenta}</span>
              {turboTotal > 0 && <span className="indicador-detalle">Normal {pesosRedondos(Math.round((r.venta - turboTotal) * 100) / 100)} ({porcentaje(r.venta ? (r.venta - turboTotal) / r.venta : null)}) · Turbo {pesosRedondos(turboTotal)} ({porcentaje(r.venta ? turboTotal / r.venta : null)}){turboEstimado ? " · Turbo estimado en días de Dodo IS" : ""}</span>}
            </div>
            <div className="indicador">
              <span className="indicador-etiqueta">{t.pedido[1].charAt(0).toUpperCase() + t.pedido[1].slice(1)} sumad{t.pedido[0] === "orden" ? "as" : "os"}</span>
              <strong className="indicador-valor">{r.pedidos.toLocaleString("es-MX")}</strong>
              {cambio(kpi.ordenes)}
              <span className="indicador-detalle">{t.notaPedidos}</span>
            </div>
            <div className="indicador">
              <span className="indicador-etiqueta">Ticket promedio</span>
              <strong className="indicador-valor">{r.ticket === null ? "—" : pesos(r.ticket)}</strong>
              {cambio(kpi.ticket)}
              <span className="indicador-detalle">{t.notaTicket}</span>
            </div>
            {cuarto}
          </div>
        </div>
      </section>

      {share}

      <div className="tablero-graficas"><div className="tablero-rejilla">
        {pasos.length > 1 && r.pedidos > 0 && (
          <section className="seccion tablero-ancha" aria-labelledby="ag-acumulada">
            <div className="seccion-cabecera">
              <h2 id="ag-acumulada">{acum}</h2>
              <ConInfo titulo={acum} etiqueta="Cómo leer esto">{unDia
                ? `Suma hora por hora del ${t.base.toLowerCase()} de ${t.pedido[1] === "órdenes" ? "las órdenes sumadas" : "los pedidos sumados"} del día.`
                : hayAnterior
                  ? `Suma día por día del ${t.base.toLowerCase()} contra los mismos días justo antes del periodo. Los días que aún no llegan no se dibujan.`
                  : `Suma día por día del ${t.base.toLowerCase()}. Sin comparación: antes del periodo todavía no llegaban ${t.pedido[1]} del portal.`}</ConInfo>
            </div>
            <CurvaAcumulada key={`${periodo.desde}|${periodo.hasta}`} titulo={unDia ? `${acum} por hora` : `${acum} por día`}
              pasos={pasos} actual={unDia ? "Este día" : "Este periodo"} anterior={unDia || !hayAnterior ? undefined : "Periodo anterior"} />
          </section>
        )}

        <TarjetaDetalle id="ag-estado" titulo={`Estado de ${t.pedido[1] === "órdenes" ? "las órdenes" : "los pedidos"} del portal`} resumen={cuantos(portal.length)}>
          {portal.length ? (
            <BarraApilada titulo={`${t.pedido[1].charAt(0).toUpperCase() + t.pedido[1].slice(1)} por estado`} partes={estados.map((e) => (
              { clave: e, etiqueta: e, valor: estado(e).length, detalle: cuantos(estado(e).length), serie: SERIE_ESTADO[e] }
            ))} />
          ) : <p className="vacio">No llegaron {t.pedido[1]} del portal en este periodo.</p>}
          {portal.length > 0 && perdidos.length > 0 && (
            <dl className="mini-cifras rappi-perdidas">
              {perdidos.map((e) => (
                <div key={e}>
                  <dt>{e === "Cancelado" ? (t.pedido[0] === "orden" ? "Canceladas" : "Cancelados") : "Con reclamo"}</dt>
                  <dd>{pesos(ventaDe(e))}</dd>
                  <dd className="mini-nota">{t.base} de {cuantos(estado(e).length)}; no suma a ventas</dd>
                </div>
              ))}
            </dl>
          )}
          <ConInfo titulo={`Estado de ${t.pedido[1]} del portal`} etiqueta="Cómo leer esto">{t.notaEstado}</ConInfo>
        </TarjetaDetalle>

        {graficaDia ?? <section className="seccion tablero-ancha" aria-labelledby="ag-diaria">
          <div className="seccion-cabecera">
            <h2 id="ag-diaria">{unDia ? `${t.base} por hora` : `${t.base} por día`}</h2>
            <ConInfo titulo={unDia ? `${t.base} por hora` : `${t.base} por día`} etiqueta="Cómo leer esto">{t.notaPorDia}</ConInfo>
          </div>
          {r.dias.length ? (
            <BarrasVerticales key={`${periodo.desde}|${periodo.hasta}`} titulo={unDia ? `${t.base} por hora` : `${t.base} por día`} dias={barras} />
          ) : <p className="vacio">Sin ventas sumadas en este periodo.</p>}
          {!unDia && turboTotal > 0 && <p className="serie-leyenda"><span>{t.nombre} normal</span><span data-serie="2">{t.nombre} Turbo{turboEstimado ? " (estimado en días de Dodo IS)" : ""}</span></p>}
        </section>}

        <section className="seccion" aria-labelledby="ag-semana">
          <div className="seccion-cabecera">
            <h2 id="ag-semana">Por día de la semana</h2>
            <ConInfo titulo="Por día de la semana" etiqueta="Cómo leer esto">{t.base} del periodo sumado por día de la semana; los días que se repiten más veces en el periodo pesan más.</ConInfo>
          </div>
          {r.dias.length ? <Grafica titulo={`${t.base} por día de la semana`} barras={semana} /> : <p className="vacio">Sin ventas sumadas en este periodo.</p>}
          {turboTotal > 0 && <p className="serie-leyenda"><span>{t.nombre} normal</span><span data-serie="2">{t.nombre} Turbo</span></p>}
        </section>

        <TarjetaDetalle ancho="doble" id="ag-hora" titulo="Venta por hora" resumen={hora.pico ? `Pico ${DIAS_SEMANA[hora.pico.dia - 1]} ${hora.pico.hora} h` : "—"}>
          {hora.horaMin !== null && hora.horaMax !== null
            ? <MapaCalor celdas={hora.celdas} horaMin={hora.horaMin} horaMax={hora.horaMax} />
            : <p className="vacio">Sin ventas sumadas en este periodo.</p>}
          <ConInfo titulo="Venta por hora" etiqueta="Cómo leer esto">{t.base} de {t.pedido[1] === "órdenes" ? "las órdenes sumadas" : "los pedidos sumados"}, por día de la semana y hora en que {t.pedido[0] === "orden" ? "llegó la orden" : "llegó el pedido"}.</ConInfo>
        </TarjetaDetalle>

        {extra}
      </div></div>
    </>
  );
}
