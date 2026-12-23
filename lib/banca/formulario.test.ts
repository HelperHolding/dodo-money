import { test } from "node:test";
import assert from "node:assert/strict";
import { aCentavos, armarSolicitud } from "./formulario.ts";
const U = "00000000-0000-0000-0000-00000000000", fd = (o: Record<string, string>, docs: string[] = []) => { const f = new FormData(); for (const [k, v] of Object.entries({ solicitud: U + "1", movimientos: U + "2", lado: "cargo", ...o })) f.set(k, v); docs.forEach((d) => f.append("documento", d)); return f; };

test("pago de factura: solo las facturas marcadas, con monto en pesos", () => {
  const r = armarSolicitud(fd({ modo: "categorizar", categoria: "pago_factura", proveedor: U + "3", [`aplicar_${U}4`]: "$1,000.50", [`aplicar_${U}5`]: "" }));
  assert.equal(r.rpc, "categorizar_banca");
  assert.deepEqual(r.args.p_datos, { categoria: "pago_factura", nota: "", proveedor: U + "3", aplicaciones: [{ factura_id: U + "4", monto: 1000.5 }] });
});
test("las confirmaciones viajan solo si se marcaron", () => {
  const base = { modo: "categorizar", categoria: "gasto", proveedor: U + "3", cuenta_pl: "renta", concepto: "Renta", iva: "" };
  assert.ok(!("otro_pago" in (armarSolicitud(fd(base)).args.p_datos as object)));
  assert.equal((armarSolicitud(fd({ ...base, otro_pago: "si" })).args.p_datos as { otro_pago: boolean }).otro_pago, true);
});
test("categorías que no crean nada usan conciliar_banca y exigen nota", () => {
  assert.throws(() => armarSolicitud(fd({ modo: "categorizar", categoria: "imss", nota: " " })), /nota/);
  const r = armarSolicitud(fd({ modo: "categorizar", categoria: "imss", nota: "SUA" }));
  assert.deepEqual([r.rpc, r.args.p_tipo, r.args.p_concepto], ["conciliar_banca", "sin_documento", "imss_impuestos"]);
  assert.equal(armarSolicitud(fd({ modo: "categorizar", categoria: "nomina" })).args.p_tipo, "nomina");
});
test("una categoría del otro lado o un concepto inventado se rechaza", () => {
  assert.throws(() => armarSolicitud(fd({ modo: "categorizar", categoria: "gasto", lado: "abono" })), /categoría/);
  assert.throws(() => armarSolicitud(fd({ modo: "categorizar", categoria: "otro", nota: "abc", concepto_flujo: "x" })), /concepto/);
});
test("sin categoría no se guarda, en ningún lado", () => {
  for (const lado of ["cargo", "abono"]) assert.throws(() => armarSolicitud(fd({ modo: "categorizar", categoria: "", lado })), /^Error.*: Elige una categoría\.$/);
});
test("emparejar: un solo tipo de documento", () => {
  assert.throws(() => armarSolicitud(fd({ modo: "emparejar" })), /Elige/);
  assert.throws(() => armarSolicitud(fd({ modo: "emparejar", lado: "abono" }, [`venta_dia:${U}6`, `rappi_lote:${U}7:12345`])), /mismo tipo/);
  const r = armarSolicitud(fd({ modo: "emparejar", lado: "abono" }, [`rappi_lote:${U}7:12345`]));
  assert.deepEqual([r.args.p_tipo, r.args.p_concepto, r.args.p_documentos], ["cobro_rappi", "cobranza_rappi", [{ tipo: "rappi_lote", importacion: U + "7", lote: "12345" }]]);
});
test("un importe ambiguo se rechaza; nunca se interpreta", () => {
  assert.deepEqual(["$1,000.50", "0.5", " 12 ", "1,234,567.89"].map(aCentavos), [100050, 50, 1200, 123456789]);
  for (const s of ["", "1,6", "1.000,50", "1.005", "1e3", "-5", "0x10", "$"]) assert.equal(aCentavos(s), null, s);
  const base = { modo: "categorizar", categoria: "gasto", proveedor: U + "3", cuenta_pl: "renta", concepto: "Renta" };
  assert.throws(() => armarSolicitud(fd({ ...base, iva: "1,6" })), /IVA/);
  assert.throws(() => armarSolicitud(fd({ modo: "categorizar", categoria: "pago_factura", proveedor: U + "3", [`aplicar_${U}4`]: "0" })), /monto/);
});
test("sin proveedor o sin facturas no se envía", () => {
  for (const categoria of ["pago_factura", "gasto", "comision_bancaria"]) assert.throws(() => armarSolicitud(fd({ modo: "categorizar", categoria })), /proveedor/);
  assert.throws(() => armarSolicitud(fd({ modo: "categorizar", categoria: "pago_factura", proveedor: U + "3" })), /factura/);
});
test("comisión: viajan la sucursal, el proveedor y cuál es el IVA", () => {
  const r = armarSolicitud(fd({ modo: "categorizar", categoria: "comision_bancaria", proveedor: U + "3", sucursal: "", movimiento_iva: U + "8", movimientos: `${U}2,${U}8` }));
  assert.deepEqual(r.args.p_datos, { categoria: "comision_bancaria", nota: "", proveedor: U + "3", sucursal: "", movimiento_iva: U + "8" });
  assert.deepEqual(r.args.p_movimientos, [U + "2", U + "8"]);
});
test("anticipo: manda motivo y orden; el pago de más solo si se confirmó", () => {
  assert.deepEqual(armarSolicitud(fd({ categoria: "anticipo", proveedor: U + "3", motivo_anticipo: " Anticipo de obra ", orden: "" })).args.p_datos, { categoria: "anticipo", nota: "", proveedor: U + "3", motivo_anticipo: "Anticipo de obra" });
  assert.throws(() => armarSolicitud(fd({ categoria: "anticipo", proveedor: U + "3", motivo_anticipo: "x" })), /motivo/);
  // La orden elegida viaja; una sucursal que sobró de otra categoría, no.
  assert.deepEqual(armarSolicitud(fd({ categoria: "anticipo", proveedor: U + "3", motivo_anticipo: "Anticipo de obra", orden: U + "9", sucursal: U + "7" })).args.p_datos, { categoria: "anticipo", nota: "", proveedor: U + "3", motivo_anticipo: "Anticipo de obra", orden: U + "9" });
  const pago = { categoria: "pago_factura", proveedor: U + "3", ["aplicar_" + U + "4"]: "950", a_favor: "50.00" };
  assert.equal((armarSolicitud(fd({ ...pago, dejar_a_favor: "si" })).args.p_datos as { a_favor: number }).a_favor, 50);
  assert.ok(!("a_favor" in (armarSolicitud(fd(pago)).args.p_datos as object)));
  for (const a_favor of ["", "0"]) assert.throws(() => armarSolicitud(fd({ ...pago, a_favor, dejar_a_favor: "si" })), /queda a favor/);
});
