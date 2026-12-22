"use client";

import { useState } from "react";
import { porcentaje } from "@/lib/formato";
import { rebanadasDona } from "@/lib/ventas/tablero";
import type { ParteApilada } from "@/components/BarraApilada";

/** Rebanada de pastel en SVG (radio 20, centro 21,21), de `inicio` a `inicio + fraccion` en sentido del reloj desde arriba. */
function rebanada(inicio: number, fraccion: number) {
  const punto = (f: number) => {
    const a = 2 * Math.PI * f - Math.PI / 2;
    return `${(21 + 20 * Math.cos(a)).toFixed(3)} ${(21 + 20 * Math.sin(a)).toFixed(3)}`;
  };
  return `M21 21 L${punto(inicio)} A20 20 0 ${fraccion > 0.5 ? 1 : 0} 1 ${punto(inicio + fraccion)} Z`;
}

/**
 * Pastel con su leyenda (concepto, % y detalle escrito), con los mismos colores por serie y la misma leyenda que
 * BarraApilada: el color nunca es la única pista. Pasar el mouse por una rebanada o por su renglón resalta los dos. Con
 * una sola parte con valor es un círculo completo; sin valores, avisa.
 */
export function Pastel({ titulo, partes, vacio = "Sin datos en el periodo." }: { titulo: string; partes: readonly ParteApilada[]; vacio?: string }) {
  const [activa, setActiva] = useState<string | null>(null);
  const rebanadas = rebanadasDona(partes);
  const total = partes.reduce((n, p) => n + Math.max(0, p.valor), 0);
  const parte = (v: number) => (total > 0 ? Math.max(0, v) / total : null);
  const resaltar = (clave: string) => ({ onPointerEnter: () => setActiva(clave), onPointerLeave: () => setActiva(null) });
  const tenue = (clave: string) => (activa && activa !== clave ? "si" : undefined);
  const serie = (clave: string) => partes.find((p) => p.clave === clave)?.serie;
  return (
    <div className="pastel">
      <h3>{titulo}</h3>
      {!rebanadas.length ? <p className="vacio">{vacio}</p> : (
        <div className="pastel-cuerpo">
          <svg className="pastel-svg" viewBox="0 0 42 42" role="img"
            aria-label={`${titulo}: ${partes.filter((p) => p.valor > 0).map((p) => `${p.etiqueta} ${porcentaje(parte(p.valor))}`).join(", ")}`}>
            {rebanadas.map((r) => rebanadas.length === 1
              ? <circle key={r.clave} cx="21" cy="21" r="20" data-serie={serie(r.clave)} data-tenue={tenue(r.clave)} {...resaltar(r.clave)} />
              : <path key={r.clave} d={rebanada(r.inicio, r.fraccion)} data-serie={serie(r.clave)} data-tenue={tenue(r.clave)} {...resaltar(r.clave)} />)}
          </svg>
          <ul className="apilada-leyenda">
            {partes.filter((p) => p.valor > 0).map((p) => (
              <li key={p.clave} data-tenue={tenue(p.clave)} {...resaltar(p.clave)}>
                <span className="apilada-muestra" data-serie={p.serie} aria-hidden="true" />
                <span className="apilada-etiqueta">{p.etiqueta}</span>
                {p.detalle && <span className="apilada-detalle">{p.detalle}</span>}
                <strong>{porcentaje(parte(p.valor))}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
