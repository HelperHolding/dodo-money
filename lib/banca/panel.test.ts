import { test } from "node:test";
import assert from "node:assert/strict";
import { huellaDe, movimientosDe, pagosParecidos, proveedoresPara, seguirConfirmaciones, SIN_CONFIRMACIONES, sucursalesPara } from "./panel.ts";

const S = [{ id: "a", nombre: "Centro" }, { id: "b", nombre: "Zapopan" }];
test("sucursal: Oficina solo si la razón social la admite; si hay una sola sucursal, ya viene elegida", () => {
  assert.deepEqual(sucursalesPara(S, true), { vacia: "Oficina", obligatoria: false, inicial: "" });
  assert.deepEqual(sucursalesPara(S, false), { vacia: "Elige…", obligatoria: true, inicial: "" });
  assert.deepEqual(sucursalesPara(S.slice(0, 1), false), { vacia: "Elige…", obligatoria: true, inicial: "a" });
  assert.equal(sucursalesPara(S.slice(0, 1), true).inicial, "");
});
test("proveedores: gasto y comisión solo activos; pago de factura suma inactivos con facturas pendientes", () => {
  const p = [{ id: "1", nombre: "Activo", activo: true }, { id: "2", nombre: "Baja con deuda", activo: false }, { id: "3", nombre: "Baja", activo: false }];
  const ids = (c: "gasto" | "comision_bancaria" | "pago_factura") => proveedoresPara(c, p, [{ proveedor_id: "2" }]).map((x) => x.id);
  assert.deepEqual([ids("gasto"), ids("comision_bancaria"), ids("pago_factura")], [["1"], ["1"], ["1", "2"]]);
});

const com = { id: "c", cargo: 10, abono: 0 }, iva = { id: "i", cargo: 1.6, abono: 0 };
const grupo = { movimientos: [com, iva], elegido: "c", sugerencia: { documentos: [], movimientoIva: "i" } };
const ids = (o: Parameters<typeof movimientosDe>[0]) => movimientosDe(o).movimientos.map((m) => m.id);
test("movimientos: la comisión va con su IVA; un pago o gasto usa solo el que se tocó", () => {
  assert.deepEqual(movimientosDe({ ...grupo, modo: "categorizar", categoria: "comision_bancaria", juntos: true }), { movimientos: [com, iva], puedeJuntar: true });
  assert.deepEqual(ids({ ...grupo, modo: "categorizar", categoria: "comision_bancaria", juntos: false }), ["c"]);
  for (const categoria of ["gasto", "pago_factura"] as const)
    assert.deepEqual(movimientosDe({ ...grupo, modo: "categorizar", categoria, juntos: true }), { movimientos: [com], puedeJuntar: false });
  // Una nómina de varias transferencias no es comisión con IVA.
  const nomina = { ...grupo, sugerencia: { documentos: [] }, modo: "categorizar" as const, juntos: true };
  assert.deepEqual([ids({ ...nomina, categoria: "nomina" }), ids({ ...nomina, categoria: "comision_bancaria" })], [["c", "i"], ["c"]]);
});
test("movimientos: un depósito con sus comisiones se empareja completo y se categoriza suelto", () => {
  const netpay = { movimientos: [{ id: "d", cargo: 0, abono: 100 }, com], elegido: "c", sugerencia: { documentos: [{}] }, categoria: "comision_cobro" as const, juntos: true };
  assert.deepEqual([ids({ ...netpay, modo: "emparejar" }), ids({ ...netpay, modo: "categorizar" })], [["d", "c"], ["c"]]);
  assert.deepEqual(ids({ ...grupo, modo: "emparejar", categoria: "gasto", juntos: false }), ["c"]);
});
test("pago parecido: mismo importe en centavos a ±7 días, el más cercano primero; ventas no cuentan", () => {
  const c = (clave: string, fecha: string | null, monto: number) => ({ clave, texto: clave, fecha, monto });
  const lista = [c("pago:lejos", "2026-12-07", 0.3), c("pago:borde", "2026-12-22", 0.3), c("pago:hoy", "2026-12-15", 0.1 + 0.2), c("pago:otro", "2026-12-15", 0.31), c("venta_dia:v", "2026-12-15", 0.3), c("pago:s", null, 0.3)];
  assert.deepEqual(pagosParecidos(lista, 30, "2026-12-15").map((x) => x.clave), ["pago:hoy", "pago:borde"]);
});

const h = (x: Partial<Parameters<typeof huellaDe>[0]> = {}) => huellaDe({ categoria: "gasto", proveedor: "p", movimientos: ["c"], aplicaciones: [], ...x });
test("confirmaciones: la primera se conserva cuando la base pide la segunda con los mismos datos", () => {
  const r1 = { pide: "otro_pago" as const, para: h() }, r2 = { pide: "no_es_factura" as const, para: h() };
  let c = seguirConfirmaciones(SIN_CONFIRMACIONES, h(), r1);
  assert.deepEqual([c.pedidas, c.marcadas], [["otro_pago"], []]);
  c = seguirConfirmaciones({ ...c, marcadas: ["otro_pago"] }, h(), r2);
  assert.deepEqual([c.pedidas, c.marcadas], [["otro_pago", "no_es_factura"], ["otro_pago"]]);
  assert.equal(seguirConfirmaciones(c, h(), r2), c, "sin cambios devuelve lo mismo");
});
test("confirmaciones: se borran al cambiar proveedor, categoría, movimientos o montos, y no regresan", () => {
  const r = { pide: "otro_pago" as const, para: h() };
  for (const otra of [h({ proveedor: "q" }), h({ categoria: "comision_bancaria" }), h({ movimientos: ["c", "i"] }), h({ aplicaciones: [["f", 100]] })]) {
    const c = seguirConfirmaciones({ ...seguirConfirmaciones(SIN_CONFIRMACIONES, h(), r), marcadas: ["otro_pago"] }, otra, r);
    assert.deepEqual([c.pedidas, c.marcadas, c.vencida], [[], [], true]);
    assert.deepEqual(seguirConfirmaciones(c, h(), r).pedidas, []);
  }
});
test("confirmaciones: una respuesta sobre datos que ya cambiaron no pide confirmar los nuevos, pero sí se muestra", () => {
  const c = seguirConfirmaciones(SIN_CONFIRMACIONES, h({ proveedor: "q" }), { pide: "otro_pago", para: h() });
  assert.deepEqual([c.pedidas, c.vencida], [[], false]);
});

test("anticipo: un solo movimiento y solo proveedores activos", () => {
  const ms = [{ id: "a" }, { id: "b" }];
  assert.equal(movimientosDe({ movimientos: ms, elegido: "a", sugerencia: null, modo: "categorizar", categoria: "anticipo", juntos: true }).movimientos.length, 1);
  assert.deepEqual(proveedoresPara("anticipo", [{ id: "p", activo: false }], [{ proveedor_id: "p" }]), []);
});
