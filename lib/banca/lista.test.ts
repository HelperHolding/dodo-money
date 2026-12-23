import { test } from "node:test";
import assert from "node:assert/strict";
import { filtroBusqueda, leerFiltros, paginaValida, queryDe, renglones } from "./lista.ts";
import type { Sugerencia } from "./conciliacion.ts";

const m = (id: string, cargo = 10, abono = 0) => ({ id, fecha: "2026-12-15", fila: 1, descripcion: id, referencia: "", cargo, abono });
const s = (movimientos: string[], x: Partial<Sugerencia> = {}): Sugerencia => ({ tipo: "sin_documento", movimientos, documentos: [], concepto: "nomina", diferencia: null, exacta: false, nota: "", ...x });

test("filtros: valores inválidos vuelven a lo normal y la URL conserva lo demás", () => {
  const f = leerFiltros({ pestana: "x", desde: "2026-02-31", hasta: "2026-12-20", q: "  luz ", pagina: "-3" });
  assert.deepEqual(f, { pestana: "pendientes", desde: "", hasta: "2026-12-20", q: "luz", pagina: 1 });
  assert.equal(queryDe(f, { mov: "m1" }), "hasta=2026-12-20&q=luz&mov=m1");
});
test("al vaciar la última página se muestra la última que existe", () => {
  assert.equal(paginaValida(3, 100), 2);
  assert.equal(paginaValida(3, 0), 1);
  assert.equal(paginaValida(2, 51), 2);
});
test("la búsqueda es literal", () => {
  assert.equal(filtroBusqueda("50%_a"), 'descripcion.ilike."%50\\\\%\\\\_a%",referencia.ilike."%50\\\\%\\\\_a%"');
  assert.match(filtroBusqueda('a,b(c)"d'), /^descripcion\.ilike\."%a,b\(c\)\\"d%",referencia/);
});
test("renglones: un grupo se ve una vez, con su total y su estado", () => {
  const r = renglones([m("a"), m("b", 1.6), m("c"), m("d"), m("e")], [s(["a", "b"]), s(["c"], { documentos: [{ tipo: "pago", id: "p", monto: 10, texto: "" }] })], new Map([["e", { creado: true }]]));
  assert.deepEqual(r.map((x) => [x.id, x.movimientos.length, x.importe, x.estado]),
    [["a", 2, -11.6, "Reconocido"], ["c", 1, -10, "Coincidencia"], ["d", 1, -10, "Sin categorizar"], ["e", 1, -10, "Categorizado"]]);
});
test("depósito con comisiones: importe neto; sugerencia parcial en la página conserva todos sus ids", () => {
  const r = renglones([m("n", 0, 100)], [s(["n", "x"])], new Map());
  assert.deepEqual([r[0].importe, r[0].movimientos], [100, ["n", "x"]]);
});
test("renglones: el grupo se presenta con su movimiento principal, aunque caiga en otra página", () => {
  const deposito = m("deposito", 0, 100), comision = m("comision", 3);
  const r = renglones([comision], [s(["deposito", "comision"])], new Map(), [deposito, comision]);
  assert.deepEqual(r.map((x) => [x.id, x.descripcion, x.importe]), [["deposito", "deposito", 97]]);
});
test("un asterisco no se vuelve comodín de varios caracteres", () => {
  assert.equal(filtroBusqueda("*IVA"), 'descripcion.ilike."%_IVA%",referencia.ilike."%_IVA%"');
});
test("filtros: un parámetro repetido usa el primer valor y la búsqueda no lleva caracteres de control", () => {
  const f = leerFiltros({ pestana: ["todos", "pendientes"], desde: ["2026-12-01", "x"], q: [" lu\u0000z\n ", "agua"], pagina: ["2", "7"], hasta: [] });
  assert.deepEqual(f, { pestana: "todos", desde: "2026-12-01", hasta: "", q: "luz", pagina: 2 });
});
