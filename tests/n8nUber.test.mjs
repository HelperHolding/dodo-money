import { test } from "node:test";
import assert from "node:assert/strict";
import { flujo, pedido, resumen } from "../scripts/n8n/flujo-uber.mjs";

const nodo = (n) => flujo.nodes.find((x) => x.name === n);
const correrPedido = (json) => new Function("$input", pedido)({ first: () => ({ json }) }).map((i) => i.json);
const correrResumen = (leido, actual, st = {}, pedidoJson = {}) =>
  new Function("$", "$json", "$getWorkflowStaticData", resumen)((n) => ({ item: { json: n === "Pedido" ? pedidoJson : leido } }), actual, () => st).json;

test("n8n Uber: disparadores, extractor y envío a /api/uber/importar", () => {
  const entrantes = (n) => Object.entries(flujo.connections).filter(([, c]) => c.main.some((s) => s.some((d) => d.node === n))).map(([o]) => o);
  assert.deepEqual(entrantes("Pedido").sort(), ["Ayer completo", "Hoy en vivo", "Probar (webhook)"]);
  assert.deepEqual(entrantes("Leer Uber"), ["Pedido"]);
  assert.equal(nodo("Leer Uber").parameters.url, "http://uber-extractor:3101/sincronizar");
  assert.match(nodo("Enviar a Dodo").parameters.url, /\/api\/uber\/importar/);
  assert.equal(nodo("Cierre 6:45am (ayer)").parameters.rule.interval[0].expression, "45 6 * * *");
  // Desfasado de los lectores de Rappi (0, 15, 30, 45) para no correr tres Chromium a la vez.
  assert.equal(nodo("Cada 15 min (hoy)").parameters.rule.interval[0].expression, "7-59/15 10-23 * * *");
  const nombres = flujo.nodes.map((n) => n.name);
  for (const [origen, destinos] of Object.entries(flujo.connections))
    for (const salida of destinos.main) for (const d of salida) assert.ok(nombres.includes(d.node), `${origen} → ${d.node}`);
});

test("n8n Uber: el pedido al extractor viene del disparador o del webhook", () => {
  assert.deepEqual(correrPedido({ fecha: "hoy", cache: true }), [{ fecha: "hoy", revisar: false, cache: true, repasar: 0 }]);
  assert.deepEqual(correrPedido({ fecha: "", cache: false, repasar: 7 }), [{ fecha: "", revisar: false, cache: false, repasar: 7 }]);
  assert.deepEqual(correrPedido({ body: { fecha: "2026-12-17", revisar: true } }), [{ fecha: "2026-12-17", revisar: true, cache: false, repasar: 0 }]);
});

test("n8n Uber: avisa al vencer la sesión, no repite antes de 6 h y limpia al volver a estar sano", () => {
  const st = {};
  const vencida = { fecha: "2026-12-18", estado: "sesion_expirada", mensaje: "Uber Eats cerró la sesión.", ordenes: 0 };
  assert.equal(correrResumen(vencida, vencida, st).avisar, true);
  assert.equal(correrResumen(vencida, vencida, st).avisar, false);
  const sano = { fecha: "2026-12-18", estado: "ok", mensaje: "Leídos 3.", ordenes: 3 };
  const r = correrResumen(sano, { statusCode: 200, body: { actualizadas: 2 } }, st);
  assert.equal(r.avisar, false); assert.match(r.mensaje, /Guardados en la app \(2 actualizados\)/); assert.equal(st.aviso, undefined);
  const rechazo = correrResumen(sano, { statusCode: 422, body: { error: "Pedido inválido." } }, st);
  assert.equal(rechazo.estado, "error"); assert.equal(rechazo.avisar, true); assert.match(rechazo.mensaje, /422: Pedido inválido/);
});

test("n8n Uber: un pedido omitido en vivo se reintenta antes de avisar", () => {
  const st = {}, vivo = { cache: true };
  const omitido = { fecha: "2026-12-18", estado: "error", mensaje: "Leídos 4; omitidos 1.", ordenes: 4, omitidas: ["Pedido A61F4: el detalle no cargó en 60 s."] };
  const app = { statusCode: 200, body: { actualizadas: 4 } };
  const r1 = correrResumen(omitido, app, st, vivo);
  assert.equal(r1.avisar, false); assert.equal(r1.pendiente, true);
  assert.equal(correrResumen(omitido, app, st, vivo).avisar, true);
  assert.equal(correrResumen(omitido, app, {}, {}).avisar, true, "el cierre avisa a la primera");
});
