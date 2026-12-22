/** Lista de movimientos de una cuenta (puro): filtros en la URL, páginas y renglones agrupados. */
import type { MovimientoBanco, Sugerencia } from "./conciliacion";

export const POR_PAGINA = 50;
export const PESTANAS = ["pendientes", "categorizados", "todos"] as const;
export type Filtros = { pestana: (typeof PESTANAS)[number]; desde: string; hasta: string; q: string; pagina: number };

const fecha = (v?: string) =>
  v && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v ? v : "";

/** Next entrega un arreglo si el parámetro se repite en la URL: cuenta el primero. */
export function leerFiltros(q: Record<string, string | string[] | undefined>): Filtros {
  const uno = (k: string) => { const v = q[k]; return Array.isArray(v) ? v[0] : v; };
  return {
    pestana: PESTANAS.find((p) => p === uno("pestana")) ?? "pendientes", desde: fecha(uno("desde")), hasta: fecha(uno("hasta")),
    // Postgres rechaza un NUL dentro del texto.
    q: (uno("q") ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 100),
    pagina: Math.max(1, Math.min(10000, Number.parseInt(uno("pagina") ?? "1", 10) || 1)),
  };
}

export function queryDe(f: Filtros, extra: Record<string, string> = {}) {
  const p = new URLSearchParams();
  if (f.pestana !== "pendientes") p.set("pestana", f.pestana);
  for (const k of ["desde", "hasta", "q"] as const) if (f[k]) p.set(k, f[k]);
  if (f.pagina > 1) p.set("pagina", String(f.pagina));
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  return p.toString();
}

export const paginaValida = (pagina: number, total: number, por = POR_PAGINA) => Math.min(pagina, Math.max(1, Math.ceil(total / por)));

/**
 * Filtro `or` de PostgREST. Se escapan los comodines de LIKE y después las comillas y diagonales del valor.
 * PostgREST cambia todo `*` por `%` sin forma de escaparlo: se busca como `_` (un carácter cualquiera), lo más cercano a literal.
 */
export function filtroBusqueda(texto: string) {
  const patron = `%${texto.replace(/[\\%_]/g, "\\$&").replace(/\*/g, "_")}%`.replace(/[\\"]/g, "\\$&");
  return `descripcion.ilike."${patron}",referencia.ilike."${patron}"`;
}

export type Estado = "Coincidencia" | "Reconocido" | "Sin categorizar" | "Emparejado" | "Categorizado";
export type Renglon = { id: string; fecha: string; descripcion: string; referencia: string; importe: number; movimientos: string[]; estado: Estado };

/** Un renglón por movimiento o por grupo sugerido. `conocidos` incluye a los miembros de un grupo que cayeron en otra página. */
export function renglones(movs: readonly MovimientoBanco[], sugerencias: readonly Sugerencia[], conciliados: ReadonlyMap<string, { creado: boolean }>,
  conocidos: readonly MovimientoBanco[] = movs): Renglon[] {
  const porId = new Map([...conocidos, ...movs].map((m) => [m.id, m])), vistos = new Set<string>(), out: Renglon[] = [];
  const de = new Map(sugerencias.flatMap((s) => s.movimientos.map((id) => [id, s] as const)));
  for (const m of movs) {
    if (vistos.has(m.id)) continue;
    const c = conciliados.get(m.id), s = c ? undefined : de.get(m.id), movimientos = s?.movimientos ?? [m.id];
    movimientos.forEach((id) => vistos.add(id));
    // El grupo se presenta con su movimiento principal (el depósito o la comisión, no su IVA).
    const principal = porId.get(movimientos[0]) ?? m;
    const importe = movimientos.reduce((t, id) => t + (porId.get(id)?.abono ?? 0) - (porId.get(id)?.cargo ?? 0), 0);
    out.push({
      id: principal.id, fecha: principal.fecha, descripcion: principal.descripcion, referencia: principal.referencia, importe: Math.round(importe * 100) / 100, movimientos,
      estado: c ? (c.creado ? "Categorizado" : "Emparejado") : s ? (s.documentos.length ? "Coincidencia" : "Reconocido") : "Sin categorizar",
    });
  }
  return out;
}
