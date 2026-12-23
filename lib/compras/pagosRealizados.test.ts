// lib/compras/pagosRealizados.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { leerFiltrosPagos, queryPagos } from "./pagosRealizados.ts";
const U = "00000000-0000-4000-8000-000000000001";
test("pagos realizados: filtros inválidos se ignoran", () => {
  assert.deepEqual(leerFiltrosPagos({ desde: "2026-02-30", hasta: "x", proveedor: "1", forma: "oro", estado: "raro", empresa: "<b>", pagina: "-4", q: ["a\u0000b", "c"] }),
    { q: "ab", desde: "", hasta: "", proveedor: "", empresa: "", forma: "", estado: "", pagina: 1 });
});
test("pagos realizados: cambiar un filtro conserva los demás y vuelve a la página 1", () => {
  const f = leerFiltrosPagos({ q: "luz", proveedor: U, empresa: "aaa010101aa1", forma: "tarjeta", estado: "saldo", desde: "2026-12-01", pagina: "3" });
  assert.equal(f.empresa, "AAA010101AA1");
  assert.equal(new URLSearchParams(queryPagos(f, { estado: "" })).get("pagina"), null);
  assert.equal(new URLSearchParams(queryPagos(f, { pagina: 4 })).get("pagina"), "4");
  assert.equal(new URLSearchParams(queryPagos(f, { pagina: 4 })).get("q"), "luz");
});
