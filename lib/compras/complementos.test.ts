import { test } from "node:test";
import assert from "node:assert/strict";
import { estadoComplemento, nombreFormaSat, revisarComplementos, type Amparo } from "./complementos.ts";

const amparo = (monto: number, fecha: string | null, x: Partial<Amparo> = {}): Amparo => ({
  id: 1, monto_pagado: monto, parcialidad: 1, saldo_insoluto: null, fecha_pago: fecha, forma_pago: "03",
  complemento: { id: "c", uuid: "U", fecha: "2026-12-11", xml_ruta: "x", pdf_ruta: null }, ...x,
});

test("estado: sin pagos, falta con su monto y recibido, con un centavo de tolerancia", () => {
  assert.deepEqual(estadoComplemento(0, []), { tipo: "sin_pagos", falta: 0 });
  assert.deepEqual(estadoComplemento(1000, []), { tipo: "falta", falta: 1000 });
  assert.deepEqual(estadoComplemento(1000.1, [amparo(400, null)]), { tipo: "falta", falta: 600.1 });
  assert.equal(estadoComplemento(1000.01, [amparo(1000, null)]).tipo, "recibido");
  assert.equal(estadoComplemento(0, [amparo(1000, null)]).tipo, "recibido");
});

test("revisión: todo cuadra, también cuando dos pagos iguales son de distinto día", () => {
  const r = revisarComplementos({ amparos: [amparo(500, "2026-12-18", { parcialidad: 2, saldo_insoluto: 0 }), amparo(500, "2026-12-11")],
    pagos: [{ fecha: "2026-12-11", monto: 500 }, { fecha: "2026-12-18", monto: 500 }], pagado: 1000, saldo: 0 });
  assert.deepEqual(r, { avisos: [], porRegistrar: null });
  // Un complemento por la suma de dos pagos tampoco es un error.
  assert.deepEqual(revisarComplementos({ amparos: [amparo(1000, "2026-12-11", { saldo_insoluto: 0 })], pagos: [{ fecha: "2026-12-10", monto: 400 }, { fecha: "2026-12-11", monto: 600 }], pagado: 1000, saldo: 0 }).avisos, []);
});

test("revisión: avisa por fecha distinta y por saldo distinto", () => {
  const r = revisarComplementos({ amparos: [amparo(500, null, { saldo_insoluto: 100 })], pagos: [{ fecha: "2026-12-09", monto: 500 }], pagado: 500, saldo: 80 });
  assert.equal(r.avisos.length, 2);
  assert.match(r.avisos[0], /dice que se pagó el .*11.* y el pago registrado es del .*9/);
  assert.match(r.avisos[1], /deja un saldo de \$100\.00 y en Dodo MX la factura debe \$80\.00/);
});

test("revisión: sin el pago registrado lo ofrece con su fecha y sin pasar del saldo", () => {
  const sin = revisarComplementos({ amparos: [amparo(500, "2026-12-11")], pagos: [], pagado: 0, saldo: 800 });
  assert.deepEqual(sin.porRegistrar, { fecha: "2026-12-11", monto: 500 });
  assert.match(sin.avisos[0], /amparan \$500\.00 más de lo pagado/);
  assert.deepEqual(revisarComplementos({ amparos: [amparo(500, "2026-12-11")], pagos: [], pagado: 0, saldo: 300 }).porRegistrar, { fecha: "2026-12-11", monto: 300 });
  assert.equal(revisarComplementos({ amparos: [amparo(500, "2026-12-11")], pagos: [], pagado: 0, saldo: 0 }).porRegistrar, null);
  assert.equal(nombreFormaSat("03"), "Transferencia (03)"); assert.equal(nombreFormaSat("99"), "Forma 99");
});
