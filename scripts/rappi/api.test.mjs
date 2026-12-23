import test from "node:test";
import assert from "node:assert/strict";
import { ordenDesdeApi, estadoDesdeApi, montosApi, fechaListado, sinRechazoSuelto, esDetalleOrden } from "./api.mjs";

// Forma real de la API (orden 2482139768 del 20/10/2026), sin datos de cliente ni repartidor.
const totales = (sub, rest, subRest, rappi, total) => ({ total: { id: "suggested_total", value: total }, details: [{ id: "subtotal", value: sub }, { id: "discounts_partner_store", value: -rest }, { id: "subtotal_rest", value: subRest }, { id: "discounts_rappi", value: -rappi }] });
const topping = (description, order_product_topping_id, units = 1) => ({ description, order_product_topping_id, units });
const detalle = (cambios = {}) => ({
  id: 2482139768, state: "pending_review", created_at: "2026-10-20 22:52:32", payment_method: "Apple Pay - american_express",
  products: [
    { name: "Pizza Cheeseburger", units: 1, total_price: 346, toppings: [topping("Dip de Buffalo", 1359332182), topping("35 cm", 1359332180), topping("Tradicional", 1359332181)] },
    { name: "Rolls de manzana", units: 1, total_price: 65, toppings: [] },
  ],
  order_totals: totales(411, 0, 411, 68.8, 342.2),
  ...cambios,
});

test("API Rappi: orden completa con centavos, opciones en orden de registro y separador ·", () => {
  const r = ordenDesdeApi(detalle(), "MX1930486109");
  assert.deepEqual(r.orden, { rappi_id: "2482139768", tienda_id: "MX1930486109", fecha: "2026-10-20", hora: "22:52", estado: "Finalizado", pago: "Apple Pay - american_express", bruto: 411, descuento_restaurante: 0, subtotal_restaurante: 411, descuento_rappi: 68.8, facturar: 342.2 });
  assert.deepEqual(r.productos.map((p) => [p.linea, p.nombre, p.opciones, p.cantidad, p.importe]), [[1, "Pizza Cheeseburger", "35 cm · Tradicional · Dip de Buffalo", 1, 346], [2, "Rolls de manzana", "", 1, 65]]);
});
test("API Rappi: estados como los etiqueta el portal", () => {
  for (const s of ["finished", "pending_review", "on_the_route", "arrive", "close_order", "finished_order"]) assert.equal(estadoDesdeApi({ state: s }), "Finalizado", s);
  for (const s of ["canceled_by_early_regret", "canceled_with_charge", "cancelled"]) assert.equal(estadoDesdeApi({ state: s }), "Cancelado", s);
  for (const s of ["created", "in_store", "in_progress", "scheduled", ""]) assert.equal(estadoDesdeApi({ state: s }), null, s);
  assert.equal(estadoDesdeApi({ state: "finished", has_claims: true }), "Con reclamo");
  assert.equal(ordenDesdeApi(detalle({ state: "in_progress" }), "MX1"), null);
});
test("API Rappi: opciones con varias unidades y espacios de Rappi", () => {
  const r = ordenDesdeApi(detalle({ products: [{ name: " Pepperoni ", units: 2, total_price: 411, toppings: [topping("30 cm ", 1), topping("Dip de Ranch", 2, 2)] }] }), "MX1");
  assert.equal(r.productos[0].nombre, "Pepperoni"); assert.equal(r.productos[0].opciones, "30 cm · 2x Dip de Ranch"); assert.equal(r.productos[0].cantidad, 2);
});
test("API Rappi: rechaza montos o renglones que no cuadran", () => {
  assert.throws(() => ordenDesdeApi(detalle({ order_totals: totales(412, 0, 412, 68.8, 343.2) }), "MX1"), /renglones suman 411/);
  assert.throws(() => ordenDesdeApi(detalle({ order_totals: totales(411, 0, 411, 68.8, 342) }), "MX1"), /no cuadran/);
  assert.throws(() => ordenDesdeApi(detalle({ order_totals: undefined }), "MX1"), /sin totales/);
  assert.throws(() => ordenDesdeApi(detalle({ payment_method: "" }), "MX1"), /método de pago/);
});
test("API Rappi: absorbe el centavo de redondeo de Rappi en el descuento", () => {
  // Orden real 2493277090 (01/12/2026, Solo Dodo Coca-Cola): 240 − 68.70 = 171.30 − 108.40 = 62.90, Rappi reporta 62.91.
  const real = detalle({ id: 2493277090, created_at: "2026-12-01 19:41:10", products: [{ name: "Solo Dodo Coca-Cola", units: 1, total_price: 240, toppings: [topping("Jamon y Champiñones", 1), topping("Coca Cola Light 600ml", 2)] }],
    order_totals: totales(240, 68.7, 171.3, 108.4, 62.91) });
  const r = ordenDesdeApi(real, "MX1930486109").orden;
  assert.deepEqual([r.bruto, r.descuento_restaurante, r.subtotal_restaurante, r.descuento_rappi, r.facturar], [240, 68.7, 171.3, 108.39, 62.91]);
  // También en el descuento del restaurante, y con 2 centavos de tolerancia como máximo.
  const rest = ordenDesdeApi(detalle({ order_totals: totales(411, 10.01, 401, 58.8, 342.2) }), "MX1").orden;
  assert.deepEqual([rest.descuento_restaurante, rest.subtotal_restaurante, rest.descuento_rappi], [10, 401, 58.8]);
  assert.throws(() => ordenDesdeApi(detalle({ order_totals: totales(411, 0, 411, 68.8, 342.23) }), "MX1"), /no cuadran/);
});
test("API Rappi: montos sin descuentos y fecha del listado", () => {
  assert.deepEqual(montosApi({ order_totals: { total: { value: 199 }, details: [{ id: "subtotal", value: 199 }] } }), { bruto: 199, descuento_restaurante: 0, subtotal_restaurante: 199, descuento_rappi: 0, facturar: 199 });
  assert.equal(fechaListado({ created_at: "2026-10-20 22:52:32" }), "2026-10-20");
});

import { avanzarConReintentos } from "./api.mjs";
test("historial: si el portal falla al cambiar de página, pulsa «Reintentar» sin volver a dar «siguiente»", async () => {
  // Simula el portal: la página pedida falla `fallaVeces` veces y luego carga.
  const portal = (fallaVeces, hayBoton = true) => {
    const s = { clics: 0, reintentos: 0, fallos: 0, cargada: false };
    const pedir = () => setTimeout(() => { if (s.fallos < fallaVeces) s.fallos++; else s.cargada = true; }, 5);
    return { s, o: { siguiente: async () => { s.clics++; pedir(); }, reintentar: async () => { if (!hayBoton) return false; s.reintentos++; pedir(); return true; },
      cargo: () => s.cargada, fallos: () => s.fallos, espera: 500 } };
  };
  let p = portal(0); assert.equal(await avanzarConReintentos(p.o), true); assert.deepEqual([p.s.clics, p.s.reintentos], [1, 0]);
  p = portal(2); assert.equal(await avanzarConReintentos(p.o), true); assert.deepEqual([p.s.clics, p.s.reintentos], [1, 2]);
  p = portal(9); assert.equal(await avanzarConReintentos({ ...p.o, intentos: 3 }), false); assert.deepEqual([p.s.clics, p.s.reintentos], [1, 3]);
  p = portal(1, false); assert.equal(await avanzarConReintentos(p.o), false); assert.equal(p.s.clics, 1);
});

import { clicSiguiente } from "./api.mjs";
test("historial: si algo tapa «siguiente», manda el clic directo al botón en vez de tumbar la corrida", async () => {
  const boton = (tapado) => {
    const s = { clics: 0, eventos: [], timeout: null };
    return { s, b: { click: async (o) => { s.timeout = o?.timeout; if (tapado) throw Error("locator.click: Timeout exceeded"); s.clics++; }, dispatchEvent: async (t) => { s.eventos.push(t); } } };
  };
  let x = boton(false); assert.equal(await clicSiguiente(x.b, 50), "clic"); assert.deepEqual([x.s.clics, x.s.eventos, x.s.timeout], [1, [], 50]);
  x = boton(true); assert.equal(await clicSiguiente(x.b, 50), "evento"); assert.deepEqual([x.s.clics, x.s.eventos], [0, ["click"]]);
});

import { planearVuelta } from "./api.mjs";
test("vuelta en vivo: salta en curso, reutiliza terminadas en caché y abre el resto", () => {
  const it = (id, state, created_at = "2026-10-21 13:00:00", extra = {}) => ({ id, state, created_at, ...extra });
  const cache = { 1: { orden: { estado: "Finalizado" }, productos: [] }, 2: { orden: { estado: "Finalizado" }, productos: [] } };
  const r = planearVuelta([
    it(1, "pending_review"),                       // en caché igual → reutiliza
    it(2, "canceled_by_early_regret"),             // cambió de estado → abre
    it(3, "in_store"),                             // en curso → salta
    it(4, "finished"),                             // nueva → abre
    it(5, "finished", "2026-10-20 23:59:00"),      // otro día → ignora
    it(6, "finished", "2026-10-21 14:00:00", { has_claims: true }),
  ], "2026-10-21", cache);
  assert.deepEqual(r.abrir, ["2", "4", "6"]);
  assert.equal(r.reusar.length, 1); assert.equal(r.enCurso, 1);
  assert.deepEqual(planearVuelta([it(1, "finished")], "2026-10-21").abrir, ["1"]);
});

import { planearRepaso } from "./api.mjs";
test("vuelta en vivo: reporta la cancelación de una orden ya importada como finalizada", () => {
  const cache = { 7: { orden: { estado: "Finalizado" }, productos: [] }, 8: { base: true, orden: { estado: "Finalizado" } } };
  const r = planearVuelta([{ id: 7, state: "canceled_by_partner_inactivity", created_at: "2026-10-21 13:00:00" }, { id: 8, state: "finished", created_at: "2026-10-21 13:10:00" }], "2026-10-21", cache);
  assert.deepEqual(r.abrir, ["7", "8"]); // la de referencia (base) no se reutiliza: hay que abrirla
  assert.deepEqual(r.cambios, [{ rappi_id: "7", fecha: "2026-10-21", de: "Finalizado", a: "Cancelado" }]);
});
test("repaso de días cerrados: solo abre las que cambiaron y no mueve las no registradas", () => {
  const it = (id, state) => ({ id, state, created_at: "2026-10-18 13:00:00" });
  const cache = { 1: { orden: { estado: "Finalizado" }, productos: [] }, 2: { base: true, orden: { estado: "Finalizado" } }, 3: { orden: { estado: "Finalizado" }, productos: [] } };
  const r = planearRepaso([it(1, "canceled_with_charge"), it(2, "canceled_by_early_regret"), it(3, "finished"), it(4, "finished"), it(5, "in_store")], "2026-10-18", cache);
  assert.deepEqual(r.abrir, ["1", "2"]);
  assert.deepEqual(r.cambios.map((c) => `${c.rappi_id}:${c.de}>${c.a}`), ["1:Finalizado>Cancelado", "2:Finalizado>Cancelado"]);
  assert.deepEqual(r.base, { 4: { base: true, orden: { estado: "Finalizado" } } }); // nueva referencia, sin reimportar
  assert.deepEqual(planearRepaso([it(1, "finished")], "2026-10-18", {}).abrir, []);
});

import { esperarHasta } from "./api.mjs";
test("esperarHasta: espera a que la condición se cumpla y respeta el tope", async () => {
  let n = 0; const t0 = Date.now();
  assert.equal(await esperarHasta(() => ++n >= 3, 2000, 10), true);
  assert.equal(n, 3);
  assert.equal(await esperarHasta(() => false, 60, 10), false);
  assert.ok(Date.now() - t0 < 1000);
  // Una condición que se cumple tarde (como el JSON del portal que tarda más de 500 ms) sí se alcanza.
  let listo = false; setTimeout(() => { listo = true; }, 700);
  assert.equal(await esperarHasta(() => listo, 3000, 50), true);
});

test("sinRechazoSuelto: si nadie la espera no hay rechazo suelto; si se espera, sigue fallando", async () => {
  const sueltos = [];
  const anotar = (e) => sueltos.push(e);
  process.on("unhandledRejection", anotar);
  try {
    sinRechazoSuelto(Promise.reject(new Error("Timeout 60000ms"))); // como abrirOrden cuando abrir() devuelve false
    const esperada = sinRechazoSuelto(new Promise((_, no) => setTimeout(() => no(new Error("otro")), 5)));
    await assert.rejects(esperada, /otro/);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(sueltos, []);
  } finally {
    process.off("unhandledRejection", anotar);
  }
});

import { tiendasPermitidas, elegirTienda, nombreCache, fechaDeCache } from "./api.mjs";
test("tiendas: principal primero, Turbo de RAPPI_TIENDAS, sin repetidos ni basura", () => {
  assert.deepEqual(tiendasPermitidas("MX1930494033, MX1930486109,,x1,", "MX1930486109"), ["MX1930486109", "MX1930494033"]);
  assert.deepEqual(tiendasPermitidas(undefined, "MX1930486109"), ["MX1930486109"]);
  const t = ["MX1930486109", "MX1930494033"];
  assert.equal(elegirTienda(undefined, t), "MX1930486109");
  assert.equal(elegirTienda("", t), "MX1930486109");
  assert.equal(elegirTienda(" MX1930494033 ", t), "MX1930494033");
  assert.throws(() => elegirTienda("MX999", t), /RAPPI_TIENDAS/);
});
test("caché por tienda: la principal conserva el nombre viejo y la limpieza reconoce ambas", () => {
  assert.equal(nombreCache("MX1930486109", "2026-11-09", "MX1930486109"), "cache-2026-11-09.json");
  assert.equal(nombreCache("MX1930494033", "2026-11-09", "MX1930486109"), "cache-MX1930494033-2026-11-09.json");
  assert.equal(fechaDeCache("cache-2026-11-09.json"), "2026-11-09");
  assert.equal(fechaDeCache("cache-MX1930494033-2026-11-09.json"), "2026-11-09");
  assert.equal(fechaDeCache("cache-2026-11-09.json.tmp"), null);
  assert.equal(fechaDeCache("sesion.json"), null);
});
import { crearTurnos } from "./api.mjs";
test("turnos: otra tienda espera a que termine la primera; la misma tienda empalmada se salta", async () => {
  const turno = crearTurnos(), orden = [];
  const tarea = (nombre, ms) => async () => { orden.push(`inicia ${nombre}`); await new Promise((r) => setTimeout(r, ms)); orden.push(`termina ${nombre}`); return nombre; };
  const [calma, turbo, otraCalma] = await Promise.all([turno("MX1", tarea("calma", 30)), turno("MX2", tarea("turbo", 5)), turno("MX1", tarea("calma2", 5))]);
  assert.deepEqual(calma, { ocupado: false, resultado: "calma" });
  assert.deepEqual(turbo, { ocupado: false, resultado: "turbo" });
  assert.deepEqual(otraCalma, { ocupado: true });
  assert.deepEqual(orden, ["inicia calma", "termina calma", "inicia turbo", "termina turbo"]);
  // Un error no traba la fila: la siguiente corrida arranca y la tienda queda libre.
  await assert.rejects(turno("MX1", async () => { throw new Error("falla"); }), /falla/);
  assert.deepEqual(await turno("MX1", async () => "otra vez"), { ocupado: false, resultado: "otra vez" });
});

test("detalle de orden: no confunde la linea de tiempo con el detalle", () => {
  // 15/12/2026: el portal pide tambien .../orders/{id}/timeline y suele responder antes que el detalle.
  const base = "https://services.mxgrability.rappi.com/api/rs-platform-gateway/orders/partner/status/v2/store/1930486109/orders/2497158987";
  assert.equal(esDetalleOrden(base, "1930486109", "2497158987"), true);
  assert.equal(esDetalleOrden(`${base}?lang=es`, "1930486109", "2497158987"), true);
  assert.equal(esDetalleOrden(`${base}/timeline`, "1930486109", "2497158987"), false);
  assert.equal(esDetalleOrden(`${base}1`, "1930486109", "2497158987"), false);
  assert.equal(esDetalleOrden(base, "1930494033", "2497158987"), false);
});
