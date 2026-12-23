import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { avance, faltanPara, leerVistaProyecto, porResponsable } from "./proyectos.ts";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { avisoApertura, type Tarea } from "./tareas.ts";

const t = (x: Partial<Tarea>) => ({ estado: "por_hacer", vence: null, asignado_a: "a", asignado: "Ana", repite: null, depende_apertura: null, depende_apertura_fecha: null, ...x }) as Tarea;

test("avance: porcentaje redondeado; sin tareas no hay avance", () => {
  assert.equal(avance({ total: 7, hechas: 2 }), 29);
  assert.equal(avance({ total: 0, hechas: 0 }), null);
});
test("faltanPara: días contra la fecha objetivo", () => {
  assert.deepEqual(["2027-01-11", "2026-12-24", "2026-12-23", "2026-12-01"].map((d) => faltanPara(d, "2026-12-23")), ["Faltan 19 días", "Falta 1 día", "Hoy", "Fecha pasada"]);
});
test("leerVistaProyecto: lo desconocido cae en checklist", () => {
  assert.deepEqual([undefined, "calendario", "constructor"].map(leerVistaProyecto), ["checklist", "calendario", "checklist"]);
});
test("porResponsable: junta por persona, sin canceladas, y primero quien tiene vencidas", () => {
  const g = porResponsable([t({ asignado: "Ana" }), t({ estado: "hecho" }), t({ estado: "cancelada", asignado_a: "c", asignado: "Celeste" }),
    t({ asignado_a: "b", asignado: "Beto", vence: "2026-12-01" })], "2026-12-23");
  assert.deepEqual(g.map((x) => [x.nombre, x.abiertas.length, x.hechas, x.vencidas]), [["Beto", 1, 0, 1], ["Ana", 1, 1, 0]]);
});
test("avisoApertura: solo una tarea abierta que no se repite y vence después de abrir", () => {
  const dep = { depende_apertura: "Zapopan-3 Belenes", depende_apertura_fecha: "2027-02-01" };
  assert.equal(avisoApertura(t({ ...dep, vence: "2027-02-02" })), "Vence después de la apertura de Zapopan-3 Belenes");
  for (const x of [{ vence: "2027-02-01" }, { vence: null }, { vence: "2027-02-02", estado: "hecho" as const }, { vence: "2027-02-02", repite: "semanal" as const }])
    assert.equal(avisoApertura(t({ ...dep, ...x })), null);
  assert.equal(avisoApertura(t({ vence: "2027-02-02" })), null);
});
