import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { avanceDelDia, avancePorCanal, minutosOperacion, recortar, semanaPasada, ultimaHora } from "./avanceDia.ts";

test("el día de operación corta a las 4:00: la madrugada va al final", () => {
  assert.ok(minutosOperacion("01:30") > minutosOperacion("23:00"));
  assert.ok(minutosOperacion("04:00") < minutosOperacion("11:00"));
  assert.equal(ultimaHora([{ hora: "22:10" }, { hora: "00:45:00" }, { hora: "13:00" }]), "00:45");
  assert.equal(ultimaHora([]), null);
});

test("avanceDelDia: fracción de venta y de pedidos hasta la hora de corte, incluida", () => {
  const dia = [{ hora: "12:00", total: 100 }, { hora: "17:59", total: 100 }, { hora: "20:00", total: 200 }];
  assert.deepEqual(avanceDelDia(dia, "17:59"), { venta: 0.5, pedidos: 2 / 3 });
  assert.equal(avanceDelDia([], "17:59"), null);
});

test("avancePorCanal separa POS y Rappi, y sin pedidos de un canal usa el general", () => {
  const dia = [{ hora: "13:00", total: 300 }, { hora: "21:00", total: 100 }, { hora: "21:00", total: 100, agregador: "Rappi" }];
  const a = avancePorCanal(dia, "18:00");
  assert.deepEqual(a.pos, { venta: 0.75, pedidos: 0.5 });
  assert.deepEqual(a.rappi, { venta: 0, pedidos: 0 });
  const soloPos = avancePorCanal(dia.slice(0, 2), "18:00");
  assert.deepEqual(soloPos.rappi, soloPos.general);
});

test("recortar escala venta, neta e IVA por la venta, los pedidos por los pedidos, y recalcula el ticket", () => {
  const r = recortar({ total: 20000, neta: 17241.38, iva: 2758.62, pedidos: 60, ticket: 333.33 }, { venta: 0.4, pedidos: 0.5 });
  assert.deepEqual(r, { total: 8000, neta: 6896.55, iva: 1103.45, pedidos: 30, ticket: 266.67 });
  assert.equal(semanaPasada("2026-12-14"), "2026-12-07");
});

test("el tablero compara «Hoy» con el mismo día de la semana pasada recortado y lo dice en pantalla", () => {
  const p = readFileSync(new URL("../../app/ventas/page.tsx", import.meta.url), "utf8");
  assert.match(p, /const enCurso = periodo\.desde === periodo\.hasta && periodo\.hasta === hoy;/);
  assert.match(p, /enCurso \? \{ desde: semanaPasada\(hoy\), hasta: semanaPasada\(hoy\) \} : periodoAnterior\(periodo\)/);
  assert.match(p, /avancePorCanal\(detallePrevio\.pedidos\.filter\(cuentaComoVenta\), corte\)/);
  assert.match(p, /<TarjetasCanales canales=\{canales\} comparacion=\{comparacion\} \/>/);
  assert.match(p, /enCurso \? ` · cambios /);
  const i = readFileSync(new URL("../../components/Indicadores.tsx", import.meta.url), "utf8");
  assert.match(i, /title=\{comparacion\}/);
});
