/**
 * Inventarios (revisiones) de Dodo IS: cómo se guardan y qué se avisa. Funciones puras (sin red ni base).
 * Ruta: GET /dodopizza/inventory/revisions (sin /mx), máx. 14 días; ver docs/tecnica/inventarios-historicos-dodois.md.
 */

export type RevisionApi = {
  id: string; typeOfPeriodicity?: string | null; finishedAt: string; modifiedAt?: string | null; unitId: string;
  templateId?: string | null; templateName?: string | null;
  stockItems?: { id: string; name: string; measurementUnit?: string | null; quantity: number | null; corrections?: unknown[] }[];
};
export type FilaInventario = {
  id: string; sucursal_id: string; unit_id: string; plantilla: string | null; periodicidad: string | null;
  terminado_en: string; modificado_en: string | null; insumos: number; con_existencia: number;
  renglones: { id: string; nombre: string; unidad: string | null; cantidad: number; correcciones: number }[];
};
export type InventarioGuardado = { id: string; sucursal_id: string; terminado_en: string; insumos: number; con_existencia: number; plantilla: string | null };

/**
 * Días hacia atrás que revisa el cron de la noche: los inventarios se corrigen días después (el de cierre de noviembre
 * se corrigió el 7 de diciembre), así que se vuelven a traer los de las últimas semanas. A mano se trae desde la apertura.
 */
export const DIAS_INVENTARIOS = 45;
/** Primer inventario de La Calma en Dodo IS (28 sep 2026): «Actualizar ahora» trae desde aquí. */
export const INICIO_INVENTARIOS = "2026-09-15";

const dia = (f: string, n: number) => new Date(Date.parse(`${f}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Ventanas de hasta 14 días (lo que admite la API) desde `desde` hasta hoy incluido; `to` es el día siguiente a las 00:00. */
export function ventanasInventarios(hoy: string, desde = dia(hoy, -(DIAS_INVENTARIOS - 1))) {
  const v: { from: string; to: string }[] = [];
  for (let d = desde; d <= hoy; d = dia(d, 14)) { const h = dia(d, 13) < hoy ? dia(d, 13) : hoy; v.push({ from: `${d}T00:00:00`, to: `${dia(h, 1)}T00:00:00` }); }
  return v;
}

/** Una revisión de la API como renglón de `inventarios_dodo`. Un insumo repetido por ubicación se conserva tal cual. */
export function traducirRevision(r: RevisionApi, sucursalId: string): FilaInventario {
  const items = r.stockItems ?? [];
  return {
    id: r.id, sucursal_id: sucursalId, unit_id: r.unitId,
    plantilla: r.templateName?.trim() || null, periodicidad: r.typeOfPeriodicity ?? null,
    terminado_en: r.finishedAt, modificado_en: r.modifiedAt ?? null,
    insumos: items.length, con_existencia: items.filter((i) => Number(i.quantity ?? 0) > 0).length,
    renglones: items.map((i) => ({ id: i.id, nombre: i.name, unidad: i.measurementUnit ?? null, cantidad: Number(i.quantity ?? 0), correcciones: i.corrections?.length ?? 0 })),
  };
}

/**
 * Cierre de mes: un inventario que termina entre el último día del mes a las 12:00 y el día 2 del siguiente al cierre
 * del día (en La Calma se hace la madrugada del día 1). Devuelve las sucursales con inventarios que, a partir del día 2,
 * no tienen el cierre del mes anterior. Una sucursal sin ningún inventario aún (apertura) no se avisa.
 */
export function cierresFaltantes(inventarios: readonly InventarioGuardado[], sucursales: readonly { id: string; nombre: string }[], hoy: string) {
  if (Number(hoy.slice(8, 10)) < 2) return [];
  const inicioMes = `${hoy.slice(0, 7)}-01`;
  const ultimo = dia(inicioMes, -1);
  const mes = ultimo.slice(0, 7);
  const desde = `${ultimo}T12:00:00`, hasta = `${dia(inicioMes, 1)}T23:59:59`;
  return sucursales
    .filter((s) => inventarios.some((i) => i.sucursal_id === s.id && i.terminado_en < `${inicioMes}T00:00:00`))
    .filter((s) => !inventarios.some((i) => i.sucursal_id === s.id && i.terminado_en >= desde && i.terminado_en <= hasta))
    .map((s) => ({ sucursal_id: s.id, sucursal: s.nombre, mes }));
}

export type AvisoInventario = { clave: string; tipo: "nuevo" | "falta_cierre"; titulo: string; detalle: string; ruta: string };

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const fechaHora = (t: string) => {
  const [f, h] = t.split("T");
  return `${Number(f.slice(8, 10))} de ${MESES[Number(f.slice(5, 7)) - 1]}, ${h.slice(0, 5)}`;
};

/** Lo que falta avisar por un canal: inventarios nuevos (de los últimos 14 días) y cierres faltantes. */
export function avisosInventario(
  inventarios: readonly InventarioGuardado[], faltantes: ReturnType<typeof cierresFaltantes>,
  nombres: ReadonlyMap<string, string>, entregados: ReadonlySet<string>, hoy: string,
): AvisoInventario[] {
  const desde = `${dia(hoy, -14)}T00:00:00`;
  const nuevos = inventarios
    .filter((i) => i.terminado_en >= desde && !entregados.has(`inv:${i.id}`))
    .sort((a, b) => a.terminado_en.localeCompare(b.terminado_en))
    .map((i): AvisoInventario => ({
      clave: `inv:${i.id}`, tipo: "nuevo",
      titulo: `Inventario terminado · ${nombres.get(i.sucursal_id) ?? "Sucursal"}`,
      detalle: `${fechaHora(i.terminado_en)} · ${i.insumos} insumos (${i.con_existencia} con existencia)${i.plantilla ? ` · ${i.plantilla}` : ""}`,
      ruta: `/finanzas/inventarios?sucursal=${i.sucursal_id}`,
    }));
  const faltan = faltantes
    .filter((f) => !entregados.has(`falta:${f.sucursal_id}:${f.mes}`))
    .map((f): AvisoInventario => ({
      clave: `falta:${f.sucursal_id}:${f.mes}`, tipo: "falta_cierre",
      titulo: `Falta el inventario de cierre · ${f.sucursal}`,
      detalle: `No hay inventario terminado en Dodo IS entre el último día de ${MESES[Number(f.mes.slice(5, 7)) - 1]} y el día 2.`,
      ruta: `/finanzas/inventarios?sucursal=${f.sucursal_id}`,
    }));
  return [...faltan, ...nuevos];
}

const CLAVE_INVENTARIO = /^(inv:[0-9a-f]{32}|falta:[0-9a-f-]{36}:[0-9]{4}-[0-9]{2})$/;
/** Separa las claves que confirma n8n: las de inventario van a su propia tabla; las demás, al calendario de cumplimiento. */
export const separarClaves = (claves: readonly unknown[]) => ({
  inventario: claves.filter((c): c is string => typeof c === "string" && CLAVE_INVENTARIO.test(c)),
  resto: claves.filter((c) => !(typeof c === "string" && CLAVE_INVENTARIO.test(c))),
});
