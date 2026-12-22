"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { montoCorto, type SerieAnios } from "@/lib/ventas/ventasFijas";

/**
 * Barras verticales con el monto corto escrito encima (de lado, para que no se encimen) y una leyenda por año que
 * prende y apaga cada año. El monto exacto se lee arriba al pasar el mouse o tocar una barra. Un periodo sin datos queda
 * vacío; el periodo en curso va rayado. `inicial` dice qué años arrancan prendidos (por defecto, todos).
 */
export function GraficaAnios({ titulo, eje, serie, inicial }: {
  titulo: string; eje: string; serie: SerieAnios; inicial?: readonly number[];
}) {
  const [prendidos, setPrendidos] = useState<number[]>(() => {
    const i = (inicial ?? serie.anios).filter((a) => serie.anios.includes(a));
    return i.length ? [...i] : serie.anios.slice(-1);
  });
  // Al apagar un año se quitan sus barras: en semanas el eje se conserva; en la línea de tiempo por mes se van sus meses.
  // Color por año: el más reciente con el color de la marca y los anteriores con los demás de la serie.
  const color = (anio: number) => Math.min(4, serie.anios.length - serie.anios.indexOf(anio));
  const grupos = useMemo(() => serie.grupos
    .map((g) => ({ ...g, barras: g.barras.filter((b) => prendidos.includes(b.anio)) }))
    .filter((g) => g.barras.length), [serie, prendidos]);
  const max = Math.max(0, ...grupos.flatMap((g) => g.barras.map((b) => b.valor ?? 0)));
  const todas = grupos.flatMap((g) => g.barras);
  const porDefecto = todas.find((b) => b.enCurso && b.valor !== null) ?? [...todas].reverse().find((b) => b.valor !== null);
  const [elegida, setElegida] = useState<string | null>(null);
  const detalle = todas.find((b) => `${b.anio}|${b.detalle}` === elegida)?.detalle ?? porDefecto?.detalle ?? "Sin ventas registradas.";
  const cambiar = (anio: number) => setPrendidos((p) => p.includes(anio) ? (p.length > 1 ? p.filter((a) => a !== anio) : p) : [...p, anio].sort((a, b) => a - b));
  const porGrupo = Math.max(1, ...grupos.map((g) => g.barras.length));
  // Si no cabe, la gráfica abre recorrida hasta lo más reciente (a la derecha), que es lo que se viene a ver.
  const marco = useRef<HTMLDivElement>(null);
  useEffect(() => { const m = marco.current; if (m) m.scrollLeft = m.scrollWidth; }, [grupos]);

  if (!serie.anios.length) return <p className="vacio">Sin ventas registradas.</p>;
  return (
    <div className="grafica-anios">
      <div className="grafica-anios-cabecera">
        <p className="grafica-anios-detalle" aria-live="polite">{detalle}</p>
        <div className="grafica-anios-leyenda" role="group" aria-label={`Años de ${titulo}`}>
          {serie.anios.map((a) => (
            <button key={a} type="button" aria-pressed={prendidos.includes(a)} onClick={() => cambiar(a)}
              title={prendidos.includes(a) ? (prendidos.length > 1 ? `Ocultar ${a}` : "Debe quedar al menos un año") : `Mostrar ${a}`}>
              <span className="grafica-anios-muestra" data-serie={color(a)} aria-hidden="true" />{a}
            </button>
          ))}
        </div>
      </div>
      <div className="grafica-anios-marco" ref={marco}>
        <div className="grafica-anios-lienzo" role="group" aria-label={titulo} style={{ minWidth: grupos.length * (porGrupo * 12 + 3) }}>
          <div className="grafica-anios-barras">
            {grupos.map((g) => (
              <div key={g.clave} className="grafica-anios-grupo">
                {g.barras.map((b) => {
                  const clave = `${b.anio}|${b.detalle}`;
                  return (
                    <button key={b.anio} type="button" aria-label={b.detalle} aria-pressed={elegida === clave} disabled={b.valor === null}
                      onMouseEnter={() => setElegida(clave)} onFocus={() => setElegida(clave)} onClick={() => setElegida(clave)}>
                      {b.valor !== null && <>
                        <span className="grafica-anios-monto">{montoCorto(b.valor)}</span>
                        <span className="grafica-anios-barra" data-serie={color(b.anio)} data-en-curso={b.enCurso ? "si" : undefined}
                          style={{ height: `${max > 0 ? Math.max(1, (b.valor / max) * 100) : 0}%` }} />
                      </>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="grafica-anios-rotulos" aria-hidden="true">
            {/* Con muchas columnas (las semanas), un rótulo sí y uno no para que los números no se encimen. */}
            {grupos.map((g, i) => <span key={g.clave}>{grupos.length <= 30 || i % 2 === 0 ? g.rotulo : ""}</span>)}
          </div>
        </div>
      </div>
      <p className="grafica-anios-eje" aria-hidden="true">{eje}</p>
    </div>
  );
}
