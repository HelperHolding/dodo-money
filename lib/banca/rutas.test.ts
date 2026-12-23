import { test } from "node:test";
import assert from "node:assert/strict";
import { rutaAnterior, unicos } from "./rutas.ts";
const c = [{ id: "a" }, { id: "b" }];
test("direcciones anteriores llegan a su cuenta con fechas", () => {
  assert.equal(rutaAnterior({ vista: "conciliacion", cuenta: "b", desde: "2026-12-01", hasta: "2026-12-20" }, c, null), "/banca/cuentas/b?desde=2026-12-01&hasta=2026-12-20");
  assert.equal(rutaAnterior({ vista: "banregio", importacion: "i" }, c, "b"), "/banca/cuentas/b?pestana=todos");
});
test("sin cuenta conocida: la única o el inicio de Banca; otras vistas no redirigen", () => {
  assert.equal(rutaAnterior({ vista: "banregio", cuenta: "zz" }, [{ id: "a" }], null), "/banca/cuentas/a?pestana=todos");
  assert.equal(rutaAnterior({ vista: "conciliacion" }, c, null), "/banca");
  assert.equal(rutaAnterior({ vista: "rappi" }, c, null), null);
  assert.equal(rutaAnterior({}, c, null), null);
});
test("sin cuenta conocida, el periodo llega al inicio de Banca", () => {
  assert.equal(rutaAnterior({ vista: "conciliacion", desde: "2026-12-01", hasta: "2026-12-20" }, c, null), "/banca?desde=2026-12-01&hasta=2026-12-20");
});
test("la cuenta del reporte manda sobre la de la dirección", () => {
  assert.equal(rutaAnterior({ vista: "conciliacion", cuenta: "a", importacion: "i" }, c, "b"), "/banca/cuentas/b");
});
test("un parámetro repetido cuenta una vez: el primero", () => {
  assert.deepEqual(unicos({ vista: ["banregio", "rappi"], cuenta: "b", q: undefined, ok: [] }), { vista: "banregio", cuenta: "b", q: undefined, ok: undefined });
});
