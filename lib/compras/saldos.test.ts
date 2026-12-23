// lib/compras/saldos.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { disponiblePorProveedor, montoPropuesto, nombreSaldo, ordenarSaldos, sobranteDelPago, type SaldoFavor } from "./saldos.ts";
const s = (x: Partial<SaldoFavor>): SaldoFavor => ({ origen: "pago", id: "a", proveedor_id: "p", rfc: "R", fecha: "2026-12-01", original: 100, aplicado: 0, disponible: 100, orden_id: null, motivo: null, referencia: null, anticipo: false, ...x });
test("saldos: primero el de la orden de la factura, luego el más antiguo; sin disponible no aparece", () => {
  const r = ordenarSaldos([s({ id: "nuevo", fecha: "2026-12-05" }), s({ id: "viejo" }), s({ id: "orden", fecha: "2026-12-09", orden_id: "o1" }), s({ id: "usado", disponible: 0 })], ["o1"]);
  assert.deepEqual(r.map((x) => x.id), ["orden", "viejo", "nuevo"]);
});
test("saldos: propone el menor entre lo disponible y lo que debe, al centavo", () => {
  assert.equal(montoPropuesto(100.1, 200), 100.1); assert.equal(montoPropuesto(100, 33.33), 33.33); assert.equal(montoPropuesto(100, 0), 0);
});
test("saldos: nombre de cada origen", () => {
  assert.equal(nombreSaldo(s({ anticipo: true })), "Anticipo"); assert.equal(nombreSaldo(s({})), "Pago de más"); assert.equal(nombreSaldo(s({ origen: "reconocido" })), "Saldo reconocido");
});
test("saldos: total pagado mayor deja la diferencia; vacío no deja nada", () => {
  assert.deepEqual(sobranteDelPago("1,000", 950, true), { total: 1000, aFavor: 50, error: null });
  assert.deepEqual(sobranteDelPago("", 950, true), { total: 950, aFavor: 0, error: null });
  assert.deepEqual(sobranteDelPago("950.00", 950, true), { total: 950, aFavor: 0, error: null });
});
test("saldos: total menor, ambiguo o con factura sin liquidar avisa", () => {
  assert.match(sobranteDelPago("900", 950, true).error!, /menor/); assert.match(sobranteDelPago("1.000,50", 950, true).error!, /números/);
  assert.match(sobranteDelPago("1000", 950, false).error!, /liquida/);
});

test("saldo: suma lo disponible por proveedor en centavos, sin los que ya se usaron", () => {
  assert.deepEqual(disponiblePorProveedor([{ proveedor_id: "a", disponible: 10.1 }, { proveedor_id: "b", disponible: 0 }, { proveedor_id: "a", disponible: 20.2 }]), { a: 30.3 });
});
