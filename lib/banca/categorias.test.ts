import { test } from "node:test";
import assert from "node:assert/strict";
import { categoriaDeConcepto, categoriasDe, frasePrevia, type Categoria } from "./categorias.ts";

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

test("la frase exacta de traspaso, nómina y comisión de cobro", () => {
  const frase = (categoria: Categoria, concepto?: string | null) => frasePrevia({ categoria, total: 100, iva: 0, cuenta: null, concepto });
  const fuera = "No crea pagos ni gastos, el P&L no cambia y queda fuera del Flujo de efectivo: es dinero entre cuentas propias.";
  assert.equal(frase("traspaso"), fuera);
  assert.equal(frase("otro", "traspaso_interno"), fuera);
  const base = "No crea pagos ni gastos y el P&L no cambia; solo entra al Flujo de efectivo.";
  assert.equal(frase("otro", "marketing"), base);
  assert.equal(frase("nomina"), `${base} La nómina del P&L sale de Finanzas → Nómina.`);
  assert.equal(frase("comision_cobro"), `${base} El P&L ya calcula esta comisión por porcentaje.`);
});

test("anticipo: solo en cargos, crea registro y explica que no es gasto", () => {
  assert.ok(categoriasDe("cargo").some((c) => c.clave === "anticipo" && c.crea)); assert.ok(!categoriasDe("abono").some((c) => c.clave === "anticipo"));
  assert.match(frasePrevia({ categoria: "anticipo", total: 500, iva: 0, cuenta: null }), /\$500\.00 a favor.*P&L no cambia/);
  assert.match(frasePrevia({ categoria: "pago_factura", total: 1000, iva: 0, cuenta: null, aFavor: 50 }), /\$950\.00 a la factura y \$50\.00 a favor.*la factura ya cuenta/);
  assert.match(frasePrevia({ categoria: "pago_factura", total: 1000, iva: 0, cuenta: null, aFavor: 50, facturas: 2 }), /\$950\.00 a las facturas y \$50\.00 a favor.*las facturas ya cuentan/);
  assert.match(frasePrevia({ categoria: "pago_factura", total: 1000, iva: 0, cuenta: null, facturas: 2 }), /bajará el saldo de las facturas/);
});
