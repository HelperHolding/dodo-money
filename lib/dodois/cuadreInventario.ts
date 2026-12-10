/**
 * Cuadre de inventario por insumo entre dos conteos físicos de Dodo IS (revisiones): lo que salió del inventario contra
 * lo que lo explica. Funciones puras (sin red ni base); ver docs/tecnica/cuadre-inventario.md.
 *
 *   consumo real = inicial + entradas − final
 *   explicado    = venta + producción + comida de personal + cancelados + defectos + bajas (insumos y producto terminado)
 *   leakage      = consumo real − explicado   (positivo: salió sin explicación; negativo: faltan entradas o el conteo está mal)
 */

export type Conteo = { id: string; nombre: string; unidad: string | null; cantidad: number };
export type Entrada = { id: string; nombre: string; unidad: string | null; cantidad: number; importeSinIva: number };
export type Consumo = { id: string; nombre: string; unidad: string | null; tipo: string; cantidad: number; costoSinIva: number };
export type Baja = { id: string; nombre: string; unidad: string | null; cantidad: number; origen: "insumo" | "producto" };

/** Unidad base y factor: los gramos se cuentan en kg y los ml en litros, para poder sumar conteo, entradas y consumo. */
const BASE: Record<string, [string, number]> = {
  gram: ["kg", 0.001], g: ["kg", 0.001], kilogram: ["kg", 1], kg: ["kg", 1],
  milliliter: ["l", 0.001], ml: ["l", 0.001], liter: ["l", 1], l: ["l", 1],
  quantity: ["pza", 1], pza: ["pza", 1], piece: ["pza", 1], meter: ["m", 1], m: ["m", 1],
};
export const aBase = (cantidad: number, unidad: string | null) => {
  const [u, f] = BASE[(unidad ?? "").trim().toLowerCase()] ?? [(unidad ?? "").trim() || "?", 1];
  return { cantidad: Number(cantidad) * f, unidad: u };
};

/** Tipos de consumo de Dodo IS y cómo se muestran. Producción es lo que se usó para hacer semielaborados (masa, salsas). */
export const TIPOS_CONSUMO: Record<string, string> = { Sale: "venta", Production: "produccion", StaffMeal: "personal", Cancel: "cancelados", Defect: "defectos" };

export type RenglonCuadre = {
  id: string; nombre: string; unidad: string;
  inicial: number | null; entradas: number; final: number | null;
  venta: number; produccion: number; personal: number; cancelados: number; defectos: number; otros: number;
  bajasInsumo: number; bajasProducto: number;
  real: number | null; explicado: number; leakage: number | null;
  /** Costo por unidad base sin IVA: de las entradas del periodo, o del consumo si no hubo entradas. */
  costo: number | null;
  leakagePesos: number | null; bajasPesos: number | null;
  /** Hecho en tienda (masa…): no tiene compras, así que su consumo real no se puede calcular con entradas. */
  semielaborado: boolean;
  /**
   * Los datos de Dodo IS no permiten cuadrarlo y queda fuera de los totales: sin movimiento en el periodo (el conteo cambió
   * solo, p. ej. un insumo dado de baja), o consumo teórico o entradas desproporcionados contra lo contado (receta o unidad
   * mal configurada en Dodo IS).
   */
  revisar: string | null;
  avisos: string[];
};

/** Ningún insumo de una pizzería mueve tanto en un mes: arriba de esto la unidad está mal en Dodo IS. */
export const VALOR_MAXIMO = 500_000;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (id: string) => id.trim().toLowerCase();

export function cuadrarInventario(p: {
  inicial: readonly Conteo[]; final: readonly Conteo[]; entradas: readonly Entrada[]; consumos: readonly Consumo[]; bajas: readonly Baja[];
  /** Insumos que alguna vez se han recibido (compra o traspaso): los demás se tratan como semielaborados. */
  comprados: ReadonlySet<string>;
}): RenglonCuadre[] {
  const filas = new Map<string, RenglonCuadre>();
  const fila = (id: string, nombre: string, unidad: string) => {
    const k = norm(id);
    let f = filas.get(k);
    if (!f) {
      f = { id: k, nombre: nombre.trim(), unidad, inicial: null, entradas: 0, final: null, venta: 0, produccion: 0, personal: 0, cancelados: 0, defectos: 0, otros: 0,
        bajasInsumo: 0, bajasProducto: 0, real: null, explicado: 0, leakage: null, costo: null, leakagePesos: null, bajasPesos: null, semielaborado: false, revisar: null, avisos: [] };
      filas.set(k, f);
    }
    if (f.unidad !== unidad && !f.avisos.includes("Unidades distintas entre conteo, entradas y consumo")) f.avisos.push("Unidades distintas entre conteo, entradas y consumo");
    return f;
  };
  const sumarConteo = (lista: readonly Conteo[], campo: "inicial" | "final") => {
    for (const c of lista) { const b = aBase(c.cantidad, c.unidad); const f = fila(c.id, c.nombre, b.unidad); f[campo] = (f[campo] ?? 0) + b.cantidad; }
  };
  sumarConteo(p.inicial, "inicial");
  sumarConteo(p.final, "final");
  const importe = new Map<string, { cantidad: number; importe: number }>(), costoConsumo = new Map<string, { cantidad: number; costo: number }>();
  for (const e of p.entradas) {
    const b = aBase(e.cantidad, e.unidad), f = fila(e.id, e.nombre, b.unidad);
    f.entradas += b.cantidad;
    const i = importe.get(f.id) ?? { cantidad: 0, importe: 0 }; i.cantidad += b.cantidad; i.importe += Number(e.importeSinIva); importe.set(f.id, i);
  }
  for (const c of p.consumos) {
    const b = aBase(c.cantidad, c.unidad), f = fila(c.id, c.nombre, b.unidad);
    const campo = TIPOS_CONSUMO[c.tipo] as keyof Pick<RenglonCuadre, "venta" | "produccion" | "personal" | "cancelados" | "defectos"> | undefined;
    if (campo) f[campo] += b.cantidad; else f.otros += b.cantidad;
    const k = costoConsumo.get(f.id) ?? { cantidad: 0, costo: 0 }; k.cantidad += b.cantidad; k.costo += Number(c.costoSinIva); costoConsumo.set(f.id, k);
  }
  for (const x of p.bajas) {
    const b = aBase(x.cantidad, x.unidad), f = fila(x.id, x.nombre, b.unidad);
    if (x.origen === "insumo") f.bajasInsumo += b.cantidad; else f.bajasProducto += b.cantidad;
  }
  for (const f of filas.values()) {
    f.semielaborado = !p.comprados.has(f.id) && f.entradas === 0;
    const i = importe.get(f.id), k = costoConsumo.get(f.id);
    f.costo = i && i.cantidad > 0 && i.importe > 0 ? i.importe / i.cantidad : k && k.cantidad > 0 && k.costo > 0 ? k.costo / k.cantidad : null;
    f.explicado = r3(f.venta + f.produccion + f.personal + f.cancelados + f.defectos + f.otros + f.bajasInsumo + f.bajasProducto);
    if (f.inicial === null) f.avisos.push("Sin conteo inicial");
    if (f.final === null) f.avisos.push("Sin conteo final");
    if (f.inicial !== null && f.final !== null && !f.semielaborado) {
      f.real = r3(f.inicial + f.entradas - f.final);
      f.leakage = r3(f.real - f.explicado);
      const disponible = f.inicial + f.entradas;
      if (f.entradas === 0 && f.explicado === 0) f.revisar = "Sin entradas ni consumo en el periodo: el conteo cambió solo (¿insumo dado de baja o mal capturado?)";
      else if (f.explicado > 3 * Math.max(disponible, 0.001) && f.explicado > 1) f.revisar = "El consumo teórico es más de 3 veces lo que había: revisa la receta o la unidad del insumo en Dodo IS";
      else if (f.real > 3 * Math.max(f.explicado, 0.001) && f.real > 1) f.revisar = "Salió más de 3 veces lo que explica el consumo: revisa la unidad de las entradas o del conteo en Dodo IS";
      else if (f.costo !== null && f.costo * Math.max(Math.abs(f.inicial), Math.abs(f.final), f.entradas, f.explicado) > VALOR_MAXIMO) f.revisar = "Valor desproporcionado para un solo insumo (más de $500,000): revisa la unidad del insumo en Dodo IS";
      else if (f.leakage < 0) f.avisos.push("Salió más de lo que había: faltan entradas o el conteo está mal");
    }
    for (const k2 of ["inicial", "final"] as const) if (f[k2] !== null) f[k2] = r3(f[k2]!);
    for (const k2 of ["entradas", "venta", "produccion", "personal", "cancelados", "defectos", "otros", "bajasInsumo", "bajasProducto"] as const) f[k2] = r3(f[k2]);
    f.leakagePesos = f.leakage === null || f.costo === null ? null : r2(f.leakage * f.costo);
    f.bajasPesos = f.costo === null ? null : r2((f.bajasInsumo + f.bajasProducto) * f.costo);
    if (f.costo !== null) f.costo = Math.round(f.costo * 10_000) / 10_000;
  }
  // Lo de más valor primero; los que hay que revisar y los semielaborados al final.
  return [...filas.values()].sort((a, b) => Number(a.semielaborado) - Number(b.semielaborado) || Number(!!a.revisar) - Number(!!b.revisar)
    || Math.abs(b.leakagePesos ?? 0) - Math.abs(a.leakagePesos ?? 0) || a.nombre.localeCompare(b.nombre, "es"));
}

/** Totales del cuadre en pesos (sin semielaborados en el leakage) y valor del inventario final. */
export function totalesCuadre(filas: readonly RenglonCuadre[]) {
  const sum = (f: (x: RenglonCuadre) => number | null) => r2(filas.reduce((t, x) => t + (f(x) ?? 0), 0));
  // Fuera de los totales: semielaborados y lo que los datos de Dodo IS no permiten cuadrar.
  const comprados = filas.filter((x) => !x.semielaborado && !x.revisar);
  const sumC = (f: (x: RenglonCuadre) => number | null) => r2(comprados.reduce((t, x) => t + (f(x) ?? 0), 0));
  return {
    faltante: sumC((x) => (x.leakagePesos !== null && x.leakagePesos > 0 ? x.leakagePesos : 0)),
    sobrante: sumC((x) => (x.leakagePesos !== null && x.leakagePesos < 0 ? x.leakagePesos : 0)),
    neto: r2(comprados.reduce((t, x) => t + (x.leakagePesos ?? 0), 0)),
    bajas: sumC((x) => x.bajasPesos) + r2(filas.filter((x) => x.semielaborado).reduce((t, x) => t + (x.bajasPesos ?? 0), 0)),
    real: r2(comprados.reduce((t, x) => t + (x.real !== null && x.costo !== null ? x.real * x.costo : 0), 0)),
    valorFinal: sum((x) => (!x.revisar && x.final !== null && x.costo !== null ? x.final * x.costo : null)),
    revisar: filas.filter((x) => x.revisar).length,
    sinCosto: filas.filter((x) => x.costo === null && (x.final ?? 0) > 0).length,
  };
}

/**
 * Inventario de cierre de un mes: el que termina entre el último día del mes a las 12:00 y el día 2 del siguiente al cierre
 * (en La Calma se hace la madrugada del día 1). Si hay varios, el más cercano al cambio de mes.
 */
export function cierreDelMes<T extends { terminado_en: string }>(revisiones: readonly T[], mes: string): T | null {
  const [a, m] = mes.split("-").map(Number);
  const siguiente = new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 10);
  const ultimo = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  const dia2 = new Date(Date.UTC(a, m, 2)).toISOString().slice(0, 10);
  const candidatos = revisiones.filter((r) => r.terminado_en >= `${ultimo}T12:00:00` && r.terminado_en <= `${dia2}T23:59:59`);
  const corte = Date.parse(`${siguiente}T00:00:00Z`);
  return candidatos.sort((x, y) => Math.abs(Date.parse(`${x.terminado_en}Z`) - corte) - Math.abs(Date.parse(`${y.terminado_en}Z`) - corte))[0] ?? null;
}
