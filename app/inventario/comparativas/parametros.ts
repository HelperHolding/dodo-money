/**
 * Parámetros de Inventario → Comparativas (página y descarga): vista, sucursal y meses, con valores por omisión.
 * Solo meses cerrados: el más reciente es el anterior al actual.
 */
export type Vista = "meses" | "sucursales" | "cuadre";
export const VISTAS: Record<Vista, string> = { meses: "Mes contra mes", sucursales: "Sucursal contra sucursal", cuadre: "Corte y cuadre" };

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const restar = (mes: string, n: number) => { const [a, m] = mes.split("-").map(Number); return new Date(Date.UTC(a, m - 1 - n, 1)).toISOString().slice(0, 7); };

export function leerComparativa<S extends { id: string }>(
  q: Record<string, string | undefined>, sucursales: readonly S[], sucursalUsuario: string | null, hoy = new Date().toISOString().slice(0, 10),
) {
  const vista: Vista = q.vista === "sucursales" || q.vista === "cuadre" ? q.vista : q.tipo === "sucursales" || q.tipo === "cuadre" ? q.tipo : "meses";
  const ultimo = restar(hoy.slice(0, 7), 1);
  const mes = MES.test(q.mes ?? "") && q.mes! <= ultimo ? q.mes! : ultimo;
  const mesAntes = MES.test(q.antes ?? "") && q.antes! < mes ? q.antes! : restar(mes, 1);
  const sucursal = sucursales.find((s) => s.id === q.sucursal) ?? sucursales.find((s) => s.id === sucursalUsuario) ?? sucursales[0] ?? null;
  return { vista, mes, mesAntes, ultimo, sucursal, sucursales: [...sucursales] };
}

/** Parámetros para la URL de la página o de la descarga. */
export const paramsComparativa = (p: { vista: Vista; mes: string; mesAntes: string; sucursal: { id: string } | null }) => ({
  mes: p.mes, ...(p.vista === "meses" ? { antes: p.mesAntes } : {}), ...(p.vista !== "sucursales" && p.sucursal ? { sucursal: p.sucursal.id } : {}),
});
