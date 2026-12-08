/**
 * Reportes de inventario (Inventario → Conteos y Comparativas): valuación de los conteos de Dodo IS, comparativas
 * mes contra mes y entre sucursales, y la tabla genérica que se descarga en CSV, Excel o PDF. Funciones puras.
 */
import type { RenglonCuadre } from "./dodois/cuadreInventario";
import type { Existencia } from "./inventario";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { aBase, totalesCuadre } from "./dodois/cuadreInventario.ts";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { CATEGORIAS, cantidadTexto } from "./inventario.ts";

export type RenglonConteo = { id: string; nombre: string; unidad: string | null; cantidad: number; correcciones?: number };
export type RecepcionCosto = { dodo_insumo_id: string; unidad: string | null; cantidad: number; importe_sin_iva: number | null; fecha: string };

/** Días de compras hacia atrás que se promedian para valuar un conteo. */
export const DIAS_COSTO = 60;

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const dia = (f: string, n: number) => new Date(Date.parse(`${f.slice(0, 10)}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Costo sin IVA por unidad base (kg, l, pza) de cada insumo a una fecha: promedio ponderado de las recepciones de los
 * `dias` anteriores; si no hubo, el de la última recepción antes de la fecha. Llave: id del insumo en minúsculas.
 */
export function costosAl(recepciones: readonly RecepcionCosto[], fecha: string, dias = DIAS_COSTO): Map<string, number> {
  const hasta = fecha.slice(0, 10), desde = dia(hasta, -dias);
  const ventana = new Map<string, { cantidad: number; importe: number }>(), ultima = new Map<string, { fecha: string; costo: number }>();
  for (const r of recepciones) {
    const importe = Number(r.importe_sin_iva ?? 0), b = aBase(Number(r.cantidad), r.unidad);
    if (!(importe > 0) || !(b.cantidad > 0) || r.fecha > hasta) continue;
    const id = r.dodo_insumo_id.toLowerCase();
    if (r.fecha >= desde) { const v = ventana.get(id) ?? { cantidad: 0, importe: 0 }; v.cantidad += b.cantidad; v.importe += importe; ventana.set(id, v); }
    const u = ultima.get(id);
    if (!u || r.fecha > u.fecha) ultima.set(id, { fecha: r.fecha, costo: importe / b.cantidad });
  }
  const costos = new Map<string, number>();
  for (const [id, u] of ultima) { const v = ventana.get(id); costos.set(id, v ? v.importe / v.cantidad : u.costo); }
  return costos;
}

export type FilaValuada = { id: string; nombre: string; unidad: string; cantidad: number; costo: number | null; valor: number | null };

/** Renglones de un conteo en unidad base, con el mismo insumo de varias ubicaciones sumado, y su valor. */
export function valuarConteo(renglones: readonly RenglonConteo[], costos: ReadonlyMap<string, number>): FilaValuada[] {
  const filas = new Map<string, FilaValuada>();
  for (const r of renglones) {
    const id = r.id.toLowerCase(), b = aBase(Number(r.cantidad ?? 0), r.unidad);
    const f = filas.get(id) ?? { id, nombre: r.nombre.trim(), unidad: b.unidad, cantidad: 0, costo: costos.get(id) ?? null, valor: null };
    f.cantidad += b.cantidad;
    filas.set(id, f);
  }
  for (const f of filas.values()) { f.cantidad = r3(f.cantidad); f.valor = f.costo === null ? null : r2(f.cantidad * f.costo); if (f.costo !== null) f.costo = Math.round(f.costo * 10_000) / 10_000; }
  return [...filas.values()].sort((a, b) => (b.valor ?? -1) - (a.valor ?? -1) || a.nombre.localeCompare(b.nombre, "es"));
}

export function totalValuado(filas: readonly FilaValuada[]) {
  return {
    insumos: filas.length, conExistencia: filas.filter((f) => f.cantidad > 0).length,
    valor: r2(filas.reduce((t, f) => t + (f.valor ?? 0), 0)),
    sinCosto: filas.filter((f) => f.costo === null && f.cantidad > 0).length,
  };
}

export type FilaMeses = {
  id: string; nombre: string; unidad: string; antes: number | null; despues: number | null; diferencia: number | null;
  valorAntes: number | null; valorDespues: number | null; diferenciaValor: number | null;
};

/** Corte contra corte de la misma sucursal: cada lado con su propio costo. Lo que más cambió en pesos va primero. */
export function compararConteos(antes: readonly FilaValuada[], despues: readonly FilaValuada[]): FilaMeses[] {
  const a = new Map(antes.map((f) => [f.id, f])), d = new Map(despues.map((f) => [f.id, f]));
  const ids = [...new Set([...a.keys(), ...d.keys()])];
  return ids.map((id) => {
    const x = a.get(id), y = d.get(id), base = (y ?? x)!;
    const dif = (p: number | null | undefined, q: number | null | undefined) => (p == null && q == null ? null : r3((q ?? 0) - (p ?? 0)));
    return {
      id, nombre: base.nombre, unidad: base.unidad, antes: x?.cantidad ?? null, despues: y?.cantidad ?? null, diferencia: dif(x?.cantidad, y?.cantidad),
      valorAntes: x?.valor ?? null, valorDespues: y?.valor ?? null,
      diferenciaValor: x?.valor == null && y?.valor == null ? null : r2((y?.valor ?? 0) - (x?.valor ?? 0)),
    };
  }).sort((p, q) => Math.abs(q.diferenciaValor ?? 0) - Math.abs(p.diferenciaValor ?? 0) || p.nombre.localeCompare(q.nombre, "es"));
}

export type CorteSucursal = { sucursal: string; filas: readonly FilaValuada[] };
export type FilaSucursales = { id: string; nombre: string; unidad: string; cantidades: (number | null)[]; valores: (number | null)[]; total: number };

/** Cortes del mismo mes de varias sucursales, lado a lado: cantidad y valor por sucursal y el total en pesos. */
export function compararSucursales(cortes: readonly CorteSucursal[]) {
  const filas = new Map<string, FilaSucursales>();
  cortes.forEach((c, i) => {
    for (const f of c.filas) {
      const x = filas.get(f.id) ?? { id: f.id, nombre: f.nombre, unidad: f.unidad, cantidades: cortes.map(() => null), valores: cortes.map(() => null), total: 0 };
      x.cantidades[i] = f.cantidad; x.valores[i] = f.valor; x.total = r2(x.total + (f.valor ?? 0));
      filas.set(f.id, x);
    }
  });
  return {
    sucursales: cortes.map((c) => c.sucursal),
    filas: [...filas.values()].sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre, "es")),
    totales: cortes.map((c) => r2(c.filas.reduce((t, f) => t + (f.valor ?? 0), 0))),
  };
}

// ——— Tabla genérica que se descarga (CSV, Excel y PDF) ———

export type Valor = string | number | null;
export type Columna = { titulo: string; tipo: "texto" | "numero" | "pesos"; ancho: number };
export type Reporte = { titulo: string; detalle: string[]; columnas: Columna[]; filas: Valor[][]; totales?: Valor[]; archivo: string };

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const mesTexto = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;
/** "2026-11-30T23:10:00" → "30/11/2026 23:10". */
export const fechaHoraTexto = (t: string) => `${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)}${t.length > 10 ? ` ${t.slice(11, 16)}` : ""}`;
/** Nombre de archivo sin caracteres raros: "Conteo Zapopan-1 La Calma 2026-11-30". */
export const nombreArchivo = (...partes: string[]) => partes.join(" ").replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();

const T = (titulo: string, ancho: number): Columna => ({ titulo, tipo: "texto", ancho });
const N = (titulo: string, ancho = 10): Columna => ({ titulo, tipo: "numero", ancho });
const P = (titulo: string, ancho = 13): Columna => ({ titulo, tipo: "pesos", ancho });
const AVISO_COSTO = `Valor sin IVA con el costo promedio de las recepciones de Dodo IS de los ${DIAS_COSTO} días previos (o la última recepción).`;

export function reporteExistencias(lista: readonly Existencia[], sucursal: (id: string) => string, generado: string): Reporte {
  return {
    titulo: "Existencias de insumos · Dodo IS", detalle: [`Generado ${generado}`, "Valor y cantidades que calcula Dodo IS en este momento."],
    columnas: [T("Sucursal", 22), T("Insumo", 34), T("Categoría", 16), N("Cantidad"), T("Unidad", 7), P("Costo unitario"), P("Valor"), N("Consumo diario"), N("Días que alcanza"), T("Estado", 12), T("Calculado", 16)],
    filas: lista.map((e) => [sucursal(e.sucursalId), e.nombre, e.categoria === "Otro" ? "Otros" : CATEGORIAS[e.categoria], e.cantidad, e.unidad,
      e.cantidad > 0 ? Math.round((e.valor / e.cantidad) * 10_000) / 10_000 : null, e.valor, e.consumoDia, e.dias,
      e.confirmado ? "Confirmado" : "Estimado", e.calculado ? fechaHoraTexto(e.calculado) : null]),
    totales: ["Total", `${lista.length} insumos`, null, null, null, null, r2(lista.reduce((t, e) => t + e.valor, 0)), null, null, null, null],
    archivo: nombreArchivo("Existencias Dodo IS", generado.slice(0, 10)),
  };
}

export function reporteConteo(p: { sucursal: string; terminado: string; modificado: string | null; plantilla: string | null; filas: readonly FilaValuada[] }): Reporte {
  const t = totalValuado(p.filas);
  return {
    titulo: `Conteo de inventario · ${p.sucursal}`,
    detalle: [`Terminado ${fechaHoraTexto(p.terminado)}${p.modificado && p.modificado > p.terminado ? ` · corregido ${fechaHoraTexto(p.modificado)}` : ""}${p.plantilla ? ` · ${p.plantilla}` : ""}`,
      `${t.insumos} insumos, ${t.conExistencia} con existencia${t.sinCosto ? ` · ${t.sinCosto} sin costo` : ""}`, AVISO_COSTO],
    columnas: [T("Insumo", 40), N("Cantidad", 12), T("Unidad", 8), P("Costo unitario", 14), P("Valor", 14)],
    filas: p.filas.map((f) => [f.nombre, f.cantidad, f.unidad, f.costo, f.valor]),
    totales: ["Total", null, null, null, t.valor],
    archivo: nombreArchivo("Conteo", p.sucursal, p.terminado.slice(0, 10)),
  };
}

export function reporteMeses(p: { sucursal: string; mesAntes: string; mesDespues: string; fechaAntes: string; fechaDespues: string; filas: readonly FilaMeses[] }): Reporte {
  const s = (f: (x: FilaMeses) => number | null) => r2(p.filas.reduce((t, x) => t + (f(x) ?? 0), 0));
  const a = mesTexto(p.mesAntes), d = mesTexto(p.mesDespues);
  return {
    titulo: `Comparativa de cortes · ${p.sucursal}`,
    detalle: [`Corte de ${a} (${fechaHoraTexto(p.fechaAntes)}) contra corte de ${d} (${fechaHoraTexto(p.fechaDespues)})`, AVISO_COSTO],
    columnas: [T("Insumo", 34), T("Unidad", 7), N(a), N(d), N("Diferencia"), P(`Valor ${a}`), P(`Valor ${d}`), P("Diferencia $")],
    filas: p.filas.map((f) => [f.nombre, f.unidad, f.antes, f.despues, f.diferencia, f.valorAntes, f.valorDespues, f.diferenciaValor]),
    totales: ["Total", null, null, null, null, s((x) => x.valorAntes), s((x) => x.valorDespues), s((x) => x.diferenciaValor)],
    archivo: nombreArchivo("Comparativa", p.sucursal, p.mesAntes, "vs", p.mesDespues),
  };
}

export function reporteSucursales(p: { mes: string; comparativa: ReturnType<typeof compararSucursales>; cortes: string[] }): Reporte {
  const { sucursales, filas, totales } = p.comparativa;
  return {
    titulo: `Cortes por sucursal · ${mesTexto(p.mes)}`, detalle: [...p.cortes, AVISO_COSTO],
    columnas: [T("Insumo", 30), T("Unidad", 7), ...sucursales.flatMap((s) => [N(`${s} cant.`, 11), P(`${s} valor`, 13)]), P("Total", 13)],
    filas: filas.map((f) => [f.nombre, f.unidad, ...sucursales.flatMap((_, i) => [f.cantidades[i], f.valores[i]]), f.total]),
    totales: ["Total", null, ...totales.flatMap((t) => [null, t]), r2(totales.reduce((a, b) => a + b, 0))],
    archivo: nombreArchivo("Cortes por sucursal", p.mes),
  };
}

export function reporteCuadre(p: { sucursal: string; mes: string; inicial: string; final: string; filas: readonly RenglonCuadre[] }): Reporte {
  const t = totalesCuadre(p.filas);
  return {
    titulo: `Corte y cuadre · ${p.sucursal} · ${mesTexto(p.mes)}`,
    detalle: [`Del conteo ${fechaHoraTexto(p.inicial)} al conteo ${fechaHoraTexto(p.final)}`,
      `Consumo real = inicial + entradas - final · Leakage = consumo real - (venta + producción + personal + cancelados + defectos + bajas)`,
      [["Faltante", t.faltante], ["Sobrante", t.sobrante], ["Neto", t.neto], ["Bajas", t.bajas], ["Valor final", t.valorFinal]].map(([k, v]) => `${k} ${textoCelda(v as number, "pesos")}`).join(" · ")],
    // Títulos cortos: con 17 columnas el PDF va en letra chica y los largos se cortan.
    columnas: [T("Insumo", 26), T("Unid.", 6), N("Inicial", 9), N("Entradas", 9), N("Final", 9), N("Consumo", 9), N("Venta", 9), N("Produc.", 9), N("Personal", 9),
      N("Cancel.", 9), N("Defectos", 9), N("Bajas", 9), N("Leakage", 9), P("Costo unit.", 11), P("Leakage $", 12), P("Bajas $", 11), T("Avisos", 30)],
    filas: p.filas.map((f) => [f.nombre + (f.semielaborado ? " (semielaborado)" : ""), f.unidad, f.inicial, f.entradas, f.final, f.real, f.venta, f.produccion,
      f.personal, f.cancelados, f.defectos, r3(f.bajasInsumo + f.bajasProducto), f.leakage, f.costo, f.leakagePesos, f.bajasPesos, f.avisos.join("; ") || null]),
    totales: ["Total", null, null, null, null, null, null, null, null, null, null, null, null, null, t.neto, t.bajas, null],
    archivo: nombreArchivo("Cuadre", p.sucursal, p.mes),
  };
}

/** CSV con BOM (para que Excel respete acentos), coma como separador y punto decimal. */
export function aCsv(r: Reporte): string {
  const celda = (v: Valor) => {
    if (v === null) return "";
    const s = typeof v === "number" ? String(v) : v;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const renglones = [r.columnas.map((c) => c.titulo), ...r.filas, ...(r.totales ? [r.totales] : [])];
  return `﻿${renglones.map((f) => f.map(celda).join(",")).join("\r\n")}\r\n`;
}

/** Texto de una celda para la pantalla o el PDF. */
export function textoCelda(v: Valor, tipo: Columna["tipo"]): string {
  if (v === null) return "";
  if (typeof v === "string") return v;
  if (tipo === "pesos") return v.toLocaleString("es-MX", { style: "currency", currency: "MXN", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cantidadTexto(v, "");
}
