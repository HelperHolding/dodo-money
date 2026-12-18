import { test } from "node:test";
import assert from "node:assert/strict";
import { leerPagoAguinaldo, resumenAguinaldo, trabajoEnAnio, type PagoAguinaldo } from "./aguinaldo.ts";

const datos = (nombre: string, extra: Record<string, unknown> = {}) => ({ nombre, puesto: "Pizzero / cajero", renglon: "cocina", ingreso: null, baja: null, nota: "nota",
  sueldo: null, bono: null, imss: null, cesantia: null, retiro: null, impuesto: null, infonavit: null, ajuste: null, ...extra });
const persona = (id: string, nombre: string, extra: Record<string, unknown> = {}, viejo?: string) => ({ id, codigo: id, sucursal_id: "z1",
  personal_versiones: [{ id: `${id}-v2`, desde: "2026-10-01", hasta: null, datos: datos(nombre, extra) },
    ...(viejo ? [{ id: `${id}-v1`, desde: "2026-09-01", hasta: "2026-09-30", datos: datos(viejo) }, { id: `${id}-x`, desde: "2026-11-01", hasta: null, datos: datos("SUSTITUIDA"), sustituida_en: "2026-11-02" }] : [])] }) as never;
const pago = (id: string, personal: string, monto: number, extra: Partial<PagoAguinaldo> = {}): PagoAguinaldo => ({ id, personal_id: personal, empresa_rfc: "HCM260306B93",
  monto, fecha: "2026-12-18", referencia: id, comprobante_ruta: `aguinaldo/2026/${id}.pdf`, anulado_en: null, ...extra });

test("trabajó en el año: ingreso antes de que termine y sin baja antes de que empiece", () => {
  assert.equal(trabajoEnAnio(datos("A") as never, 2026), true);
  assert.equal(trabajoEnAnio(datos("A", { baja: "2025-12-31" }) as never, 2026), false);
  assert.equal(trabajoEnAnio(datos("A", { baja: "2026-03-01" }) as never, 2026), true);
  assert.equal(trabajoEnAnio(datos("A", { ingreso: "2027-01-02" }) as never, 2026), false);
  assert.equal(trabajoEnAnio(null, 2026), false);
});

test("resumen: suma por persona sin anulados, pagados primero, cuenta a quien falta y toma la versión vigente", () => {
  const personas = [persona("b", "BRANDON", {}, "BRANDON VIEJO"), persona("e", "EDGAR"), persona("t", "TELLO", { baja: "2025-11-30" }), persona("h", "HIRAM", { baja: "2025-06-30" })];
  const r = resumenAguinaldo(personas, [pago("p1", "b", 2000.1), pago("p2", "b", 457.5), pago("p3", "e", 100, { anulado_en: "2026-12-18" }), pago("p4", "h", 739.6)], 2026);
  assert.deepEqual(r.filas.map((f) => [f.nombre, f.pagado, f.activa]), [["BRANDON", 2457.6, true], ["HIRAM", 739.6, false], ["EDGAR", 0, true]]);
  assert.equal(r.total, 3197.2);
  assert.equal(r.pagadas, 2);
  assert.equal(r.sinPago, 1);
});

test("formulario: valida año, persona, razón social, monto, fecha y referencia", () => {
  const base: Record<string, string> = { anio: "2026", personal_id: "b", empresa: "HCM260306B93", monto: "2,457.60", fecha: "2026-12-18", referencia: "058-18/12/2026/18-145AUWIJ81" };
  const leer = (o: Record<string, string> = {}) => leerPagoAguinaldo((k) => ({ ...base, ...o })[k] ?? "", "2026-12-18");
  assert.deepEqual(leer(), { datos: { anio: 2026, personal: "b", empresa: "HCM260306B93", monto: 2457.6, fecha: "2026-12-18", referencia: "058-18/12/2026/18-145AUWIJ81" } });
  assert.match((leer({ anio: "26" }) as { error: string }).error, /año/);
  assert.match((leer({ personal_id: "" }) as { error: string }).error, /persona/);
  assert.match((leer({ empresa: "" }) as { error: string }).error, /razón social/);
  assert.match((leer({ monto: "0" }) as { error: string }).error, /monto/);
  assert.match((leer({ monto: "12.345" }) as { error: string }).error, /monto/);
  assert.match((leer({ fecha: "2026-12-19" }) as { error: string }).error, /futura/);
  assert.match((leer({ fecha: "2025-12-31" }) as { error: string }).error, /anterior/);
  assert.match((leer({ referencia: "" }) as { error: string }).error, /rastreo/);
});
