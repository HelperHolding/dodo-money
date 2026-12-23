import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { deliveryConsolidado, type CanalReporte, type ResumenReporte } from "./reporte.ts";

const r = (total: number, pedidos: number, costoPct: number | null = 0.35): ResumenReporte =>
  ({ total, neta: Math.round((total / 1.16) * 100) / 100, iva: Math.round((total - total / 1.16) * 100) / 100, pedidos, ticket: pedidos ? total / pedidos : null, costoPct });
const canal = (clave: CanalReporte["clave"], actual: ResumenReporte, anterior: ResumenReporte | null): CanalReporte =>
  ({ clave, nombre: clave, actual, anterior, dias: [] });

test("Delivery suma Rappi, Turbo y Uber Eats, recalcula el ticket y deja el costo vacío", () => {
  const d = deliveryConsolidado([canal("pos", r(2461, 8), null), canal("rappi", r(274, 1), null), canal("turbo", r(544, 2), null), canal("uber", r(2449, 8), null)])!;
  assert.equal(d.actual.total, 3267);
  assert.equal(d.actual.pedidos, 11);
  assert.equal(d.actual.ticket, 297);
  assert.equal(d.actual.costoPct, null);
  // Uber sin periodo anterior: no se compara (no se inventa un cero).
  assert.equal(d.anterior, null);
});

test("Delivery aparece con cualquier agregador y compara solo si todos tienen periodo anterior", () => {
  const sinUber = deliveryConsolidado([canal("pos", r(100, 1), null), canal("rappi", r(100, 1), r(50, 1)), canal("turbo", r(100, 1), r(150, 2))])!;
  assert.equal(sinUber.actual.total, 200);
  assert.equal(sinUber.anterior?.total, 200);
  const todos = deliveryConsolidado([canal("rappi", r(100, 1), r(50, 1)), canal("turbo", r(100, 1), r(50, 1)), canal("uber", r(100, 1), r(100, 1))])!;
  assert.equal(todos.anterior?.total, 200);
  assert.equal(deliveryConsolidado([canal("pos", r(100, 1), null)]), null);
});

test("el tablero ya no muestra Rappi consolidado: POS y Delivery arriba y cada agregador abajo en tarjetas chicas", () => {
  const v = readFileSync(new URL("../../components/VentasPorCanal.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(v, /Rappi consolidado|Agregadores consolidado/);
  assert.match(v, /nombre="Delivery"/);
  // El % de Delivery es la suma de los tres agregadores; POS no entra.
  assert.match(v, /!CANALES_DELIVERY\.includes\(c\.clave\)\|\|participaciones\[i\]===null\?s:\(s\?\?0\)\+participaciones\[i\]!/);
  assert.match(v, /className="indicadores indicadores-agregadores"/);
  assert.match(v, /del delivery/);
  const css = readFileSync(new URL("../../app/marca.css", import.meta.url), "utf8");
  assert.match(css, /\.indicadores-agregadores \.indicador-valor \{/);
  assert.match(css, /\.tablero-pantalla \.indicadores\[data-columnas="4"\] \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\); \}/);
});
