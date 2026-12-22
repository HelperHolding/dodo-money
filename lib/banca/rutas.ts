/** Next entrega un arreglo si un parámetro se repite en la URL: cuenta el primero. */
export type Consulta = Record<string, string | string[] | undefined>;
export const unicos = (q: Consulta): Record<string, string | undefined> =>
  Object.fromEntries(Object.entries(q).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));

/** Las pantallas que había antes de las cuentas. */
export const esVistaAnterior = (vista?: string) => vista === "banregio" || vista === "conciliacion";

/** Direcciones de antes de las cuentas (`?vista=banregio|conciliacion`) → su lugar actual; null si no es una de ellas. */
export function rutaAnterior(q: Record<string, string | undefined>, cuentas: readonly { id: string }[], cuentaDeImportacion: string | null): string | null {
  if (!esVistaAnterior(q.vista)) return null;
  const id = [cuentaDeImportacion, q.cuenta].find((x) => cuentas.some((c) => c.id === x)) ?? (cuentas.length === 1 ? cuentas[0].id : null);
  const p = new URLSearchParams();
  if (id && q.vista === "banregio") p.set("pestana", "todos");
  for (const k of ["desde", "hasta"]) if (q[k]) p.set(k, q[k]!);
  return `/banca${id ? `/cuentas/${id}` : ""}${p.size ? `?${p}` : ""}`;
}
