import { test } from "node:test";
import assert from "node:assert/strict";
import { avisosInventario, cierresFaltantes, separarClaves, traducirRevision, ventanasInventarios, type InventarioGuardado } from "./inventarios.ts";

const S = "260324e5-6f5a-44d8-9a75-f4a4ba3ed10e", T = "957f0b67-c4a2-4f43-924a-78d713839406";
const inv = (id: string, terminado_en: string, sucursal_id = S): InventarioGuardado => ({ id: id.padEnd(32, "0"), sucursal_id, terminado_en, insumos: 176, con_existencia: 120, plantilla: "Inventario Mensual" });

test("revisión de la API → renglón: cuenta insumos y los que tienen existencia", () => {
  const f = traducirRevision({
    id: "11f1ed34c6a92a1e85da0215d5bd9300", typeOfPeriodicity: "Month", finishedAt: "2026-12-01T05:53:56", modifiedAt: "2026-12-01T05:53:56",
    unitId: "11f187558e757f53b0570d952420b810", templateName: "Inventario Mensual ",
    stockItems: [
      { id: "a", name: "Aderezo Ranch", measurementUnit: "Gram", quantity: 0, corrections: [] },
      { id: "b", name: "Mozzarella", measurementUnit: "Kilogram", quantity: 12.5, corrections: [{}] },
    ],
  }, S);
  assert.equal(f.insumos, 2);
  assert.equal(f.con_existencia, 1);
  assert.equal(f.plantilla, "Inventario Mensual");
  assert.deepEqual(f.renglones[1], { id: "b", nombre: "Mozzarella", unidad: "Kilogram", cantidad: 12.5, correcciones: 1 });
});

test("ventanas: tramos de 14 días hasta hoy incluido; el cron mira 45 días y a mano desde la apertura", () => {
  assert.deepEqual(ventanasInventarios("2026-12-02", "2026-11-10"), [
    { from: "2026-11-10T00:00:00", to: "2026-11-24T00:00:00" },
    { from: "2026-11-24T00:00:00", to: "2026-12-03T00:00:00" },
  ]);
  const noche = ventanasInventarios("2026-12-08");
  assert.equal(noche[0].from, "2026-10-25T00:00:00");
  assert.equal(noche.at(-1)!.to, "2026-12-09T00:00:00");
  assert.equal(noche.length, 4);
});

test("cierre de mes: el de la madrugada del día 1 cuenta; sin él, se avisa desde el día 2", () => {
  const nombres = [{ id: S, nombre: "Zapopan-1 La Calma" }, { id: T, nombre: "Zapopan-2 Tec" }];
  const conCierre = [inv("a", "2026-11-23T16:50:31"), inv("b", "2026-12-01T05:53:56")];
  assert.deepEqual(cierresFaltantes(conCierre, nombres, "2026-12-02"), []);
  const sinCierre = [inv("a", "2026-11-23T16:50:31")];
  assert.deepEqual(cierresFaltantes(sinCierre, nombres, "2026-12-02"), [{ sucursal_id: S, sucursal: "Zapopan-1 La Calma", mes: "2026-11" }]);
  // El día 1 todavía no se avisa; una sucursal sin inventarios (en apertura) nunca.
  assert.deepEqual(cierresFaltantes(sinCierre, nombres, "2026-12-01"), []);
  // El del día 30 en la tarde también cuenta como cierre.
  assert.deepEqual(cierresFaltantes([inv("a", "2026-11-23T16:50:31"), inv("c", "2026-11-30T22:10:00")], nombres, "2026-12-05"), []);
});

test("avisos: inventarios nuevos de los últimos 14 días una sola vez por canal, y el cierre faltante", () => {
  const nombres = new Map([[S, "Zapopan-1 La Calma"]]);
  const lista = [inv("a", "2026-11-10T16:50:31"), inv("b", "2026-11-23T16:50:31"), inv("c", "2026-12-01T05:53:56")];
  const avisos = avisosInventario(lista, [], nombres, new Set([`inv:${"b".padEnd(32, "0")}`]), "2026-12-02");
  assert.deepEqual(avisos.map((a) => a.clave), [`inv:${"c".padEnd(32, "0")}`]);
  assert.equal(avisos[0].titulo, "Inventario terminado · Zapopan-1 La Calma");
  assert.equal(avisos[0].detalle, "1 de diciembre, 05:53 · 176 insumos (120 con existencia) · Inventario Mensual");
  const falta = avisosInventario([], [{ sucursal_id: S, sucursal: "Zapopan-1 La Calma", mes: "2026-11" }], nombres, new Set(), "2026-12-02");
  assert.equal(falta[0].clave, `falta:${S}:2026-11`);
  assert.match(falta[0].detalle, /último día de noviembre/);
  assert.deepEqual(avisosInventario([], [{ sucursal_id: S, sucursal: "x", mes: "2026-11" }], nombres, new Set([`falta:${S}:2026-11`]), "2026-12-02"), []);
});

test("separarClaves: las de inventario por un lado y las del calendario por otro", () => {
  const r = separarClaves([`inv:${"c".padEnd(32, "0")}`, `falta:${S}:2026-11`, "obligacion:abc:2026-12-01:vencida", 5]);
  assert.equal(r.inventario.length, 2);
  assert.deepEqual(r.resto, ["obligacion:abc:2026-12-01:vencida", 5]);
});
