import { test } from "node:test";
import assert from "node:assert/strict";
import { aBase, cierreDelMes, cuadrarInventario, totalesCuadre } from "./cuadreInventario.ts";

// Ids como los da Dodo IS (las recepciones vienen en mayúsculas).
const MOZ = "11f187589c9da51d27da591f2ff6a0c0", TOC = "11f1aaaa", MASA = "11f1956bb383bd10b3bbafbd53aafc70";

test("unidades: gramos a kg, ml a litros, piezas igual", () => {
  assert.deepEqual(aBase(1500, "Gram"), { cantidad: 1.5, unidad: "kg" });
  assert.deepEqual(aBase(2, "Kilogram"), { cantidad: 2, unidad: "kg" });
  assert.deepEqual(aBase(250, "Milliliter"), { cantidad: 0.25, unidad: "l" });
  assert.deepEqual(aBase(3, "Quantity"), { cantidad: 3, unidad: "pza" });
});

test("cuadre: consumo real contra lo explicado, con bajas de insumo y de producto terminado (mozzarella de noviembre)", () => {
  const [f] = cuadrarInventario({
    inicial: [{ id: MOZ, nombre: "Mozzarella", unidad: "Gram", cantidad: 23780 }],
    final: [{ id: MOZ, nombre: "Mozzarella", unidad: "Gram", cantidad: 62402 }],
    entradas: [{ id: MOZ.toUpperCase(), nombre: "Mozzarella", unidad: "Kilogram", cantidad: 434, importeSinIva: 68_572 }],
    consumos: [
      { id: MOZ, nombre: "Mozzarella", unidad: "Kilogram", tipo: "Sale", cantidad: 256.96, costoSinIva: 40_000 },
      { id: MOZ, nombre: "Mozzarella", unidad: "Kilogram", tipo: "StaffMeal", cantidad: 4.657, costoSinIva: 700 },
      { id: MOZ, nombre: "Mozzarella", unidad: "Kilogram", tipo: "Cancel", cantidad: 5.377, costoSinIva: 850 },
      { id: MOZ, nombre: "Mozzarella", unidad: "Kilogram", tipo: "Defect", cantidad: 0.186, costoSinIva: 29 },
    ],
    bajas: [{ id: MOZ, nombre: "Mozzarella", unidad: "Kilogram", cantidad: 2.505, origen: "producto" }],
    comprados: new Set([MOZ]),
  });
  assert.equal(f.unidad, "kg");
  assert.equal(f.real, 395.378);
  assert.equal(f.explicado, 269.685);
  assert.equal(f.leakage, 125.693);
  assert.equal(f.costo, 158);
  assert.equal(f.leakagePesos, 19_859.49);
  assert.deepEqual(f.avisos, []);
});

test("cuadre: tocino sin entradas registradas sale negativo y lo marca; la masa es semielaborado", () => {
  const filas = cuadrarInventario({
    inicial: [{ id: TOC, nombre: "Tocino", unidad: "Gram", cantidad: 28482 }, { id: MASA, nombre: "Masa 25", unidad: "Quantity", cantidad: 153 }],
    final: [{ id: TOC, nombre: "Tocino", unidad: "Gram", cantidad: 8366 }, { id: MASA, nombre: "Masa 25", unidad: "Quantity", cantidad: 38 }],
    entradas: [],
    consumos: [
      { id: TOC, nombre: "Tocino", unidad: "Kilogram", tipo: "Sale", cantidad: 38.707, costoSinIva: 5_300 },
      { id: MASA, nombre: "Masa 25", unidad: "Quantity", tipo: "Sale", cantidad: 304.5, costoSinIva: 1_660 },
    ],
    bajas: [{ id: TOC, nombre: "Tocino", unidad: "Kilogram", cantidad: 1.022, origen: "insumo" }, { id: MASA, nombre: "Masa 25", unidad: "Quantity", cantidad: 165, origen: "insumo" }],
    comprados: new Set([TOC]),
  });
  const toc = filas.find((f) => f.nombre === "Tocino")!, masa = filas.find((f) => f.nombre === "Masa 25")!;
  assert.equal(toc.leakage, -19.613);
  assert.match(toc.avisos.join(), /faltan entradas/);
  // Sin entradas, el costo sale del consumo.
  assert.equal(toc.costo, Math.round((5_300 / 38.707) * 10_000) / 10_000);
  assert.equal(masa.semielaborado, true);
  assert.equal(masa.real, null);
  assert.equal(masa.bajasInsumo, 165);
  assert.equal(filas.at(-1)!.nombre, "Masa 25");
  const t = totalesCuadre(filas);
  assert.ok(t.sobrante < 0 && t.faltante === 0);
  assert.ok(t.bajas > 0);
});

test("cuadre: sin conteo inicial no se inventa el consumo real", () => {
  const [f] = cuadrarInventario({
    inicial: [], final: [{ id: "p", nombre: "Pepperoni", unidad: "Gram", cantidad: 5308 }],
    entradas: [{ id: "P", nombre: "Pepperoni", unidad: "Kilogram", cantidad: 33.89, importeSinIva: 5_000 }],
    consumos: [{ id: "p", nombre: "Pepperoni", unidad: "Kilogram", tipo: "Sale", cantidad: 64.424, costoSinIva: 9_000 }], bajas: [], comprados: new Set(["p"]),
  });
  assert.equal(f.real, null);
  assert.equal(f.leakage, null);
  assert.deepEqual(f.avisos, ["Sin conteo inicial"]);
});

test("inventario de cierre del mes: el de la madrugada del día 1 (o el del día 2); el de la semana anterior no", () => {
  const revs = [{ terminado_en: "2026-10-26T05:56:00" }, { terminado_en: "2026-11-02T05:08:21" }, { terminado_en: "2026-12-01T05:53:56" }, { terminado_en: "2026-11-23T16:50:31" }];
  assert.equal(cierreDelMes(revs, "2026-10")!.terminado_en, "2026-11-02T05:08:21");
  assert.equal(cierreDelMes(revs, "2026-11")!.terminado_en, "2026-12-01T05:53:56");
  assert.equal(cierreDelMes(revs, "2026-09"), null);
});

test("datos que no cuadran quedan para revisar y fuera de los totales: sin movimiento, receta desproporcionada o entradas en otra unidad", () => {
  const filas = cuadrarInventario({
    inicial: [
      { id: "old", nombre: "Peperoni (old)", unidad: "Quantity", cantidad: 16622 },
      { id: "per", nombre: "Perejil", unidad: "Kilogram", cantidad: 0.6 },
      { id: "che", nombre: "Cheddar", unidad: "Kilogram", cantidad: 9.05 },
      { id: "moz", nombre: "Mozzarella", unidad: "Kilogram", cantidad: 23.78 },
    ],
    final: [
      { id: "old", nombre: "Peperoni (old)", unidad: "Quantity", cantidad: 0 },
      { id: "per", nombre: "Perejil", unidad: "Kilogram", cantidad: 1.53 },
      { id: "che", nombre: "Cheddar", unidad: "Kilogram", cantidad: 34.91 },
      { id: "moz", nombre: "Mozzarella", unidad: "Kilogram", cantidad: 62.4 },
    ],
    entradas: [
      { id: "per", nombre: "Perejil", unidad: "Kilogram", cantidad: 0.4, importeSinIva: 50 },
      { id: "che", nombre: "Cheddar", unidad: "Kilogram", cantidad: 36320, importeSinIva: 5_456 },
      { id: "moz", nombre: "Mozzarella", unidad: "Kilogram", cantidad: 434, importeSinIva: 68_572 },
    ],
    consumos: [
      { id: "per", nombre: "Perejil", unidad: "Kilogram", tipo: "Sale", cantidad: 209.37, costoSinIva: 30_000 },
      { id: "che", nombre: "Cheddar", unidad: "Kilogram", tipo: "Sale", cantidad: 11.65, costoSinIva: 1_700 },
      { id: "moz", nombre: "Mozzarella", unidad: "Kilogram", tipo: "Sale", cantidad: 270, costoSinIva: 42_000 },
    ],
    bajas: [], comprados: new Set(["old", "per", "che", "moz"]),
  });
  const de = (n: string) => filas.find((f) => f.nombre === n)!;
  assert.match(de("Peperoni (old)").revisar!, /Sin entradas ni consumo/);
  assert.match(de("Perejil").revisar!, /receta o la unidad/);
  assert.match(de("Cheddar").revisar!, /unidad de las entradas/);
  assert.equal(de("Mozzarella").revisar, null);
  const t = totalesCuadre(filas);
  assert.equal(t.revisar, 3);
  assert.equal(t.faltante, de("Mozzarella").leakagePesos);
  assert.equal(filas[0].nombre, "Mozzarella");
});
test("valor desproporcionado (unidad mal en Dodo IS): a revisar y fuera de inventario, leakage y write-offs", () => {
  const filas = cuadrarInventario({
    inicial: [{ id: "old", nombre: "Peperoni (old)", unidad: "Quantity", cantidad: 15_920 }, { id: "moz", nombre: "Mozzarella", unidad: "Kilogram", cantidad: 20 }],
    final: [{ id: "old", nombre: "Peperoni (old)", unidad: "Quantity", cantidad: 16_622 }, { id: "moz", nombre: "Mozzarella", unidad: "Kilogram", cantidad: 10 }],
    entradas: [{ id: "moz", nombre: "Mozzarella", unidad: "Kilogram", cantidad: 100, importeSinIva: 16_000 }],
    consumos: [
      { id: "old", nombre: "Peperoni (old)", unidad: "Quantity", tipo: "Sale", cantidad: 26_779.7, costoSinIva: 23_600_000 },
      { id: "moz", nombre: "Mozzarella", unidad: "Kilogram", tipo: "Sale", cantidad: 100, costoSinIva: 16_000 },
    ],
    bajas: [{ id: "old", nombre: "Peperoni (old)", unidad: "Quantity", cantidad: 200, origen: "producto" }],
    comprados: new Set(["old", "moz"]),
  });
  const old = filas.find((f) => f.nombre === "Peperoni (old)")!;
  assert.match(old.revisar!, /desproporcionado/);
  const t = totalesCuadre(filas);
  assert.equal(t.valorFinal, 1_600);
  assert.equal(t.bajas, 0);
  assert.equal(t.faltante, 1_600);
});