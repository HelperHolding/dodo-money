import { BASE } from "@/lib/ruta";
import { textoCelda, type Reporte } from "@/lib/inventarioReportes";

/** Botones de descarga de un reporte: Excel, PDF y CSV, con los mismos parámetros que la pantalla. */
export function Descargas({ params }: { params: Record<string, string> }) {
  const liga = (formato: string) => `${BASE}/inventario/descargar?${new URLSearchParams({ ...params, formato })}`;
  return (
    <span className="acciones">
      <a className="boton" href={liga("xlsx")} download>Excel</a>
      <a className="boton boton-secundario" href={liga("pdf")} download>PDF</a>
      <a className="boton boton-secundario" href={liga("csv")} download>CSV</a>
    </span>
  );
}

/**
 * Un reporte en tarjetas (sin deslizar de lado): la primera columna es el título de la tarjeta y las demás van como datos.
 * Con `limite` se muestran los primeros renglones y se avisa que el resto está en la descarga.
 */
export function TarjetasReporte({ reporte, limite }: { reporte: Reporte; limite?: number }) {
  const filas = limite ? reporte.filas.slice(0, limite) : reporte.filas;
  const [, ...columnas] = reporte.columnas;
  return (
    <section className="seccion">
      {reporte.totales && (
        <p>{reporte.totales.map((v, i) => (v === null || i === 0 ? null : <span key={i}>{i > 1 ? " · " : ""}{reporte.columnas[i].titulo}: <strong>{textoCelda(v, reporte.columnas[i].tipo)}</strong></span>))}</p>
      )}
      {!filas.length ? <p className="vacio">Sin renglones.</p> : (
        <ul className="lista-filas" style={{ "--columnas": 2 } as React.CSSProperties}>
          {filas.map((f, n) => (
            <li key={n} className="fila">
              <div className="fila-nombre"><strong>{String(f[0] ?? "")}</strong></div>
              <div className="fila-datos">
                {columnas.map((c, i) => f[i + 1] === null ? null : <span key={c.titulo}>{c.titulo}: {textoCelda(f[i + 1], c.tipo)}</span>)}
              </div>
            </li>
          ))}
        </ul>
      )}
      {limite && reporte.filas.length > limite && <small>Se muestran {limite} de {reporte.filas.length} renglones; el resto está en la descarga.</small>}
    </section>
  );
}
