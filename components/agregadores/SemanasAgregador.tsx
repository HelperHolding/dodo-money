import { BarrasVerticales } from "@/components/BarrasVerticales";
import { ConInfo } from "@/components/ConInfo";
import { fechaTexto, pesos, pesosRedondos, porcentaje } from "@/lib/formato";
import type { SemanaAgregador } from "@/lib/ventas/agregador";

const signo = (n: number | null) => (n === null ? "—" : `${n > 0 ? "+" : ""}${(n * 100).toFixed(1)} %`);
const tono = (n: number | null) => (n === null || n === 0 ? undefined : n > 0 ? "si" : "no");

/**
 * «Semanas», como en la pestaña Rappi de The Coffee y en estilo Akton: cifras de las semanas completas, lectura numerada,
 * venta y ticket por semana y la tabla Real / % / Var contra la semana anterior. Sale de la venta por día del calendario.
 */
export function SemanasAgregador({ semanas, nombre, base, pedido }: { semanas: readonly SemanaAgregador[]; nombre: string; base: string; pedido: [string, string] }) {
  if (!semanas.length) return <section className="seccion"><p className="vacio">Todavía no hay semanas completas con {pedido[1]} del portal de {nombre}.</p></section>;
  const venta = semanas.reduce((n, s) => n + s.venta, 0), pedidos = semanas.reduce((n, s) => n + s.pedidos, 0);
  const ultima = semanas[semanas.length - 1], mejor = semanas.reduce((m, s) => (s.venta > m.venta ? s : m), semanas[0]);
  const rango = (s: SemanaAgregador) => `${fechaTexto(s.desde)} – ${fechaTexto(s.hasta)}`;
  const promedio = venta / semanas.length;
  const lectura = [
    `La última semana (${rango(ultima)}) vendió ${pesos(ultima.venta)}${ultima.cambio === null ? "" : `, ${signo(ultima.cambio)} contra la anterior`}.`,
    `La mejor semana fue ${rango(mejor)} con ${pesos(mejor.venta)}.`,
    `En promedio se venden ${pesos(promedio)} por semana; la última está ${signo(promedio ? (ultima.venta - promedio) / promedio : null)} contra ese promedio.`,
    ultima.ticket !== null ? `El ticket de la última semana fue ${pesos(ultima.ticket)}.` : null,
  ].filter(Boolean) as string[];
  return (
    <>
      <section className="tablero-pantalla rappi-pantalla" aria-label="Resumen por semanas">
        <div className="indicadores-marco"><div className="indicadores">
          <div className="indicador"><span className="indicador-etiqueta">Venta ({semanas.length} {semanas.length === 1 ? "semana" : "semanas"})</span><strong className="indicador-valor">{pesosRedondos(venta)}</strong><span className="indicador-detalle">{base} de {pedido[1]} que suman, semanas completas de lunes a domingo.</span></div>
          <div className="indicador"><span className="indicador-etiqueta">{pedido[1].charAt(0).toUpperCase() + pedido[1].slice(1)}</span><strong className="indicador-valor">{pedidos.toLocaleString("es-MX")}</strong><span className="indicador-detalle">{(pedidos / semanas.length).toFixed(0)} por semana en promedio.</span></div>
          <div className="indicador"><span className="indicador-etiqueta">Ticket promedio</span><strong className="indicador-valor">{pedidos ? pesos(venta / pedidos) : "—"}</strong><span className="indicador-detalle">{base} entre {pedido[1]}.</span></div>
          <div className="indicador"><span className="indicador-etiqueta">Última semana</span><strong className="indicador-valor">{pesosRedondos(ultima.venta)}</strong><span className="indicador-cambio" data-favorable={tono(ultima.cambio)}>{signo(ultima.cambio)} contra la anterior</span><span className="indicador-detalle">{rango(ultima)}</span></div>
        </div></div>
      </section>
      <section className="seccion" aria-labelledby="sem-lectura">
        <h2 id="sem-lectura">Lo que dicen los números</h2>
        <ol className="lectura-numerada">{lectura.map((l) => <li key={l}>{l}</li>)}</ol>
      </section>
      <div className="tablero-graficas"><div className="tablero-rejilla">
        <section className="seccion tablero-ancha" aria-labelledby="sem-venta">
          <div className="seccion-cabecera"><h2 id="sem-venta">Venta por semana</h2><ConInfo titulo="Venta por semana" etiqueta="Cómo leer esto">{base} de cada semana completa (lunes a domingo). La semana en curso no entra; se ve en «Hoy en vivo» y en «Periodo».</ConInfo></div>
          <BarrasVerticales titulo="Venta por semana" dias={semanas.map((s) => ({ clave: s.desde, rotulo: String(Number(s.desde.slice(8))), valor: s.venta,
            detalle: `${rango(s)} · ${pesos(s.venta)} · ${s.pedidos} ${s.pedidos === 1 ? pedido[0] : pedido[1]}${s.cambio === null ? "" : ` · ${signo(s.cambio)}`}` }))} />
        </section>
        <section className="seccion tablero-ancha" aria-labelledby="sem-ticket">
          <div className="seccion-cabecera"><h2 id="sem-ticket">Ticket promedio por semana</h2><ConInfo titulo="Ticket promedio por semana" etiqueta="Cómo leer esto">{base} de la semana entre sus {pedido[1]}.</ConInfo></div>
          <BarrasVerticales titulo="Ticket promedio por semana" dias={semanas.map((s) => ({ clave: s.desde, rotulo: String(Number(s.desde.slice(8))), valor: s.ticket ?? 0,
            detalle: `${rango(s)} · ${s.ticket === null ? "sin ventas" : `ticket ${pesos(s.ticket)}`}` }))} />
        </section>
      </div></div>
      <section className="seccion" aria-labelledby="sem-detalle">
        <h2 id="sem-detalle">Detalle por semana</h2>
        <table className="tabla tabla-tarjetas">
          <thead><tr><th scope="col">Semana</th><th scope="col">Real</th><th scope="col">% del total</th><th scope="col">{pedido[1].charAt(0).toUpperCase() + pedido[1].slice(1)}</th><th scope="col">Ticket</th><th scope="col">Var. vs anterior</th></tr></thead>
          <tbody>{[...semanas].reverse().map((s) => (
            <tr key={s.desde}>
              <td data-label="Semana">{rango(s)}</td>
              <td data-label="Real" className="monto">{pesos(s.venta)}</td>
              <td data-label="% del total" className="monto">{porcentaje(venta ? s.venta / venta : null)}</td>
              <td data-label={pedido[1]} className="monto">{s.pedidos.toLocaleString("es-MX")}</td>
              <td data-label="Ticket" className="monto">{s.ticket === null ? "—" : pesos(s.ticket)}</td>
              <td data-label="Var. vs anterior" className="monto"><span className="variacion" data-favorable={tono(s.cambio)}>{signo(s.cambio)}</span></td>
            </tr>
          ))}</tbody>
        </table>
      </section>
    </>
  );
}
