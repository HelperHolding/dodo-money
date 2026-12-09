import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aCsv, compararConteos, compararSucursales, costoCapturado, costosAl, costosConteo, nombresComparables, reporteConteo, reporteMeses, textoCelda, totalValuado, valuarConteo,
  type RecepcionCosto,
} from "./inventarioReportes.ts";
import { archivoPdf, hojaReporte } from "./reporteArchivos.ts";

const QUESO = "2A69836AB8F583EC11ED90098AE24DFF", CAJA = "B".repeat(32);
const recs: RecepcionCosto[] = [
  { dodo_insumo_id: QUESO, unidad: "kg", cantidad: 10, importe_sin_iva: 1000, fecha: "2026-11-20" },
  { dodo_insumo_id: QUESO, unidad: "g", cantidad: 10000, importe_sin_iva: 1200, fecha: "2026-11-25" },
  { dodo_insumo_id: QUESO, unidad: "kg", cantidad: 5, importe_sin_iva: 9999, fecha: "2026-12-05" },
  { dodo_insumo_id: CAJA, unidad: "pza", cantidad: 100, importe_sin_iva: 300, fecha: "2026-05-01" },
  { dodo_insumo_id: CAJA, unidad: "pza", cantidad: 100, importe_sin_iva: 0, fecha: "2026-11-01" },
];

test("costos: promedio ponderado de 60 días en unidad base; sin compras recientes, la última; nada posterior a la fecha", () => {
  const c = costosAl(recs, "2026-11-30T23:00:00");
  assert.equal(c.get(QUESO.toLowerCase()), 110);
  assert.equal(c.get(CAJA.toLowerCase()), 3);
  assert.equal(costosAl(recs, "2026-04-30").size, 0);
});

test("conteo: suma el mismo insumo de varias ubicaciones, pasa a kg y valúa", () => {
  const filas = valuarConteo([
    { id: QUESO.toLowerCase(), nombre: "Queso", unidad: "Gram", cantidad: 1500 },
    { id: QUESO.toLowerCase(), nombre: "Queso", unidad: "Gram", cantidad: 500 },
    { id: "c".repeat(32), nombre: "Masa", unidad: "Kilogram", cantidad: 3 },
  ], costosAl(recs, "2026-11-30"));
  assert.deepEqual(filas[0], { id: QUESO.toLowerCase(), nombre: "Queso", unidad: "kg", cantidad: 2, costo: 110, valor: 220, origen: "compras" });
  assert.deepEqual(totalValuado(filas), { insumos: 2, conExistencia: 2, valor: 220, sinCosto: 1, revisar: [] });
});

test("comparativa de meses: diferencias en cantidad y pesos; insumo nuevo o que desaparece", () => {
  const a = [{ id: "q", nombre: "Queso", unidad: "kg", cantidad: 2, costo: 100, valor: 200 }, { id: "x", nombre: "Sal", unidad: "kg", cantidad: 1, costo: null, valor: null }];
  const d = [{ id: "q", nombre: "Queso", unidad: "kg", cantidad: 5, costo: 110, valor: 550 }, { id: "z", nombre: "Caja", unidad: "pza", cantidad: 10, costo: 3, valor: 30 }];
  const f = compararConteos(a, d);
  assert.deepEqual(f.map((x) => [x.nombre, x.antes, x.despues, x.diferencia, x.diferenciaValor]),
    [["Queso", 2, 5, 3, 350], ["Caja", null, 10, 10, 30], ["Sal", 1, null, -1, null]]);
  const r = reporteMeses({ sucursal: "La Calma", mesAntes: "2026-10", mesDespues: "2026-11", fechaAntes: "2026-10-31T23:00:00", fechaDespues: "2026-11-30T22:00:00", filas: f });
  assert.deepEqual(r.totales, ["Total", null, null, null, null, 200, 580, 380]);
  assert.equal(r.archivo, "Comparativa La Calma 2026-10 vs 2026-11");
  assert.equal(r.columnas[2].titulo, "octubre 2026");
});

test("comparativa de sucursales: columnas por sucursal y total", () => {
  const c = compararSucursales([
    { sucursal: "A", filas: [{ id: "q", nombre: "Queso", unidad: "kg", cantidad: 2, costo: 100, valor: 200 }] },
    { sucursal: "B", filas: [{ id: "q", nombre: "Queso", unidad: "kg", cantidad: 1, costo: 100, valor: 100 }, { id: "z", nombre: "Caja", unidad: "pza", cantidad: 10, costo: 3, valor: 30 }] },
  ]);
  assert.deepEqual(c.filas.map((f) => [f.nombre, f.cantidades, f.total]), [["Queso", [2, 1], 300], ["Caja", [null, 10], 30]]);
  assert.deepEqual(c.totales, [200, 130]);
});

test("CSV: BOM, comillas y vacíos; texto de celdas", () => {
  const r = reporteConteo({ sucursal: "La Calma", terminado: "2026-11-30T23:10:00", modificado: null, plantilla: null,
    filas: [{ id: "q", nombre: 'Queso "extra", rallado', unidad: "kg", cantidad: 2, costo: null, valor: null, origen: null }] });
  const csv = aCsv(r);
  assert.ok(csv.startsWith("﻿Insumo,Cantidad,Unidad,Costo unitario,Valor,Origen del costo\r\n"));
  assert.match(csv, /"Queso ""extra"", rallado",2,kg,,,Sin costo\r\nTotal,,,,0,\r\n$/);
  assert.equal(textoCelda(1234.5, "pesos"), "$1,234.50");
  assert.equal(textoCelda(2.5, "numero"), "2.5");
});

test("Excel y PDF: se generan con encabezado, renglones y totales", async () => {
  const filas = Array.from({ length: 120 }, (_, i) => ({ id: String(i), nombre: `Insumo ${i} → con acentos áé`, unidad: "kg", cantidad: i, costo: 1, valor: i }));
  const r = reporteConteo({ sucursal: "La Calma", terminado: "2026-11-30T23:10:00", modificado: "2026-12-07T10:00:00", plantilla: "Mensual", filas });
  const hoja = hojaReporte(r);
  assert.equal(hoja.filas[0][0], "Conteo de inventario · La Calma");
  assert.equal(hoja.filas.length, 1 + r.detalle.length + 1 + 1 + 120 + 1);
  const pdf = await archivoPdf(r, "Dodo MX");
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString(), "%PDF-");
  assert.match(r.detalle[0], /corregido 07\/12\/2026 10:00 · Mensual/);
});

const PEP = "11f199939dd501657c461297b418c340", MASA = "d".repeat(32), AJO = "e".repeat(32), PARM = "f".repeat(32), SAL = "a".repeat(32);
const conteoNov = [
  { id: PEP, nombre: "Peperoni (old)", unidad: "Quantity", cantidad: 16622 },
  { id: MASA, nombre: "Masa 30", unidad: "Quantity", cantidad: 226 },
  { id: AJO, nombre: "Ajo", unidad: "Kilogram", cantidad: 0.546 },
  { id: PARM, nombre: "Parmesano", unidad: "Kilogram", cantidad: 1.83 },
  { id: SAL, nombre: "Sal", unidad: "Kilogram", cantidad: 2 },
  { id: QUESO.toLowerCase(), nombre: "Mozzarella", unidad: "Kilogram", cantidad: 23.78 },
];
// Bolsas de pepperoni recibidas como "1 pieza" a $881.50: por rebanada, el valor explota (el caso de noviembre).
const recsNov: RecepcionCosto[] = [
  { dodo_insumo_id: PEP.toUpperCase(), unidad: "Quantity", cantidad: 2, importe_sin_iva: 1763, fecha: "2026-10-27" },
  { dodo_insumo_id: QUESO, unidad: "Kilogram", cantidad: 10, importe_sin_iva: 1900, fecha: "2026-10-20" },
  { dodo_insumo_id: PARM.toUpperCase(), unidad: "Quantity", cantidad: 1, importe_sin_iva: 500, fecha: "2026-10-20" },
];

test("costos de conteo: captura > compras > consumo de Dodo IS > catálogo; solo en la misma unidad", () => {
  const c = costosConteo({
    renglones: conteoNov, fecha: "2026-11-02T05:08:21", recepciones: recsNov,
    capturados: [
      { dodo_insumo_id: PEP, unidad: "pza", costo: 0.412611, vigente_desde: "2026-01-01" },
      { dodo_insumo_id: AJO, unidad: "kg", costo: 99, vigente_desde: "2026-12-01" },
    ],
    consumos: [
      { id: MASA.toUpperCase(), unidad: "Quantity", cantidad: 829, costo: 5838.912 },
      { id: MASA, unidad: "Quantity", cantidad: 3, costo: null },
      { id: AJO, unidad: "Kilogram", cantidad: 0.4, costo: null },
      { id: PEP, unidad: "Quantity", cantidad: 100, costo: 88150 },
    ],
    catalogo: [
      { nombre: "Garlic (Ajo)", precio: 300, unidad: "kg" }, { nombre: "Parmesan (Parmesano)", precio: 348.66, unidad: "kg" },
      { nombre: "Dough 30 (Masa 30)", precio: 14.56, unidad: "kg" }, { nombre: "Salt (Sal)", precio: 10, unidad: "kg" }, { nombre: "Sal", precio: 12, unidad: "kg" },
    ],
  });
  assert.deepEqual(c.get(PEP), { costo: 0.412611, origen: "captura" });
  assert.deepEqual(c.get(QUESO.toLowerCase()), { costo: 190, origen: "compras" });
  assert.equal(c.get(MASA)?.origen, "dodo");
  assert.equal(Math.round(c.get(MASA)!.costo * 1000) / 1000, 7.043);
  // La captura del ajo aún no está vigente; su consumo no trae costo; queda el catálogo.
  assert.deepEqual(c.get(AJO), { costo: 300, origen: "catalogo" });
  // El parmesano recibido en piezas no vale para un conteo en kg: catálogo.
  assert.deepEqual(c.get(PARM), { costo: 348.66, origen: "catalogo" });
  // Dos precios distintos para "sal" en el catálogo: sin costo.
  assert.equal(c.has(SAL), false);

  const filas = valuarConteo(conteoNov, c);
  const pep = filas.find((f) => f.id === PEP)!;
  assert.equal(pep.valor, 6858.42);
  assert.equal(filas.some((f) => f.revisar), false);
});

test("conteo: un insumo con más de la mitad del valor se marca para revisar", () => {
  const sinCaptura = costosConteo({ renglones: conteoNov, fecha: "2026-11-02", recepciones: recsNov, capturados: [], consumos: [{ id: MASA, unidad: "Quantity", cantidad: 1, costo: 7 }], catalogo: [{ nombre: "Garlic (Ajo)", precio: 300, unidad: "kg" }] });
  const filas = valuarConteo(conteoNov, sinCaptura);
  assert.equal(filas[0].nombre, "Peperoni (old)");
  assert.equal(filas[0].valor, 14652293);
  assert.equal(filas[0].revisar, true);
  const r = reporteConteo({ sucursal: "Zapopan-1", terminado: "2026-11-02T05:08:21", modificado: null, plantilla: null, filas });
  assert.match(r.detalle.at(-1)!, /^Revisar: Peperoni \(old\)/);
  assert.equal(r.filas[0][0], "Peperoni (old) (revisar)");
  assert.equal(r.filas[0][5], "Compras");
  assert.equal(r.filas.find((f) => f[0] === "Sal")![5], "Sin costo");
});

test("captura de costo: directo o importe entre cantidad; inválidos", () => {
  assert.equal(costoCapturado("348.66", "", ""), 348.66);
  assert.equal(costoCapturado("", "$3,526", "22.68"), 155.467372);
  assert.equal(costoCapturado("", "100", "0"), null);
  assert.equal(costoCapturado("-5", "", ""), null);
  assert.equal(costoCapturado("abc", "", ""), null);
  assert.deepEqual(nombresComparables("🚨Parmesan (Parmesano)"), ["parmesan", "parmesano"]);
  assert.deepEqual(nombresComparables("Manzana canela "), ["manzana canela"]);
});
