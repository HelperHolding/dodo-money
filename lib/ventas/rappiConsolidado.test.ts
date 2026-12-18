import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { agregadoresConsolidado, rappiConsolidado, type CanalReporte, type ResumenReporte } from "./reporte.ts";

const r = (total: number, pedidos: number, costoPct: number | null = 0.35): ResumenReporte =>
  ({ total, neta: Math.round((total / 1.16) * 100) / 100, iva: Math.round((total - total / 1.16) * 100) / 100, pedidos, ticket: pedidos ? total / pedidos : null, costoPct });
const canal = (clave: CanalReporte["clave"], actual: ResumenReporte, anterior: ResumenReporte | null): CanalReporte =>
  ({ clave, nombre: clave, actual, anterior, dias: [] });

test("rappiConsolidado suma Rappi y Turbo, recalcula el ticket y deja el costo vacío", () => {
  const c = rappiConsolidado([canal("pos", r(2461, 8), null), canal("rappi", r(274, 1), null), canal("turbo", r(544, 2), null)])!;
  assert.equal(c.actual.total, 818);
  assert.equal(c.actual.pedidos, 3);
  assert.equal(c.actual.ticket, 272.67);
  assert.equal(c.actual.costoPct, null);
  assert.equal(c.anterior, null);
});

test("rappiConsolidado compara solo si Rappi y Turbo tienen periodo anterior", () => {
  const ambos = rappiConsolidado([canal("rappi", r(100, 1), r(50, 1)), canal("turbo", r(100, 1), r(150, 2))])!;
  assert.equal(ambos.anterior?.total, 200);
  const uno = rappiConsolidado([canal("rappi", r(100, 1), r(50, 1)), canal("turbo", r(100, 1), null)])!;
  assert.equal(uno.anterior, null);
  assert.equal(rappiConsolidado([canal("pos", r(100, 1), null)]), null);
});

test("el tablero muestra la tarjeta Rappi consolidado con la suma de los % de Rappi", () => {
  const v = readFileSync(new URL("../../components/VentasPorCanal.tsx", import.meta.url), "utf8");
  assert.match(v, /nombre="Rappi consolidado"/);
  assert.match(v, /data-columnas=\{canales\.length\+\(rappi\?1:0\)\+\(agregadores\?1:0\)\}/);
  // La suma de % es solo de Rappi y Turbo: ni POS ni Uber Eats entran a Rappi consolidado.
  assert.match(v, /\(c\.clave!=="rappi"&&c\.clave!=="turbo"\)\|\|participaciones\[i\]===null\?s:\(s\?\?0\)\+participaciones\[i\]!/);
  const css = readFileSync(new URL("../../app/marca.css", import.meta.url), "utf8");
  assert.match(css, /\.tablero-pantalla \.indicadores\[data-columnas="4"\] \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\); \}/);
});

test("agregadoresConsolidado suma Rappi, Turbo y Uber Eats y solo aparece con Uber", () => {
  const sinUber = [canal("pos", r(2461, 8), null), canal("rappi", r(274, 1), null), canal("turbo", r(544, 2), null)];
  assert.equal(agregadoresConsolidado(sinUber), null);
  const a = agregadoresConsolidado([...sinUber, canal("uber", r(2449, 8), null)])!;
  assert.equal(a.actual.total, 3267);
  assert.equal(a.actual.pedidos, 11);
  assert.equal(a.actual.ticket, 297);
  assert.equal(a.actual.costoPct, null);
  // Uber sin periodo anterior: no se compara (no se inventa un cero).
  assert.equal(a.anterior, null);
  const conAnterior = agregadoresConsolidado([canal("rappi", r(100, 1), r(50, 1)), canal("turbo", r(100, 1), r(50, 1)), canal("uber", r(100, 1), r(100, 1))])!;
  assert.equal(conAnterior.anterior?.total, 200);
});

test("el tablero muestra Agregadores consolidado con la suma de todo lo que no es POS", () => {
  const v = readFileSync(new URL("../../components/VentasPorCanal.tsx", import.meta.url), "utf8");
  assert.match(v, /nombre="Agregadores consolidado"/);
  assert.match(v, /c\.clave==="pos"\|\|participaciones\[i\]===null\?s:\(s\?\?0\)\+participaciones\[i\]!/);
  const css = readFileSync(new URL("../../app/marca.css", import.meta.url), "utf8");
  assert.match(css, /\.tablero-pantalla \.indicadores\[data-columnas="6"\]/);
});
