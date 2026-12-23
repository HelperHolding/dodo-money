"use client";

import { useState, type ReactNode } from "react";
import { diasConEtiqueta } from "@/lib/ventas/tablero";

/** `alerta` pinta la barra en rojo (p. ej. una hora con cocina lenta). `parte` es la porción de `valor` que se pinta
 * abajo con el segundo color (p. ej. Rappi Turbo dentro de la venta Rappi). */
export type BarraDia = { clave: string; rotulo: string; valor: number; detalle: string; alerta?: boolean; parte?: number;
  /** Tramos apilados de abajo hacia arriba con el color de su serie (p. ej. Rappi, Turbo y Uber Eats); suman `valor`. */
  partes?: readonly { valor: number; serie: 1 | 2 | 3 | 4 }[] };

/**
 * Venta por día en barras verticales. Arriba se lee el detalle del día elegido (al inicio, el más alto);
 * tocar o pasar el mouse por una barra lo cambia, para que funcione igual en celular que en computadora.
 */
export function BarrasVerticales({ titulo, dias }: { titulo: string; dias: readonly BarraDia[] }) {
  const max = Math.max(0, ...dias.map((d) => d.valor));
  const masAlto = dias.findIndex((d) => d.valor === max);
  const [elegido, setElegido] = useState(masAlto);
  const rotulos = diasConEtiqueta(dias.length);
  const separacion = dias.length > 31 ? 1 : dias.length > 14 ? 3 : 8;
  if (!dias.length) return null;
  return (
    <div className="barras-v-contenedor">
      <p className="barras-v-detalle" aria-live="polite">{dias[elegido]?.detalle}</p>
      <div className="barras-v" role="group" aria-label={titulo} style={{ gap: separacion }}>
        {dias.map((d, i) => (
          <button key={d.clave} type="button" aria-pressed={i === elegido} aria-label={d.detalle}
            onClick={() => setElegido(i)} onMouseEnter={() => setElegido(i)}>
            <span data-max={i === masAlto ? "si" : undefined} data-alerta={d.alerta ? "si" : undefined} style={{ height: `${max > 0 ? (d.valor / max) * 100 : 0}%` }}>
              {d.parte ? <i className="barras-v-parte" style={{ height: `${d.valor > 0 ? Math.min(100, (d.parte / d.valor) * 100) : 0}%` }} /> : null}
              {d.partes && d.valor > 0 ? d.partes.reduce<{ abajo: number; tramos: ReactNode[] }>((acc, p, k) => {
                const alto = Math.max(0, (p.valor / d.valor) * 100);
                if (alto > 0) acc.tramos.push(<i key={k} className="barras-v-tramo" data-serie={p.serie} style={{ bottom: `${acc.abajo}%`, height: `${alto}%` }} />);
                acc.abajo += alto;
                return acc;
              }, { abajo: 0, tramos: [] }).tramos : null}
            </span>
          </button>
        ))}
      </div>
      <div className="barras-v-rotulos" aria-hidden="true" style={{ gap: separacion }}>
        {dias.map((d, i) => <span key={d.clave}>{rotulos[i] ? d.rotulo : ""}</span>)}
      </div>
    </div>
  );
}
