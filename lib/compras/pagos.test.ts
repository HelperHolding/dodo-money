import { test } from "node:test";
import assert from "node:assert/strict";
import { fechaDePago, finDeSemana, grupoPorPagar, pagadoDelMes, repartirConAjustes, repartirPago, resumenPagos, revisarPago, type PorPagar, agruparPorDiaDePago, efectoAplicacion, ajustarAplicacion, abonosDelPago, programacionTrasAbono, formaParaResto, textoCuenta, leerMonto, pestanaDe, formaInicial, aplicacionesMarcadas, faltaParaBanco, aFavorDelFiltro } from "./pagos.ts";

const f = (id: string, saldo: number, vence_el: string, pago_programado_el: string | null = null): PorPagar =>
  ({ id, saldo, vence_el, pago_programado_el, estado: "por_pagar" });

test("fecha de pago: la programada o, si no hay, el vencimiento", () => {
  assert.equal(fechaDePago(f("a", 1, "2026-10-10")), "2026-10-10");
  assert.equal(fechaDePago(f("a", 1, "2026-10-10", "2026-10-08")), "2026-10-08");
});

test("reparto: primero lo que se paga antes, hasta el saldo, al centavo", () => {
  const facturas = [f("c", 500, "2026-10-20"), f("a", 300.5, "2026-10-01"), f("b", 400, "2026-10-10", "2026-09-30")];
  assert.deepEqual(repartirPago(1000.01, facturas), {
    aplicaciones: [{ factura_id: "b", monto: 400 }, { factura_id: "a", monto: 300.5 }, { factura_id: "c", monto: 299.51 }], sobrante: 0,
  });
  assert.deepEqual(repartirPago(2000, facturas).sobrante, 799.5);
  assert.deepEqual(repartirPago(0, facturas), { aplicaciones: [], sobrante: 0 });
});

test("revisar un pago antes de registrarlo", () => {
  const saldos = new Map([["a", 300], ["b", 400]]);
  assert.equal(revisarPago(700, [{ factura_id: "a", monto: 300 }, { factura_id: "b", monto: 400 }], saldos), null);
  assert.equal(revisarPago(0, [], saldos), "Escribe el monto del pago.");
  assert.equal(revisarPago(100, [], saldos), "Elige al menos una factura y cuánto se le aplica.");
  assert.equal(revisarPago(500, [{ factura_id: "a", monto: 500 }], saldos), "Lo aplicado a una factura no puede pasar de su saldo ($300.00).");
  assert.equal(revisarPago(500, [{ factura_id: "a", monto: 300 }], saldos), "Lo aplicado ($300.00) no suma el monto del pago ($500.00).");
  assert.equal(revisarPago(100, [{ factura_id: "x", monto: 100 }], saldos), "Una de las facturas ya no tiene saldo por pagar.");
});

test("semana de lunes a domingo", () => {
  assert.equal(finDeSemana("2026-10-01"), "2026-10-04");
  assert.equal(finDeSemana("2026-10-04"), "2026-10-04");
  assert.equal(finDeSemana("2026-10-05"), "2026-10-11");
});

test("agrupar por pagar e indicadores", () => {
  const hoy = "2026-10-01";
  const facturas = [
    f("vencida", 100, "2026-09-25"),
    f("vencida-programada", 50, "2026-09-28", "2026-10-03"),
    f("semana", 200, "2026-10-03"),
    f("mes", 300, "2026-10-20"),
    f("lejos", 400, "2026-12-01"),
  ];
  assert.deepEqual(facturas.map((x) => grupoPorPagar(x, hoy)), ["vencidas", "vencidas", "semana", "despues", "despues"]);
  assert.deepEqual(resumenPagos(facturas, [
    { fecha: "2026-10-01", monto: 1000, anulado: false },
    { fecha: "2026-10-01", monto: 999, anulado: true },
    { fecha: "2026-09-30", monto: 5, anulado: false },
  ], hoy), { vencido: 150, semana: 200, treinta: 500, pagadoMes: 1000 });
});

test("ajuste a mano: las demás facturas se reparten el resto", () => {
  const facturas = [f("a", 300, "2026-10-01"), f("b", 400, "2026-10-02"), f("c", 500, "2026-10-03")];
  // El proveedor pide pagar C completa: con $1,000, el resto ($500) va a A y B por fecha.
  assert.deepEqual(repartirConAjustes(1000, facturas, { c: 500 }), {
    aplicaciones: [{ factura_id: "c", monto: 500 }, { factura_id: "a", monto: 300 }, { factura_id: "b", monto: 200 }], sobrante: 0,
  });
  // Ajustes que ya pasan del monto: no se reparte nada más.
  assert.deepEqual(repartirConAjustes(400, facturas, { c: 500 }).aplicaciones, [{ factura_id: "c", monto: 500 }]);
  // Sin ajustes, igual que repartirPago.
  assert.deepEqual(repartirConAjustes(1000, facturas, {}), repartirPago(1000, facturas));
});

test("pagado del mes desde lo aplicado: respeta el filtro y cuenta pagos distintos", () => {
  const aplicaciones = [
    { pago_id: "p1", fecha: "2026-10-01", monto: 300, anulado: false },
    { pago_id: "p1", fecha: "2026-10-01", monto: 200, anulado: false },
    { pago_id: "p2", fecha: "2026-10-02", monto: 99, anulado: true },
    { pago_id: "p3", fecha: "2026-09-30", monto: 50, anulado: false },
    { pago_id: "p4", fecha: "2026-10-05", monto: 0.1, anulado: false },
    { pago_id: "p4", fecha: "2026-10-05", monto: 0.2, anulado: false },
  ];
  assert.deepEqual(pagadoDelMes(aplicaciones, "2026-10-15"), { monto: 500.3, pagos: 2 });
  assert.deepEqual(pagadoDelMes([], "2026-10-15"), { monto: 0, pagos: 0 });
});

test("fechaDePago: programada, si no la sugerida, si no el vencimiento", () => {
  assert.equal(fechaDePago({ vence_el: "2026-10-14", pago_programado_el: null, pago_sugerido_el: "2026-10-09" }), "2026-10-09");
  assert.equal(fechaDePago({ vence_el: "2026-10-14", pago_programado_el: "2026-10-16", pago_sugerido_el: "2026-10-09" }), "2026-10-16");
  assert.equal(fechaDePago({ vence_el: "2026-10-14", pago_programado_el: null }), "2026-10-14");
});

test("agruparPorDiaDePago: por día con su total; lo atrasado cae en el próximo día de pago", () => {
  const f = (id: string, saldo: number, vence: string, programada: string | null, sugerida: string) =>
    ({ id, saldo, vence_el: vence, pago_programado_el: programada, pago_sugerido_el: sugerida, estado: "por_pagar" as const });
  const g = agruparPorDiaDePago([
    f("a", 100, "2026-10-14", null, "2026-10-09"),
    f("b", 50.5, "2026-10-16", "2026-10-16", "2026-10-16"),
    f("c", 10, "2026-10-01", null, "2026-10-09"),
    f("d", 20, "2026-10-20", "2026-10-02", "2026-10-16"),
  ], "2026-10-06", "2026-10-09");
  assert.deepEqual(g.map((x) => [x.dia, x.total, x.facturas.map((y) => `${y.id}${y.programada ? "P" : ""}${y.atrasada ? "!" : ""}`)]),
    [["2026-10-09", 130, ["a", "c!", "dP!"]], ["2026-10-16", 50.5, ["bP"]]]);
});

test("agruparPorDiaDePago: una vencida sigue marcada aunque ya esté programada", () => {
  const g = agruparPorDiaDePago([
    { id: "v", saldo: 10, vence_el: "2026-10-01", pago_programado_el: "2026-10-09", pago_sugerido_el: "2026-10-09", estado: "por_pagar" as const },
  ], "2026-10-06", "2026-10-09");
  assert.deepEqual([g[0].facturas[0].programada, g[0].facturas[0].atrasada], [true, true]);
});

test("agruparPorDiaDePago: avisa cuando el día de pago cae después del vencimiento", () => {
  // Sábado 17/10: vence el lunes 19 y el viernes 16 ya pasó, así que su día de pago es el 23 (tarde).
  const g = agruparPorDiaDePago([
    { id: "t", saldo: 10, vence_el: "2026-10-19", pago_programado_el: null, pago_sugerido_el: "2026-10-23", estado: "por_pagar" as const },
    { id: "ok", saldo: 10, vence_el: "2026-10-30", pago_programado_el: null, pago_sugerido_el: "2026-10-30", estado: "por_pagar" as const },
  ], "2026-10-17", "2026-10-23");
  const t = g.flatMap((x) => x.facturas).map((x) => [x.id, x.tarde, x.atrasada]);
  assert.deepEqual(t, [["t", true, false], ["ok", false, false]]);
});

test("efecto de lo aplicado: liquida o abona y dice cuánto queda, al centavo", () => {
  assert.deepEqual(efectoAplicacion(1000, 1000), { tipo: "liquida" });
  assert.deepEqual(efectoAplicacion(1000.1, 1000.1), { tipo: "liquida" });
  assert.deepEqual(efectoAplicacion(1000, 400), { tipo: "abono", queda: 600 });
  assert.deepEqual(efectoAplicacion(100.3, 0.1), { tipo: "abono", queda: 100.2 });
  assert.equal(efectoAplicacion(1000, 0), null);
  assert.equal(efectoAplicacion(1000, 1200), null); // pasa del saldo: lo avisa revisarPago
});

test("cambiar lo aplicado a una factura recalcula el monto y congela las demás", () => {
  // Llegó desde la factura A con su saldo; el admin baja el abono a 4,000.
  assert.deepEqual(ajustarAplicacion([{ factura_id: "a", monto: "10000" }, { factura_id: "b", monto: "" }], "a", "4,000"),
    { manual: { a: "4,000", b: "" }, monto: "4000" });
  // Sin factura elegida el monto cayó en A (vence antes); se pasa a B: A en 0 y B con el abono.
  const paso1 = ajustarAplicacion([{ factura_id: "a", monto: "500" }, { factura_id: "b", monto: "" }], "a", "0");
  assert.deepEqual(paso1, { manual: { a: "0", b: "" }, monto: "0" });
  assert.deepEqual(ajustarAplicacion([{ factura_id: "a", monto: paso1.manual.a }, { factura_id: "b", monto: paso1.manual.b }], "b", "500.25"),
    { manual: { a: "0", b: "500.25" }, monto: "500.25" });
  // Centavos sin errores de coma flotante.
  assert.equal(ajustarAplicacion([{ factura_id: "a", monto: "0.1" }, { factura_id: "b", monto: "0.2" }], "b", "0.2").monto, "0.3");
  // Mientras escribe, un campo vacío cuenta como cero.
  assert.equal(ajustarAplicacion([{ factura_id: "a", monto: "300" }], "a", "").monto, "");
});

test("abonos del pago: las facturas que quedan con saldo", () => {
  const saldos = new Map([["a", 1000], ["b", 500], ["c", 0.3]]);
  assert.deepEqual(abonosDelPago([{ factura_id: "a", monto: 400 }, { factura_id: "b", monto: 500 }, { factura_id: "c", monto: 0.1 }], saldos), ["a", "c"]);
  assert.deepEqual(abonosDelPago([{ factura_id: "b", monto: 500 }], saldos), []);
});

test("programación del resto tras un abono", () => {
  // Con fecha para liquidar el resto: se programa ahí.
  assert.deepEqual(programacionTrasAbono("2026-11-06", "2026-11-06", "2026-11-27"), { fecha: "2026-11-27" });
  // Sin fecha: la programación que era para este pago (hoy o antes) se borra y el resto vuelve a su día sugerido.
  assert.deepEqual(programacionTrasAbono("2026-11-06", "2026-11-06", ""), { fecha: null });
  assert.deepEqual(programacionTrasAbono("2026-11-01", "2026-11-06", ""), { fecha: null });
  // Una programación futura se respeta; sin programación no hay nada que hacer.
  assert.equal(programacionTrasAbono("2026-11-20", "2026-11-06", ""), null);
  assert.equal(programacionTrasAbono(null, "2026-11-06", ""), null);
});

test("forma prevista del resto: la que tenía la factura; si no, la del abono", () => {
  assert.equal(formaParaResto("cheque", "transferencia"), "cheque");
  assert.equal(formaParaResto(null, "transferencia"), "transferencia");
  assert.equal(formaParaResto(null, "tarjeta"), "tarjeta");
  assert.equal(formaParaResto(null, "boveda_acumulado"), "efectivo");
  assert.equal(formaParaResto(null, "ventas"), "efectivo");
  assert.equal(formaParaResto(null, "boveda"), "efectivo");
});

test("textoCuenta: banco y terminación, o null si falta algo", () => {
  assert.equal(textoCuenta({ cuenta_banco: "BBVA", cuenta_terminacion: "1234" }), "BBVA ••1234");
  assert.equal(textoCuenta({ cuenta_banco: "BBVA", cuenta_terminacion: null }), null);
  assert.equal(textoCuenta({ cuenta_banco: null, cuenta_terminacion: "1234" }), null);
});

test("leerMonto: formatos mexicanos válidos y ambiguos", () => {
  assert.equal(leerMonto("1,000.50"), 1000.5);
  assert.equal(leerMonto("$1,000.50"), 1000.5);
  assert.equal(leerMonto(" 1000.5 "), 1000.5);
  assert.equal(leerMonto("250"), 250);
  assert.equal(leerMonto("1.000,50"), null);
  assert.equal(leerMonto("12,34"), null);
  assert.equal(leerMonto("1.234"), null);
  assert.equal(leerMonto(""), null);
  assert.equal(leerMonto("abc"), null);
});

test("pestanaDe: cada factura vive en una sola pestaña", () => {
  const f = (vence_el: string, pago_programado_el: string | null) => ({ id: "x", saldo: 1, estado: "por_pagar" as const, vence_el, pago_programado_el });
  const hoy = "2026-12-11";
  assert.equal(pestanaDe(f("2026-12-20", "2026-12-11"), hoy), "hoy");
  assert.equal(pestanaDe(f("2026-12-01", "2026-12-11"), hoy), "hoy"); // vencida pero programada hoy: se paga hoy
  assert.equal(pestanaDe(f("2026-12-01", null), hoy), "vencido");
  assert.equal(pestanaDe(f("2026-12-20", "2026-12-05"), hoy), "vencido"); // su día programado ya pasó
  assert.equal(pestanaDe(f("2026-12-20", null), hoy), "proximos");
  assert.equal(pestanaDe(f("2026-12-01", "2026-12-18"), hoy), "vencido"); // vencida, aunque se reprogramó
});

test("formaInicial: la habitual del proveedor", () => {
  assert.equal(formaInicial("tarjeta"), "tarjeta");
  assert.equal(formaInicial("efectivo"), "boveda_acumulado");
  assert.equal(formaInicial("cheque"), "transferencia");
  assert.equal(formaInicial(null), "transferencia");
});

test("aplicacionesMarcadas: saldo completo por defecto y otra cantidad validada", () => {
  const fs = [{ id: "a", saldo: 1000 }, { id: "b", saldo: 250.5 }];
  assert.deepEqual(aplicacionesMarcadas(fs, new Set(["a", "b"]), {}), {
    aplicaciones: [{ factura_id: "a", monto: 1000 }, { factura_id: "b", monto: 250.5 }], total: 1250.5, error: null,
  });
  assert.deepEqual(aplicacionesMarcadas(fs, new Set(["a"]), { a: "400" }).total, 400);
  assert.match(aplicacionesMarcadas(fs, new Set(["a"]), { a: "1,500" }).error ?? "", /no puede pasar de su saldo/);
  assert.match(aplicacionesMarcadas(fs, new Set(["a"]), { a: "1.000,50" }).error ?? "", /Escribe la cantidad/);
  assert.match(aplicacionesMarcadas(fs, new Set(), {}).error ?? "", /Marca al menos una factura/);
  // Id marcado que ya no existe (p. ej. factura pagada tras refrescar): no debe quedar en silencio.
  assert.match(aplicacionesMarcadas([{ id: "a", saldo: 10 }], new Set(["zzz"]), {}).error ?? "", /Marca al menos una factura/);
  // Otra cantidad de una factura desmarcada no cuenta.
  assert.equal(aplicacionesMarcadas(fs, new Set(["b"]), { a: "10" }).total, 250.5);
});

test("faltaParaBanco: transferencia y tarjeta piden referencia y comprobante", () => {
  const base = { origen: "transferencia", historico: false, referencia: "SPEI 123", comprobante: true };
  assert.equal(faltaParaBanco(base), null);
  assert.match(faltaParaBanco({ ...base, comprobante: false }) ?? "", /Adjunta el comprobante/);
  assert.match(faltaParaBanco({ ...base, referencia: " a " }) ?? "", /Escribe la referencia/);
  assert.equal(faltaParaBanco({ ...base, origen: "boveda_acumulado", referencia: "", comprobante: true }), null);
  assert.equal(faltaParaBanco({ ...base, historico: true, comprobante: true, referencia: "abc" }), null);
});

test("pagado del mes: suma lo que quedó a favor una sola vez y cuenta el pago una vez", () => {
  const pagos = [{ id: "p1", fecha: "2026-12-11", a_favor: 50, anulado_en: null, proveedor_id: "x", rfc_pagador: "R" }, { id: "p2", fecha: "2026-12-11", a_favor: 9, anulado_en: "2026-12-12", proveedor_id: "x", rfc_pagador: "R" }];
  const aplicado = [{ pago_id: "p1", fecha: "2026-12-11", monto: 950, anulado: false }], todo = { proveedor: "", empresa: "", sucursal: "" };
  assert.deepEqual(pagadoDelMes([...aplicado, ...aFavorDelFiltro(pagos, todo)], "2026-12-22"), { monto: 1000, pagos: 1 });
  assert.deepEqual(aFavorDelFiltro(pagos, { ...todo, sucursal: "s" }), []); assert.deepEqual(aFavorDelFiltro(pagos, { ...todo, empresa: "OTRA" }), []);
  assert.deepEqual(aFavorDelFiltro(pagos, { ...todo, proveedor: "y" }), []);
});
