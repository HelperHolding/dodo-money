import { pesos, porcentaje } from "@/lib/formato";
import type { RenglonCuadre } from "@/lib/dodois/cuadreInventario";
import type { ResultadoCuadre } from "./cuadre";

/*
 * Corte y cuadre de inventario del mes, en el estilo Akton (docs/diseno/estilo-akton.md): indicadores, lectura numerada,
 * write-offs por insumo y el cuadre completo. El leakage positivo es lo que salió sin explicación; el negativo, entradas o
 * conteos que faltan.
 */
const num = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 });
const n = (x: number | null) => (x === null ? "—" : num.format(x));
const cuando = (t: string) => `${Number(t.slice(8, 10))}/${t.slice(5, 7)} ${t.slice(11, 16)}`;

function Kpi({ etiqueta, valor, pie, tono }: { etiqueta: string; valor: string; pie: string; tono?: "destacado" | "no" | "si" }) {
  return <div className="akton-kpi" data-tono={tono}><span className="akton-kpi-etiqueta">{etiqueta}</span><strong className="akton-kpi-valor">{valor}</strong><span className="akton-kpi-pie">{pie}</span></div>;
}

export function CuadreInventario({ r, mes }: { r: ResultadoCuadre; mes: string }) {
  if (r.estado !== "ok") return <p className={r.estado === "error" ? "aviso aviso-error" : "aviso"}>{r.mensaje}</p>;
  const { filas, totales: t } = r;
  const comprados = filas.filter((f) => !f.semielaborado && !f.revisar), semi = filas.filter((f) => f.semielaborado), revisar = filas.filter((f) => !f.semielaborado && f.revisar);
  const faltantes = comprados.filter((f) => (f.leakagePesos ?? 0) > 0).slice(0, 3);
  const negativos = comprados.filter((f) => (f.leakagePesos ?? 0) < 0);
  // Igual que el total de write-offs: sin los insumos por revisar (su unidad en Dodo IS no permite valuarlos).
  const bajas = filas.filter((f) => !f.revisar && f.bajasInsumo + f.bajasProducto > 0).sort((a, b) => (b.bajasPesos ?? 0) - (a.bajasPesos ?? 0));
  const pct = t.real > 0 ? t.faltante / t.real : null;
  return (
    <div className="akton">
      <section className="akton-kpis" aria-label="Indicadores del cuadre">
        <Kpi etiqueta="Inventario final" valor={pesos(t.valorFinal)} pie={`Conteo del ${cuando(r.final.terminado_en)}${t.sinCosto ? ` · ${t.sinCosto} insumos sin costo` : ""}${t.revisar ? ` · ${t.revisar} por revisar` : ""}`} />
        <Kpi etiqueta="Consumo real" valor={pesos(t.real)} pie={`Inicial + entradas − final · del ${cuando(r.inicial.terminado_en)}`} />
        <Kpi etiqueta="Leakage" valor={pesos(t.faltante)} tono="destacado" pie={`${porcentaje(pct)} del consumo real · salió sin explicación`} />
        <Kpi etiqueta="Faltan entradas" valor={pesos(-t.sobrante)} tono={t.sobrante < 0 ? "no" : undefined} pie={`${negativos.length} insumos salieron más de lo que había`} />
        <Kpi etiqueta="Write-offs" valor={pesos(t.bajas)} pie="Bajas de insumos y de producto terminado" />
      </section>
      {faltantes.length > 0 && (
        <section className="akton-lectura" aria-labelledby="cuadre-lectura">
          <span className="akton-lectura-numero" aria-hidden="true">1</span>
          <div>
            <h2 id="cuadre-lectura">Leakage de {mes}: {pesos(t.faltante)}</h2>
            <p>Lo concentran {faltantes.map((f, i) => <span key={f.id}>{i > 0 && (i === faltantes.length - 1 ? " y " : ", ")}{f.nombre} (<span className="akton-no">{n(f.leakage)} {f.unidad} · {pesos(f.leakagePesos ?? 0)}</span>)</span>)}.
              {negativos.length > 0 && <> Además, {negativos.length} insumos tienen consumo mayor a lo que había: revisa entradas sin capturar en Dodo IS o conteos mal hechos.</>}</p>
          </div>
        </section>
      )}
      {r.corregidos.length > 0 && <p className="aviso">Inventarios corregidos después de cerrados: {r.corregidos.join(" · ")}. El cuadre usa la versión corregida.</p>}

      <section className="akton-tabla-marco" aria-labelledby="t-bajas">
        <h2 id="t-bajas" className="akton-titulo">Write-offs por insumo</h2>
        <p className="akton-subtitulo">Bajas de insumos más los insumos de producto terminado dado de baja, valuados al costo del periodo.</p>
        <div className="tabla-contenedor"><table className="tabla tabla-tarjetas akton-tabla">
          <thead><tr><th>Insumo</th><th className="monto">Bajas de insumo</th><th className="monto">En producto terminado</th><th className="monto">Valor</th></tr></thead>
          <tbody>{bajas.slice(0, 25).map((f) => (
            <tr key={f.id} className="akton-fila"><td data-label="Insumo">{f.nombre}</td><td data-label="Bajas de insumo" className="monto">{n(f.bajasInsumo)} {f.unidad}</td>
              <td data-label="En producto terminado" className="monto">{n(f.bajasProducto)} {f.unidad}</td><td data-label="Valor" className="monto">{f.bajasPesos === null ? "Sin costo" : pesos(f.bajasPesos)}</td></tr>
          ))}</tbody>
        </table></div>
      </section>

      <section className="akton-tabla-marco" aria-labelledby="t-cuadre">
        <h2 id="t-cuadre" className="akton-titulo">Cuadre por insumo</h2>
        <p className="akton-subtitulo">Consumo real (inicial + entradas − final) contra lo explicado (venta, producción, personal, cancelados, defectos y bajas). Ordenado por el leakage de más valor.</p>
        <div className="tabla-contenedor"><table className="tabla tabla-tarjetas akton-tabla">
          <thead><tr><th>Insumo</th><th className="monto">Inicial</th><th className="monto">Entradas</th><th className="monto">Final</th><th className="monto">Consumo real</th><th className="monto">Explicado</th><th className="monto">Leakage</th><th className="monto">Leakage $</th><th className="akton-nota-celda">Notas</th></tr></thead>
          <tbody>{comprados.map((f) => <Fila key={f.id} f={f} />)}</tbody>
        </table></div>
      </section>

      {revisar.length > 0 && (
        <details className="seccion" open>
          <summary>Revisar datos en Dodo IS ({revisar.length}): fuera de los totales</summary>
          <p className="saldo-nota">Con estos datos no se puede cuadrar: receta o unidad mal configurada, entradas en otra unidad o un insumo que ya no se usa. Corrígelos en Dodo IS y el cuadre se recalcula solo.</p>
          <div className="tabla-contenedor"><table className="tabla tabla-tarjetas akton-tabla">
            <thead><tr><th>Insumo</th><th className="monto">Inicial</th><th className="monto">Entradas</th><th className="monto">Final</th><th className="monto">Explicado</th><th className="akton-nota-celda">Qué revisar</th></tr></thead>
            <tbody>{revisar.map((f) => <tr key={f.id} className="akton-fila"><td data-label="Insumo">{f.nombre} <small>({f.unidad})</small></td><td data-label="Inicial" className="monto">{n(f.inicial)}</td><td data-label="Entradas" className="monto">{n(f.entradas)}</td><td data-label="Final" className="monto">{n(f.final)}</td><td data-label="Explicado" className="monto">{n(f.explicado)}</td><td data-label="Qué revisar" className="akton-nota-celda"><div className="akton-nota"><p>{f.revisar}</p></div></td></tr>)}</tbody>
          </table></div>
        </details>
      )}
      {semi.length > 0 && (
        <details className="seccion">
          <summary>Semielaborados ({semi.length}): masas y lo que se prepara en tienda</summary>
          <p className="saldo-nota">No tienen compras, así que su consumo real no se calcula con entradas; se muestran conteos, consumo y bajas.</p>
          <div className="tabla-contenedor"><table className="tabla tabla-tarjetas akton-tabla">
            <thead><tr><th>Insumo</th><th className="monto">Inicial</th><th className="monto">Final</th><th className="monto">Venta</th><th className="monto">Bajas</th></tr></thead>
            <tbody>{semi.map((f) => <tr key={f.id} className="akton-fila"><td data-label="Insumo">{f.nombre}</td><td data-label="Inicial" className="monto">{n(f.inicial)} {f.unidad}</td><td data-label="Final" className="monto">{n(f.final)} {f.unidad}</td><td data-label="Venta" className="monto">{n(f.venta)}</td><td data-label="Bajas" className="monto">{n(f.bajasInsumo + f.bajasProducto)}</td></tr>)}</tbody>
          </table></div>
        </details>
      )}
      <footer className="akton-pie"><p>Conteos: inventarios de Dodo IS del {cuando(r.inicial.terminado_en)} y del {cuando(r.final.terminado_en)}. Entradas, consumo por tipo y bajas: Dodo IS en vivo para esa ventana. Costo sin IVA: entradas del periodo o, si no hubo, el costo del consumo. Kilos y litros en lugar de gramos y mililitros.</p></footer>
    </div>
  );
}

function Fila({ f }: { f: RenglonCuadre }) {
  const tono = f.leakage === null || f.leakage === 0 ? undefined : f.leakage > 0 ? "no" : "neg";
  const detalle = `Venta ${n(f.venta)} · producción ${n(f.produccion)} · personal ${n(f.personal)} · cancelados ${n(f.cancelados)} · defectos ${n(f.defectos)} · bajas ${n(f.bajasInsumo + f.bajasProducto)}`;
  return (
    <tr className="akton-fila">
      <td data-label="Insumo"><span className="celda-pila"><strong>{f.nombre}</strong><small className="akton-ref" title={detalle}>{f.unidad} · {detalle}</small></span></td>
      <td data-label="Inicial" className="monto">{n(f.inicial)}</td>
      <td data-label="Entradas" className="monto">{n(f.entradas)}</td>
      <td data-label="Final" className="monto">{n(f.final)}</td>
      <td data-label="Consumo real" className="monto">{n(f.real)}</td>
      <td data-label="Explicado" className="monto">{n(f.explicado)}</td>
      <td data-label="Leakage" className="monto akton-var" data-favorable={tono === "no" ? "no" : undefined}>{n(f.leakage)}</td>
      <td data-label="Leakage $" className="monto akton-var" data-favorable={tono === "no" ? "no" : undefined}>{f.leakagePesos === null ? "—" : pesos(f.leakagePesos)}</td>
      <td data-label="Notas" className="akton-nota-celda">{f.avisos.length > 0 && <div className="akton-nota"><p>{f.avisos.join(" · ")}</p></div>}</td>
    </tr>
  );
}
