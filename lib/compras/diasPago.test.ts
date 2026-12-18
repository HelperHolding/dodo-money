import { test } from "node:test";
import assert from "node:assert/strict";
import { avisoFeriado, diaDePagoSugerido, esDiaDePago, leerDiasPago, motivoReprogramar, proximoDiaDePago, proximosDiasDePago, textoDia } from "./diasPago.ts";

const VIERNES = [5];

test("esDiaDePago y próximo día de pago (el mismo día cuenta)", () => {
  assert.equal(esDiaDePago("2026-10-09", VIERNES), true);
  assert.equal(esDiaDePago("2026-10-10", VIERNES), false);
  assert.equal(proximoDiaDePago("2026-10-09", VIERNES), "2026-10-09");
  assert.equal(proximoDiaDePago("2026-10-10", VIERNES), "2026-10-16");
  assert.equal(proximoDiaDePago("2026-12-26", VIERNES), "2026-12-31"); // el 1/1 es feriado: el día hábil anterior
});

test("diaDePagoSugerido: el viernes en o antes del vencimiento; si ya pasó, el próximo", () => {
  assert.equal(diaDePagoSugerido("2026-10-14", "2026-10-06", VIERNES), "2026-10-09");   // miércoles → viernes anterior
  assert.equal(diaDePagoSugerido("2026-10-16", "2026-10-06", VIERNES), "2026-10-16");   // vence en viernes
  assert.equal(diaDePagoSugerido("2026-10-18", "2026-10-06", VIERNES), "2026-10-16");   // domingo
  assert.equal(diaDePagoSugerido("2026-10-14", "2026-10-12", VIERNES), "2026-10-16");   // el viernes 9 ya pasó
  assert.equal(diaDePagoSugerido("2026-10-01", "2026-10-06", VIERNES), "2026-10-09");   // vencida
  assert.equal(diaDePagoSugerido("2026-10-15", "2026-10-06", [2, 5]), "2026-10-13");    // martes y viernes
});

test("próximos días de pago, texto y lectura del formulario", () => {
  assert.deepEqual(proximosDiasDePago("2026-10-06", [2, 5], 4), ["2026-10-06", "2026-10-09", "2026-10-13", "2026-10-16"]);
  assert.equal(textoDia("2026-10-09"), "Viernes 9/10");
  assert.deepEqual(leerDiasPago(["5"]), { dias: [5] });
  assert.deepEqual(leerDiasPago(["5", "2", "5"]), { dias: [2, 5] });
  assert.deepEqual(leerDiasPago([]), { error: "Elige al menos un día de pago." });
  assert.deepEqual(leerDiasPago(["8"]), { error: "Elige al menos un día de pago." });
});

test("feriados: el día de pago se adelanta al hábil anterior, sin quedar antes de hoy", () => {
  assert.equal(proximoDiaDePago("2026-12-21", VIERNES), "2026-12-24");  // viernes 25 Navidad → jueves 24
  assert.equal(proximoDiaDePago("2026-12-25", VIERNES), "2026-12-31");  // el 24 ya pasó → el siguiente, que también se adelanta
  assert.equal(proximoDiaDePago("2026-12-24", VIERNES), "2026-12-24");
  assert.equal(proximoDiaDePago("2026-04-01", VIERNES), "2026-04-01");  // Viernes Santo → miércoles
  assert.equal(diaDePagoSugerido("2026-12-28", "2026-12-18", VIERNES), "2026-12-24");
  assert.equal(diaDePagoSugerido("2026-12-25", "2026-12-25", VIERNES), "2026-12-31");
  assert.deepEqual(proximosDiasDePago("2026-12-21", VIERNES, 3), ["2026-12-24", "2026-12-31", "2027-01-08"]);
});

test("qué programación hay que revisar: fecha pasada sin pagar o en feriado bancario", () => {
  const hoy = "2026-12-18";
  assert.deepEqual(motivoReprogramar({ pago_programado_el: "2026-12-04" }, hoy), { tipo: "atrasada", texto: "Programada el 4/12, ya pasó" });
  assert.deepEqual(motivoReprogramar({ pago_programado_el: "2026-12-25" }, hoy), { tipo: "feriado", texto: "El 25/12 es feriado bancario (Navidad)" });
  assert.equal(motivoReprogramar({ pago_programado_el: "2026-12-18" }, hoy), null);
  assert.equal(motivoReprogramar({ pago_programado_el: "2026-12-23" }, hoy), null);
  assert.equal(motivoReprogramar({ pago_programado_el: null }, hoy), null);
});

test("aviso al programar en feriado: propone el hábil anterior o, si ya pasó, el siguiente", () => {
  assert.equal(avisoFeriado("2026-12-25", "2026-12-18"), "El Viernes 25/12 es feriado bancario (Navidad): elige otro día, por ejemplo el Jueves 24/12.");
  assert.equal(avisoFeriado("2026-12-25", "2026-12-25"), "El Viernes 25/12 es feriado bancario (Navidad): elige otro día, por ejemplo el Lunes 28/12.");
  assert.equal(avisoFeriado("2026-12-23", "2026-12-18"), null);
});
