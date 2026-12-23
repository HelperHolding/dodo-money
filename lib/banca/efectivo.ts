/** Efectivo de las sucursales para Banca (HD-21): bóveda y caja chica, según los saldos que ya lleva la app. */
export type SaldoCaja = { sucursal_id: string; tipo: string; saldo: number | string };
export type EfectivoSucursal = { id: string; nombre: string; boveda: number; cajaChica: number; total: number };
export type ResumenEfectivo = { filas: EfectivoSucursal[]; sinEfectivo: string[]; boveda: number; cajaChica: number; total: number };

const centavos = (n: number | string) => Math.round(Number(n) * 100);

/** Un renglón por sucursal con dinero; las que están en ceros solo se nombran. La morralla («cambios») no se suma. */
export function resumenEfectivo(saldos: readonly SaldoCaja[], sucursales: readonly { id: string; nombre: string }[]): ResumenEfectivo {
  const suma = (id: string, tipo: string) => saldos.reduce((s, c) => (c.sucursal_id === id && c.tipo === tipo ? s + centavos(c.saldo) : s), 0);
  const todas = [...sucursales].sort((a, b) => a.nombre.localeCompare(b.nombre, "es-MX", { numeric: true }))
    .map((s) => ({ id: s.id, nombre: s.nombre, boveda: suma(s.id, "boveda"), cajaChica: suma(s.id, "caja_chica") }));
  const con = todas.filter((s) => s.boveda !== 0 || s.cajaChica !== 0);
  const boveda = con.reduce((s, f) => s + f.boveda, 0), cajaChica = con.reduce((s, f) => s + f.cajaChica, 0);
  return {
    filas: con.map((f) => ({ ...f, boveda: f.boveda / 100, cajaChica: f.cajaChica / 100, total: (f.boveda + f.cajaChica) / 100 })),
    sinEfectivo: todas.filter((s) => s.boveda === 0 && s.cajaChica === 0).map((s) => s.nombre),
    boveda: boveda / 100, cajaChica: cajaChica / 100, total: (boveda + cajaChica) / 100,
  };
}

/** Suma de las cuentas con saldo reportado y las fechas de esos reportes: cada cuenta puede ir a un día distinto. */
export function resumenBancos(cuentas: readonly { saldo_final: number | string | null; ultima_fecha: string | null }[]) {
  const con = cuentas.filter((c) => c.saldo_final !== null);
  const fechas = con.flatMap((c) => (c.ultima_fecha ? [c.ultima_fecha] : [])).sort();
  return { total: con.reduce((s, c) => s + centavos(c.saldo_final!), 0) / 100, cuentas: con.length, sinSaldo: cuentas.length - con.length,
    desde: fechas[0] ?? null, hasta: fechas.at(-1) ?? null };
}
