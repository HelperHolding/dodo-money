import { test } from "node:test";
import assert from "node:assert/strict";
import { armarResumenDiario, repartir, resumenGerencia, type DatosResumen, type ItemResumen, type PersonaResumen } from "./resumenDiario.ts";

const HOY = "2026-12-23", BASE = "https://app.mx/dodopizza"; // miércoles
let n = 0;
const item = (x: Partial<ItemResumen>): ItemResumen => ({ id: `i${++n}`, proyecto_id: "p1", clave: `T-${n}`, nombre: `Item ${n}`, tipo: "actividad", estado: "pendiente", inicio: null, fin: null, hora_inicio: null, hora_fin: null, limite: null, ...x });
const persona = (x: Partial<PersonaResumen> = {}): PersonaResumen => ({ id: "d", nombre: "Diego", para: "d@x.mx", externo: false, gerente: false, proyectos: ["p1"], items: [], visitas: [], tareas: [], ...x });
const datos = (x: Partial<DatosResumen> = {}): DatosResumen => ({ gerencia: [], personas: [], proyectos: [
  { id: "p1", sucursal: "López Mateos", desde: "2027-01-11", hasta: "2027-01-11", total: 10, terminados: 2 },
  { id: "p2", sucursal: "Vieja", desde: "2026-10-01", hasta: "2026-10-05", total: 3, terminados: 3 }], ...x });
const visita = (dia_semana: number) => ({ id: `v${dia_semana}`, proyecto_id: "p1", responsable_id: "r", dia_semana, hora_inicio: "12:30", hora_fin: "14:00", desde: null, hasta: null, activo: true });

test("reparte por fecha límite, por inicio y por visitas; ignora lo listo y lo lejano", () => {
  const r = repartir(persona({
    items: [item({ nombre: "vence hoy", fin: HOY }), item({ nombre: "empieza hoy", inicio: HOY, fin: "2026-12-30" }), item({ nombre: "en viernes", fin: "2026-12-25" }), item({ nombre: "en sábado", fin: "2026-12-26" }),
      item({ nombre: "vieja", fin: "2026-12-01" }), item({ nombre: "reciente", inicio: "2026-12-20" }), item({ nombre: "lista", fin: "2026-12-01", estado: "completado" }), item({ nombre: "a medias", inicio: "2026-12-01", fin: "2027-01-05" }),
      item({ nombre: "con hora", inicio: "2026-12-22", fin: "2026-12-24", hora_inicio: "09:00", hora_fin: "10:00" })],
    visitas: [visita(3), visita(4), visita(1)],
    tareas: [{ numero: 7, titulo: "tarea hoy", estado: "por_hacer", vence: HOY, sucursal: null, proyecto: "RH" }, { numero: 8, titulo: "tarea vencida", estado: "en_curso", vence: "2026-12-10", sucursal: "Centro" }] }), datos().proyectos, HOY);
  assert.equal(r.hoy.at(-1)?.detalle, "DODO-7 · Por hacer · Proyecto RH");
  assert.deepEqual(r.hoy.map((l) => l.titulo), ["con hora", "Visita de obra", "vence hoy", "empieza hoy", "tarea hoy"]);
  assert.deepEqual(r.proximos.map((l) => l.titulo), ["Visita de obra", "en viernes"]);
  assert.deepEqual(r.vencidas.map((l) => l.titulo), ["reciente", "tarea vencida", "vieja"]);
});

test("sin pendientes no hay correo, tampoco para un gerente sin nada vencido ni bloqueado", () => {
  assert.equal(armarResumenDiario(datos(), persona(), HOY, BASE), null);
  assert.equal(armarResumenDiario(datos(), persona({ gerente: true }), HOY, BASE), null);
});

test("vencidas: total, las 10 más recientes y enlaces al resto", () => {
  const items = Array.from({ length: 14 }, (_, i) => item({ nombre: `v${i + 1}.`, fin: `2026-12-${String(i + 1).padStart(2, "0")}` }));
  const c = armarResumenDiario(datos(), persona({ items }), HOY, BASE)!;
  assert.match(c.asunto, /14 vencidas/); assert.match(c.html, /Vencidas: 14/); assert.match(c.html, /hay 4 más/);
  assert.match(c.html, />v14\.</); assert.match(c.html, />v5\.</); assert.doesNotMatch(c.html, />v4\.</);
  assert.match(c.html, /href="https:\/\/app\.mx\/dodopizza\/aperturas\/p1"[^>]*>Ver López Mateos/); assert.match(c.html, /López Mateos<\/a>: Abre en 19 días/);
  assert.match(c.html, /Nada con fecha de hoy/); assert.match(c.texto, /Mi cuenta|\/cuenta/);
});

test("agrupa por sucursal con «Oficina / Extra» al final y escapa el texto", () => {
  const c = armarResumenDiario(datos(), persona({ nombre: "<b>D</b>", tareas: [{ numero: 1, titulo: "<script>x</script>", estado: "por_hacer", vence: HOY, sucursal: null }, { numero: 2, titulo: "Otra", estado: "por_hacer", vence: HOY, sucursal: "Zapopan" }] }), HOY, BASE)!;
  assert.doesNotMatch(c.html, /<script|<b>D/); assert.match(c.html, /DODO-2/);
  assert.ok(c.html.indexOf("Zapopan") < c.html.indexOf("Oficina / Extra"));
  assert.match(c.html, /dodopizza\/tareas\/1"/);
});

test("el código MAN con UUID sale corto; los demás, completos", () => {
  const items = [item({ clave: "MAN-8da91d90-df4d-405d-bb75-60d8da91cef0", fin: HOY }), item({ clave: "PRE26-HQ-090", fin: HOY }), item({ clave: "MAN-12", fin: HOY })];
  const c = armarResumenDiario(datos(), persona({ items }), HOY, BASE)!;
  for (const t of [c.html, c.texto]) { assert.match(t, /MAN-8da91d90 ·/); assert.doesNotMatch(t, /df4d-405d/); assert.match(t, /PRE26-HQ-090 ·/); assert.match(t, /MAN-12 ·/); }
});

test("externo: sin ningún enlace ni «Mi cuenta»", () => {
  const items = Array.from({ length: 12 }, () => item({ fin: "2026-12-01" }));
  const c = armarResumenDiario(datos(), persona({ externo: true, items }), HOY, BASE)!;
  assert.doesNotMatch(c.html + c.texto, /https?:|href|Mi cuenta/); assert.match(c.html, /responde a este correo/);
});

test("gerente: vencidas por responsable y bloqueadas; la apertura terminada no sale", () => {
  const d = datos({ gerencia: [item({ fin: "2026-12-01", responsable: "José" }), item({ fin: "2026-12-02", responsable: "José" }), item({ fin: "2026-12-02", responsable: null }),
    item({ nombre: "Licencia", estado: "bloqueado", responsable: "Ana" }), item({ proyecto_id: "p2", fin: "2026-10-01", responsable: "X" })] });
  const g = resumenGerencia(d, HOY);
  assert.equal(g.length, 1); assert.equal(g[0].vencidas, 3); assert.equal(g[0].porPersona, "José 2, Sin responsable 1"); assert.deepEqual(g[0].bloqueadas.map((i) => i.nombre), ["Licencia"]);
  const c = armarResumenDiario(d, persona({ gerente: true }), HOY, BASE)!;
  assert.match(c.html, /Resumen de gerente/); assert.match(c.html, /3 vencidas: José 2, Sin responsable 1/); assert.match(c.html, /Licencia<\/a> · Ana/); assert.match(c.html, /1 bloqueada:/);
  assert.equal(armarResumenDiario(d, persona(), HOY, BASE), null);
});
