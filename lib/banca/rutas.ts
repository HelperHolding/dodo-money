/** Next entrega un arreglo si un parámetro se repite en la URL: cuenta el primero. */
export type Consulta = Record<string, string | string[] | undefined>;
export const unicos = (q: Consulta): Record<string, string | undefined> =>
  Object.fromEntries(Object.entries(q).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));

/** Direcciones de antes de las cuentas (`?vista=banregio|conciliacion`) → su lugar actual; null si no es una de ellas. */
export function rutaAnterior(q: Record<string, string | undefined>, cuentas: readonly { id: string }[], cuentaDeImportacion: string | null): string | null {
  if (q.vista !== "banregio" && q.vista !== "conciliacion") return null;
  const id = [cuentaDeImportacion, q.cuenta].find((x) => cuentas.some((c) => c.id === x)) ?? (cuentas.length === 1 ? cuentas[0].id : null);
  if (!id) return "/banca";
  const p = new URLSearchParams();
  if (q.vista === "banregio") p.set("pestana", "todos");
  for (const k of ["desde", "hasta"]) if (q[k]) p.set(k, q[k]!);
  return `/banca/cuentas/${id}${p.size ? `?${p}` : ""}`;
}
