import { test } from "node:test";
import assert from "node:assert/strict";
import { leerLiga } from "./liga.ts";

test("liga completa: fecha, hora y total normalizados y búsqueda automática", () => {
  assert.deepEqual(leerLiga({ fecha: "2026-12-02", hora: "15:49", total: "99.00" }), { fecha: "2026-12-02", hora: "15:49", total: "99.00", completa: true });
});

test("hora con segundos, sin dos puntos o de un dígito", () => {
  assert.equal(leerLiga({ hora: "15:49:30" }).hora, "15:49");
  assert.equal(leerLiga({ hora: "1549" }).hora, "15:49");
  assert.equal(leerLiga({ hora: "9:05" }).hora, "09:05");
  assert.equal(leerLiga({ hora: "0905" }).hora, "09:05");
});

test("total con o sin decimales", () => {
  assert.equal(leerLiga({ total: "99" }).total, "99.00");
  assert.equal(leerLiga({ total: "99.5" }).total, "99.50");
  assert.equal(leerLiga({ total: "1234.56" }).total, "1234.56");
});

test("valores inválidos se ignoran y no se busca solo", () => {
  assert.deepEqual(leerLiga({ fecha: "2026-13-40", hora: "25:00", total: "abc" }), { fecha: "", hora: "", total: "", completa: false });
  assert.deepEqual(leerLiga({ fecha: "02/12/2026", hora: "15:60", total: "-5" }), { fecha: "", hora: "", total: "", completa: false });
  assert.equal(leerLiga({ total: "0" }).total, "");
  assert.equal(leerLiga({ total: "99.999" }).total, "");
  assert.equal(leerLiga({ fecha: "2026-02-30" }).fecha, "");
});

test("parcial: llena lo válido sin buscar; sin parámetros queda vacío", () => {
  assert.deepEqual(leerLiga({ fecha: "2026-12-02", total: "99" }), { fecha: "2026-12-02", hora: "", total: "99.00", completa: false });
  assert.deepEqual(leerLiga({}), { fecha: "", hora: "", total: "", completa: false });
});

test("parámetros repetidos: toma el primero", () => {
  assert.equal(leerLiga({ total: ["99", "100"] }).total, "99.00");
});
