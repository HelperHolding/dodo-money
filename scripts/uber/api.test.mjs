import { test } from "node:test";
import assert from "node:assert/strict";
import { importe, estadoListado, fechaHoraListado, fechaHoraMX, opcionesDe, montosDetalle, productosDetalle, pedidoDesdeDetalle, planearVuelta, planearRepaso, rangoHistorial, crearTurno, esLogin, fechaDeCache, nombreCache } from "./api.mjs";

// Respuestas reales del 17-dic-2026 (La Calma), sin datos de cliente ni repartidor.
const item = (o = {}) => ({ orderId: "A61F4", workflowUuid: "17b0e44e-2bf0-451f-acf6-d72c482a61f4", salesTotal: "$149.00", requestedAt: "12/17/2026, 9:33 PM", orderStatus: "ORDER_LIFECYCLE_STATUS_COMPLETED", ...o });
const tamano = (nombre, price) => ({ name: "Elige el tamaño", options: [{ name: nombre, quantity: 1, price, customizations: [] }] });
const A61F4 = {
  requestedAt: 1797563022, orderId: "A61F4",
  eater: { name: "Cliente", phone: "+52 33 0000 0000", deliveryAddress: "Calle 1" }, courier: { name: "Repartidor", phone: "+52 33 0000 0001" },
  checkoutInfo: [
    { key: "Subtotal", amount: "149,00 MXN" }, { key: "MarketingServiceFeeAdjustment", amount: "10,00 MXN" }, { key: "IncomeTaxWithheldForFoodSales", amount: "-3,05 MXN" },
    { key: "TaxWithheld", amount: "-8,42 MXN" }, { key: "OfferMarketingFee", amount: "-9,99 MXN" }, { key: "MerchantFundedFoodPromos", amount: "-20,00 MXN" }, { key: "MarketplaceFee", amount: "-24,19 MXN" },
  ],
  netPayout: "93,35 MXN",
  items: [{ name: "Pepperoni", price: "MX$149.00", quantity: 1, customizations: [tamano("Tradicional Pepperoni 35 cm", "MX$30.00")] }],
};
const C5CE5 = {
  requestedAt: 1797560275, orderId: "5CE5C",
  checkoutInfo: [
    { key: "Subtotal", amount: "428,00 MXN" }, { key: "MarketingServiceFeeAdjustment", amount: "65,80 MXN" }, { key: "IncomeTaxWithheldForFoodSales", amount: "-8,09 MXN" },
    { key: "OfferMarketingFee", amount: "-9,99 MXN" }, { key: "TaxWithheld", amount: "-19,33 MXN" }, { key: "MarketplaceFee", amount: "-63,02 MXN" }, { key: "MerchantFundedFoodPromos", amount: "-131,60 MXN" },
  ],
  netPayout: "261,77 MXN",
  items: [
    { name: "Cheeseburger", price: "MX$279.00", quantity: 1, customizations: [tamano("Tradicional Cheeseburger 30 cm", null)] },
    { name: "Pepperoni", price: "MX$149.00", quantity: 1, customizations: [tamano("Tradicional Pepperoni 35 cm", "MX$30.00")] },
  ],
};

test("importes del portal: coma o punto decimal, miles y signo", () => {
  assert.deepEqual(["149,00 MXN", "-24,19 MXN", "1.234,50 MXN", "MX$149.00", "$1,234.50", "$264.53", "0", "1,234"].map(importe), [149, -24.19, 1234.5, 149, 1234.5, 264.53, 0, 1234]);
  assert.equal(importe(""), null); assert.equal(importe(null), null);
});

test("historial: estado, fecha y hora de la tienda", () => {
  assert.equal(estadoListado(item()), "Finalizado");
  assert.equal(estadoListado(item({ orderStatus: "ORDER_LIFECYCLE_STATUS_CANCELED" })), "Cancelado");
  assert.equal(estadoListado(item({ orderStatus: "ORDER_LIFECYCLE_STATUS_MISSED" })), "Cancelado");
  assert.equal(estadoListado(item({ orderStatus: "ORDER_LIFECYCLE_STATUS_PREPARING" })), null);
  assert.deepEqual(fechaHoraListado(item()), { fecha: "2026-12-17", hora: "21:33" });
  assert.deepEqual(fechaHoraListado(item({ requestedAt: "1/2/2027, 12:05 AM" })), { fecha: "2027-01-02", hora: "00:05" });
  assert.deepEqual(fechaHoraListado(item({ requestedAt: "12/17/2026, 12:30 PM" })), { fecha: "2026-12-17", hora: "12:30" });
  assert.equal(fechaHoraListado(item({ requestedAt: "ayer" })), null);
  assert.deepEqual(fechaHoraMX(1797563022), { fecha: "2026-12-17", hora: "21:03" });
});

test("detalle: montos con centavos que cuadran con el neto", () => {
  const m = montosDetalle(A61F4);
  assert.deepEqual({ ...m, conceptos: undefined }, { subtotal: 149, promo_restaurante: 20, comision: 24.19, cargo_oferta: 9.99, ajuste_marketing: 10, retencion_iva: 8.42, retencion_isr: 3.05, otros: 0, neto: 93.35, conceptos: undefined, avisos: [] });
  assert.equal(m.conceptos.MarketplaceFee, -24.19);
  const raro = montosDetalle({ ...A61F4, checkoutInfo: [...A61F4.checkoutInfo, { key: "Tip", amount: "15,00 MXN" }], netPayout: "108,35 MXN" });
  assert.equal(raro.otros, 15); assert.deepEqual(raro.avisos, []);
  const descuadre = montosDetalle({ ...A61F4, netPayout: "93,00 MXN" });
  assert.equal(descuadre.otros, -0.35); assert.equal(descuadre.avisos.length, 1);
});

test("detalle: opciones y productos; el precio del renglón ya incluye sus opciones", () => {
  assert.equal(opcionesDe(A61F4.items[0]), "Tradicional Pepperoni 35 cm");
  assert.equal(opcionesDe({ customizations: [{ options: [{ name: "Pizza", quantity: 1, customizations: [{ options: [{ name: "Dip de ajo", quantity: 2 }] }] }] }] }), "Pizza · 2x Dip de ajo");
  assert.deepEqual(productosDetalle(C5CE5, "x", 428).map((p) => [p.linea, p.nombre, p.importe]), [[1, "Cheeseburger", 279], [2, "Pepperoni", 149]]);
  // Dos piezas de un renglón: si los precios no suman el subtotal pero precio × cantidad sí, el precio era unitario.
  const doble = { items: [{ name: "Pepperoni", price: "MX$149.00", quantity: 2, customizations: [] }] };
  assert.equal(productosDetalle(doble, "x", 298)[0].importe, 298);
  assert.equal(productosDetalle(doble, "x", 149)[0].importe, 149);
});

test("pedido completo sin datos personales", () => {
  const r = pedidoDesdeDetalle(item(), A61F4);
  assert.deepEqual(r.orden, { uber_id: "17b0e44e-2bf0-451f-acf6-d72c482a61f4", pedido: "A61F4", fecha: "2026-12-17", hora: "21:03", estado: "Finalizado", subtotal: 149, promo_restaurante: 20, comision: 24.19,
    cargo_oferta: 9.99, ajuste_marketing: 10, retencion_iva: 8.42, retencion_isr: 3.05, otros: 0, neto: 93.35, conceptos: r.orden.conceptos });
  assert.deepEqual(r.productos, [{ uber_id: r.orden.uber_id, linea: 1, nombre: "Pepperoni", opciones: "Tradicional Pepperoni 35 cm", cantidad: 1, importe: 149 }]);
  assert.doesNotMatch(JSON.stringify(r), /Cliente|Repartidor|\+52|Calle/);
  assert.equal(pedidoDesdeDetalle(item({ orderStatus: "ORDER_LIFECYCLE_STATUS_PREPARING" }), A61F4), null);
  assert.throws(() => pedidoDesdeDetalle(item(), { ...A61F4, items: [] }), /productos suman/);
  assert.throws(() => pedidoDesdeDetalle(item(), { ...A61F4, checkoutInfo: [] }), /subtotal/);
  assert.throws(() => pedidoDesdeDetalle(item({ workflowUuid: "x" }), A61F4), /workflowUuid/);
  const cancelado = pedidoDesdeDetalle(item({ orderStatus: "ORDER_LIFECYCLE_STATUS_CANCELED" }), { orderId: "A61F4", requestedAt: 1797563022, checkoutInfo: [], items: A61F4.items, netPayout: "0,00 MXN" });
  assert.equal(cancelado.orden.estado, "Cancelado"); assert.equal(cancelado.orden.subtotal, 0); assert.deepEqual(cancelado.productos, []);
});

test("vuelta y repaso: en curso se saltan, caché se reutiliza y los cambios de estado se reabren", () => {
  const a = item(), b = item({ orderId: "5CE5C", workflowUuid: "0b556141-aa80-4556-a339-ab7bf705ce5c" }), c = item({ orderId: "C3141", workflowUuid: "fd8537b5-1e5a-4e54-a4b7-2ef1b0bc3141", orderStatus: "X_PREPARING" });
  const otroDia = item({ orderId: "F24E7", workflowUuid: "7347b54c-af0c-4f6e-bbc5-2ee0da3f24e7", requestedAt: "12/16/2026, 2:30 PM" });
  const cache = { [a.workflowUuid]: { orden: { estado: "Finalizado" } }, [b.workflowUuid]: { orden: { estado: "Cancelado" } } };
  const v = planearVuelta([a, b, c, otroDia], "2026-12-17", cache);
  assert.equal(v.reusar.length, 1); assert.deepEqual(v.abrir.map((x) => x.orderId), ["5CE5C"]); assert.equal(v.enCurso, 1);
  assert.deepEqual(v.cambios, [{ uber_id: b.workflowUuid, pedido: "5CE5C", fecha: "2026-12-17", de: "Cancelado", a: "Finalizado" }]);
  const r = planearRepaso([a, b], "2026-12-17", { [b.workflowUuid]: { orden: { estado: "Cancelado" } } });
  assert.deepEqual(r.abrir.map((x) => x.orderId), ["5CE5C"]); assert.deepEqual(Object.keys(r.base), [a.workflowUuid]);
});

test("rango del historial que cubre las fechas pedidas", () => {
  assert.equal(rangoHistorial("2026-12-18", "2026-12-18", "2026-12-18"), "today");
  assert.equal(rangoHistorial("2026-12-17", "2026-12-17", "2026-12-18"), "last_7_days");
  assert.equal(rangoHistorial("2026-12-11", "2026-12-17", "2026-12-18"), "last_7_days");
  assert.equal(rangoHistorial("2026-12-10", "2026-12-17", "2026-12-18"), "last_30_days");
  assert.equal(rangoHistorial("2026-10-01", "2026-12-17", "2026-12-18"), "last_12_weeks");
  assert.equal(rangoHistorial("2026-12-17", "2026-12-18", "2026-12-18"), null);
  assert.equal(rangoHistorial("2026-01-01", "2026-01-02", "2026-12-18"), null);
});

test("turno, login y caché", async () => {
  const turno = crearTurno();
  let soltar; const primero = turno(() => new Promise((r) => { soltar = r; }));
  assert.deepEqual(await turno(async () => 1), { ocupado: true });
  soltar(5); assert.deepEqual(await primero, { ocupado: false, resultado: 5 });
  assert.equal(esLogin("https://auth.uber.com/v2/?next_url=x"), true);
  assert.equal(esLogin("https://merchants.ubereats.com/manager/orders"), false);
  assert.equal(fechaDeCache(nombreCache("2026-12-17")), "2026-12-17"); assert.equal(fechaDeCache("sesion.json"), null);
});
