// Proyectos internos (HD-30): RH, Marketing… Un proyecto agrupa tareas DODO y puede depender de una o varias aperturas.
// @ts-expect-error Node strip-types requiere extensión explícita.
import { abierta, type Tarea } from "./tareas.ts";

export type AperturaLigada = { id: string; nombre: string; desde: string; hasta: string };
/** Una fila de `proyectos_internos_visibles`. Los conteos son de las tareas que puede ver quien consulta. */
export type ProyectoInterno = {
  id: string; nombre: string; descripcion: string | null; responsable_id: string; responsable: string; archivado: boolean; revision: number;
  total: number; hechas: number; vencidas: number; proxima: string | null; aperturas: AperturaLigada[];
};

export const VISTAS_PROYECTO = { checklist: "Checklist", calendario: "Calendario", responsables: "Por responsable" } as const;
export type VistaProyecto = keyof typeof VISTAS_PROYECTO;
export const leerVistaProyecto = (v: string | undefined): VistaProyecto => (v && Object.hasOwn(VISTAS_PROYECTO, v) ? (v as VistaProyecto) : "checklist");

/** Porcentaje de tareas hechas; null si el proyecto todavía no tiene tareas. */
export const avance = (p: Pick<ProyectoInterno, "total" | "hechas">) => (p.total ? Math.round((p.hechas / p.total) * 100) : null);

/** «Faltan 19 días», «Hoy» o «Fecha pasada», contra el primer día objetivo de la apertura. */
export function faltanPara(desde: string, hoy: string): string {
  const n = Math.round((Date.parse(`${desde}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 864e5);
  return n < 0 ? "Fecha pasada" : n === 0 ? "Hoy" : n === 1 ? "Falta 1 día" : `Faltan ${n} días`;
}

export type GrupoResponsable = { id: string; nombre: string; abiertas: Tarea[]; hechas: number; vencidas: number };
/** Una fila por persona con tareas en el proyecto; primero quien tiene más vencidas y luego más abiertas. */
export function porResponsable(ts: Tarea[], hoy: string): GrupoResponsable[] {
  const m = new Map<string, GrupoResponsable>();
  for (const t of ts) {
    if (t.estado === "cancelada") continue;
    const g = m.get(t.asignado_a) ?? { id: t.asignado_a, nombre: t.asignado, abiertas: [], hechas: 0, vencidas: 0 };
    if (abierta(t.estado)) { g.abiertas.push(t); if (t.vence && t.vence < hoy) g.vencidas++; } else g.hechas++;
    m.set(t.asignado_a, g);
  }
  return [...m.values()].sort((a, b) => b.vencidas - a.vencidas || b.abiertas.length - a.abiertas.length || a.nombre.localeCompare(b.nombre));
}
