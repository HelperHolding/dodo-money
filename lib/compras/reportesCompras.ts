/**
 * Descargas de Compras (CSV, Excel y PDF con la tabla genérica de lib/inventarioReportes): las recepciones de insumos
 * de Dodo IS y la lista de Compras y facturas con sus filtros. Funciones puras.
 */
import type { DocumentoCompra } from "./documentosCompra";
import type { Columna, Reporte } from "../inventarioReportes";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { fechaHoraTexto, nombreArchivo } from "../inventarioReportes.ts";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { ETAPAS_COMPRA } from "./documentosCompra.ts";

const T = (titulo: string, ancho: number): Columna => ({ titulo, tipo: "texto", ancho });
const N = (titulo: string, ancho = 10): Columna => ({ titulo, tipo: "numero", ancho });
const P = (titulo: string, ancho = 13): Columna => ({ titulo, tipo: "pesos", ancho });
const r2 = (n: number) => Math.round(n * 100) / 100;

export type RecepcionReporte = {
  fecha: string; sucursal: string; material: string; cantidad: number; unidad: string; precio: number; importe_sin_iva: number | null;
  proveedor: string | null; factura: string | null; clasificacion: "pendiente" | "orden" | "sin_orden" | "traspaso";
};
const CLASE = { pendiente: "Por revisar", orden: "Ligada a orden", sin_orden: "Compra sin orden", traspaso: "Traspaso" } as const;

/** Fechas AAAA-MM-DD válidas del filtro; si faltan, el mes de `hoy` hasta hoy. Máximo un año. */
export function periodoRecepciones(desde: string | null, hasta: string | null, hoy: string) {
  const ok = (f: string | null) => !!f && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(`${f}T00:00:00Z`));
  let d = ok(desde) ? desde! : `${hoy.slice(0, 7)}-01`, h = ok(hasta) ? hasta! : hoy;
  if (h < d) [d, h] = [h, d];
  const tope = new Date(Date.parse(`${h}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);
  return { desde: d < tope ? tope : d, hasta: h };
}

export function reporteRecepciones(filas: readonly RecepcionReporte[], p: { desde: string; hasta: string; sucursal: string | null; generado: string }): Reporte {
  const ordenadas = [...filas].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.sucursal.localeCompare(b.sucursal, "es") || a.material.localeCompare(b.material, "es"));
  return {
    titulo: "Recepciones de insumos · Dodo IS",
    detalle: [`Del ${fechaHoraTexto(p.desde)} al ${fechaHoraTexto(p.hasta)} · ${p.sucursal ?? "Todas las sucursales"}`, `Generado ${p.generado}`,
      "Lo que llegó a sucursal según Dodo IS. Precio unitario de Dodo IS; importe sin IVA de la entrega."],
    columnas: [T("Fecha", 11), T("Sucursal", 22), T("Insumo", 30), N("Cantidad"), T("Unidad", 8), P("Precio unitario"), P("Importe sin IVA", 14), T("Proveedor", 26), T("Factura", 14), T("Clasificación", 16)],
    filas: ordenadas.map((r) => [fechaHoraTexto(r.fecha), r.sucursal, r.material.trim(), Number(r.cantidad), r.unidad, Number(r.precio),
      r.importe_sin_iva === null ? null : Number(r.importe_sin_iva), r.proveedor, r.factura, CLASE[r.clasificacion]]),
    totales: ["Total", `${filas.length} entregas`, null, null, null, null, r2(filas.reduce((t, r) => t + Number(r.importe_sin_iva ?? 0), 0)), null, null, null],
    archivo: nombreArchivo("Recepciones", p.sucursal ?? "todas", p.desde, "a", p.hasta),
  };
}

const RECEPCION = { completa: "Ya recibido", parcial: "Parcial", nada: "Sin recibir" } as const;

/** Lista de Compras y facturas tal como se filtró en pantalla. Las notas de crédito restan del total. */
export function reporteDocumentos(docs: readonly DocumentoCompra[], p: { filtros: string[]; generado: string; hoy: string }): Reporte {
  const signo = (d: DocumentoCompra) => (d.notaCredito ? -1 : 1);
  return {
    titulo: "Compras y facturas",
    detalle: [p.filtros.length ? `Filtros: ${p.filtros.join(" · ")}` : "Sin filtros", `Generado ${p.generado}`, "Importe total con IVA. Las notas de crédito restan del total."],
    columnas: [T("Fecha", 11), T("Documento", 18), T("Etapa", 14), T("Estado", 14), T("Recepción", 12), T("Proveedor", 26), T("Destino", 20),
      T("Razón social", 26), P("Importe"), P("Saldo"), T("Vence", 11), T("Artículos", 40)],
    filas: docs.map((d) => [fechaHoraTexto(d.fecha), d.nombre, d.notaCredito ? "Nota de crédito" : ETAPAS_COMPRA[d.etapa], d.estadoTexto + (d.vencida ? " · vencida" : ""),
      d.recepcion ? RECEPCION[d.recepcion] : null, d.proveedor, d.destino, d.empresa ?? d.rfc_receptor ?? null, r2(signo(d) * d.importe),
      d.saldo === null || d.notaCredito ? null : d.saldo, "vence_el" in d && typeof d.vence_el === "string" ? fechaHoraTexto(d.vence_el) : null,
      (d.articulos ?? []).join("; ").slice(0, 500) || null]),
    totales: ["Total", `${docs.length} documentos`, null, null, null, null, null, null, r2(docs.reduce((t, d) => t + signo(d) * d.importe, 0)),
      r2(docs.reduce((t, d) => t + (d.saldo !== null && !d.notaCredito ? d.saldo : 0), 0)), null, null],
    archivo: nombreArchivo("Compras y facturas", p.hoy),
  };
}
