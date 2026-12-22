import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { lunesDeSemana, montoCorto, semanaIso, semanasDelAnio, ventasPorMes, ventasPorSemana } from "./ventasFijas.ts";

const f = (n: number) => `$${n}`;

test("semana ISO: lunes a domingo, la 1 trae el primer jueves", () => {
  assert.deepEqual(semanaIso("2026-01-01"), { anio: 2026, semana: 1 });
  assert.deepEqual(semanaIso("2025-12-29"), { anio: 2026, semana: 1 });
  assert.deepEqual(semanaIso("2025-12-28"), { anio: 2025, semana: 52 });
  assert.deepEqual(semanaIso("2026-12-21"), { anio: 2026, semana: 52 });
  assert.deepEqual(semanaIso("2027-01-03"), { anio: 2026, semana: 53 });
  assert.equal(lunesDeSemana(2026, 52), "2026-12-21");
  assert.equal(lunesDeSemana(2026, 1), "2025-12-29");
  assert.equal(semanasDelAnio(2026), 53);
  assert.equal(semanasDelAnio(2025), 52);
});

test("monto corto para encima de la barra", () => {
  assert.equal(montoCorto(412_345), "$412k");
  assert.equal(montoCorto(1_234_567), "$1.2M");
  assert.equal(montoCorto(999_600), "$1M");
  assert.equal(montoCorto(23_456_789), "$23M");
  assert.equal(montoCorto(850), "$850");
});

test("por semana: suma por semana y año, sin inventar semanas y marcando la de hoy", () => {
  const s = ventasPorSemana({ "2025-12-29": 100, "2026-01-04": 50, "2026-12-21": 30, "2025-06-02": 10, "2026-12-30": 999 }, "2026-12-21", f);
  assert.deepEqual(s.anios, [2025, 2026]);
  assert.equal(s.grupos.length, 53);
  const s1 = s.grupos[0].barras;
  assert.deepEqual(s1.map((b) => b.valor), [null, 150]);
  assert.match(s1[1].detalle, /Semana 1 de 2026 · 29 dic al 4 ene · \$150/);
  const s52 = s.grupos[51].barras.find((b) => b.anio === 2026)!;
  assert.equal(s52.valor, 30);
  assert.equal(s52.enCurso, true);
  assert.match(s52.detalle, /en curso/);
  assert.equal(s.grupos[52].barras.find((b) => b.anio === 2026)!.valor, null, "lo posterior a hoy no cuenta");
});

test("por mes: 12 meses por año con datos, vacíos sin datos y el mes de hoy en curso", () => {
  const s = ventasPorMes({ "2025-11-03": 10, "2025-11-20": 5, "2026-12-01": 7 }, "2026-12-21", f);
  assert.deepEqual(s.anios, [2025, 2026]);
  assert.equal(s.grupos.length, 24);
  assert.equal(s.grupos[10].rotulo, "nov 25");
  assert.equal(s.grupos[10].barras[0].valor, 15);
  assert.equal(s.grupos[0].barras[0].valor, null);
  const dic = s.grupos[23].barras[0];
  assert.equal(dic.valor, 7);
  assert.equal(dic.enCurso, true);
  assert.equal(ventasPorMes({}, "2026-12-21", f).grupos.length, 0);
});
