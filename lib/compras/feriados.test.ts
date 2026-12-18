import { test } from "node:test";
import assert from "node:assert/strict";
import { diaHabilAnterior, esHabilBancario, feriadoBancario } from "./feriados.ts";

test("feriados bancarios fijos y por lunes", () => {
  assert.equal(feriadoBancario("2026-12-25"), "Navidad");
  assert.equal(feriadoBancario("2027-01-01"), "Año Nuevo");
  assert.equal(feriadoBancario("2026-12-12"), "Día de la Virgen de Guadalupe");
  assert.equal(feriadoBancario("2026-11-02"), "Día de Muertos");
  assert.equal(feriadoBancario("2026-09-16"), "Independencia");
  assert.equal(feriadoBancario("2026-05-01"), "Día del Trabajo");
  assert.equal(feriadoBancario("2027-02-01"), "Día de la Constitución"); // primer lunes de febrero
  assert.equal(feriadoBancario("2027-03-15"), "Natalicio de Benito Juárez"); // tercer lunes de marzo
  assert.equal(feriadoBancario("2026-11-16"), "Revolución Mexicana"); // tercer lunes de noviembre
  assert.equal(feriadoBancario("2030-10-01"), "Transmisión del Poder Ejecutivo");
  assert.equal(feriadoBancario("2026-10-01"), null); // no es año de transmisión
  assert.equal(feriadoBancario("2026-12-18"), null);
});

test("Semana Santa: jueves y viernes, según la Pascua de cada año", () => {
  assert.equal(feriadoBancario("2026-04-02"), "Jueves Santo");
  assert.equal(feriadoBancario("2026-04-03"), "Viernes Santo");
  assert.equal(feriadoBancario("2027-03-25"), "Jueves Santo");
  assert.equal(feriadoBancario("2027-03-26"), "Viernes Santo");
  assert.equal(feriadoBancario("2026-04-06"), null);
});

test("día hábil bancario: ni fin de semana ni feriado; el anterior salta ambos", () => {
  assert.equal(esHabilBancario("2026-12-24"), true);
  assert.equal(esHabilBancario("2026-12-25"), false);
  assert.equal(esHabilBancario("2026-12-26"), false);
  assert.equal(diaHabilAnterior("2026-12-25"), "2026-12-24");
  assert.equal(diaHabilAnterior("2027-01-01"), "2026-12-31");
  assert.equal(diaHabilAnterior("2026-04-03"), "2026-04-01"); // Viernes Santo → miércoles
  assert.equal(diaHabilAnterior("2026-11-16"), "2026-11-13"); // lunes feriado → viernes
});
