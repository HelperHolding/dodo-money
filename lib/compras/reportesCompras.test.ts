import { test } from "node:test";
import assert from "node:assert/strict";
import { periodoRecepciones, reporteDocumentos, reporteRecepciones } from "./reportesCompras.ts";
import { aCsv } from "../inventarioReportes.ts";
import type { DocumentoCompra } from "./documentosCompra";

test("periodo de recepciones: mes en curso por omisión, fechas invertidas y tope de un año", () => {
  assert.deepEqual(periodoRecepciones(null, null, "2026-12-08"), { desde: "2026-12-01", hasta: "2026-12-08" });
  assert.deepEqual(periodoRecepciones("2026-11-30", "2026-11-01", "2026-12-08"), { desde: "2026-11-01", hasta: "2026-11-30" });
  assert.deepEqual(periodoRecepciones("2020-01-01", "2026-11-30", "2026-12-08"), { desde: "2025-11-30", hasta: "2026-11-30" });
  assert.deepEqual(periodoRecepciones("2026-13-45", "x", "2026-12-08"), { desde: "2026-12-01", hasta: "2026-12-08" });
});

test("recepciones: ordenadas por fecha, con proveedor, factura y total sin IVA", () => {
  const r = reporteRecepciones([
    { fecha: "2026-11-18", sucursal: "Zapopan-1 La Calma", material: "Alitas", cantidad: 12, unidad: "Kilogram", precio: 194.17, importe_sin_iva: 2330, proveedor: "Avícola", factura: "A123", clasificacion: "orden" },
    { fecha: "2026-11-11", sucursal: "Zapopan-1 La Calma", material: "Pepperoni ", cantidad: 22.68, unidad: "Kilogram", precio: 155.47, importe_sin_iva: 3526, proveedor: null, factura: null, clasificacion: "pendiente" },
  ], { desde: "2026-11-01", hasta: "2026-11-30", sucursal: null, generado: "2026-12-08 18:00" });
  assert.deepEqual(r.filas.map((f) => [f[0], f[2], f[6], f[9]]), [["11/11/2026", "Pepperoni", 3526, "Por revisar"], ["18/11/2026", "Alitas", 2330, "Ligada a orden"]]);
  assert.equal(r.totales![6], 5856);
  assert.equal(r.archivo, "Recepciones todas 2026-11-01 a 2026-11-30");
  assert.ok(aCsv(r).startsWith("﻿Fecha,Sucursal,Insumo,Cantidad,Unidad,Precio unitario,Importe sin IVA,Proveedor,Factura,Clasificación\r\n"));
});

test("compras y facturas: etapa, saldo, vencimiento y notas de crédito restan", () => {
  const base = { id: "1", proveedor_id: "p", proveedor: "Lácteos", sucursal_id: null, destino: "Oficina", clave: "", href: "", tono: "violeta", vencida: false, sinCfdi: false, ordenes: [], recepcion: null, empresa: "Helper", rfc_receptor: "HEL010101AAA" } as const;
  const docs = [
    { ...base, nombre: "F-10", etapa: "factura", estado: "por_pagar", estadoTexto: "Por pagar", fecha: "2026-11-20", importe: 1160, saldo: 1160, vencida: true, notaCredito: false, vence_el: "2026-12-01", articulos: ["Queso", "Crema"] },
    { ...base, nombre: "NC-2", etapa: "factura", estado: "pagada", estadoTexto: "Pagada", fecha: "2026-11-21", importe: 160, saldo: 0, notaCredito: true, vence_el: "2026-11-21" },
    { ...base, nombre: "OC-7", etapa: "orden", estado: "confirmada", estadoTexto: "Confirmada", fecha: "2026-11-22", importe: 500, saldo: null, notaCredito: false, recepcion: "parcial" },
  ] as unknown as DocumentoCompra[];
  const r = reporteDocumentos(docs, { filtros: ["Proveedor: Lácteos"], generado: "2026-12-08 18:00", hoy: "2026-12-08" });
  assert.deepEqual(r.filas.map((f) => [f[1], f[2], f[3], f[4], f[8], f[9], f[10], f[11]]), [
    ["F-10", "Factura", "Por pagar · vencida", null, 1160, 1160, "01/12/2026", "Queso; Crema"],
    ["NC-2", "Nota de crédito", "Pagada", null, -160, null, "21/11/2026", null],
    ["OC-7", "Orden de compra", "Confirmada", "Parcial", 500, null, null, null],
  ]);
  assert.deepEqual([r.totales![8], r.totales![9]], [1500, 1160]);
  assert.equal(r.detalle[0], "Filtros: Proveedor: Lácteos");
  assert.equal(r.archivo, "Compras y facturas 2026-12-08");
});
