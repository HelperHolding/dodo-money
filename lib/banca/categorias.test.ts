import { test } from "node:test";
import assert from "node:assert/strict";
import { categoriaDeConcepto, categoriasDe, frasePrevia } from "./categorias.ts";

test("cada lado ofrece solo lo que le corresponde", () => {
  const cargo = categoriasDe("cargo").map((c) => c.clave), abono = categoriasDe("abono").map((c) => c.clave);
  assert.ok(cargo.includes("pago_factura") && cargo.includes("gasto") && cargo.includes("comision_bancaria"));
  assert.ok(!abono.includes("pago_factura") && !abono.includes("gasto") && !abono.includes("nomina"));
  assert.ok(abono.includes("deposito_efectivo") && abono.includes("devolucion_proveedor") && abono.includes("traspaso"));
});

test("la frase dice qué se crea y cuánto entra al P&L", () => {
  assert.equal(frasePrevia({ categoria: "comision_bancaria", total: 11.6, iva: 1.6, cuenta: null }),
    "Se registrará un gasto pagado de $11.60. En el P&L entran $10.00 en «Otros gastos»; el IVA no cuenta como gasto.");
  assert.match(frasePrevia({ categoria: "gasto", total: 100, iva: 0, cuenta: "inversiones" }), /no afecta el EBITDA/);
  assert.match(frasePrevia({ categoria: "pago_factura", total: 100, iva: 0, cuenta: null }), /factura ya cuenta/);
  assert.match(frasePrevia({ categoria: "otro", total: 100, iva: 0, cuenta: null }), /No crea pagos ni gastos/);
});

test("un concepto reconocido abre su categoría", () => {
  assert.equal(categoriaDeConcepto("imss_impuestos"), "imss");
  assert.equal(categoriaDeConcepto("prestamo_recibido"), "prestamo");
  assert.equal(categoriaDeConcepto("marketing"), "otro");
});
