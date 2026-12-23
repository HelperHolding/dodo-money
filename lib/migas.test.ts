import { test } from "node:test";
import assert from "node:assert/strict";
import { migas } from "./migas.ts";
import { menuLateral } from "./roles.ts";

const admin = menuLateral("admin");
const texto = (r: ReturnType<typeof migas>) => r.migas.map((m) => (m.href ? `${m.texto}(${m.href})` : m.texto)).join(" › ");

test("detalle de un registro: grupo › pantalla del menú › registro; regresa a la pantalla del menú", () => {
  const r = migas("/compras/proveedores/8f0c2a8e-1b2c-4d5e-8f90-123456789abc", admin);
  assert.equal(texto(r), "Compras › Proveedores(/compras) › Proveedor");
  assert.deepEqual(r.regresar, { texto: "Proveedores", href: "/compras" });
});

test("pantallas anidadas y altas", () => {
  assert.equal(texto(migas("/compras/facturas/subir", admin)), "Compras › Compras y facturas(/compras/documentos) › Subir facturas");
  assert.equal(texto(migas("/compras/facturas/nueva", admin)), "Compras › Compras y facturas(/compras/documentos) › Agregar sin CFDI");
  const comparar = migas("/compras/ordenes/0c5d2f0e-0000-4000-8000-000000000001/comparar", admin);
  assert.equal(texto(comparar), "Compras › Compras y facturas(/compras/documentos) › Orden(/compras/ordenes/0c5d2f0e-0000-4000-8000-000000000001) › Comparar");
  assert.deepEqual(comparar.regresar, { texto: "Orden", href: "/compras/ordenes/0c5d2f0e-0000-4000-8000-000000000001" });
  assert.equal(texto(migas("/ventas/costos/cargar", admin)), "Ventas › Costeo(/ventas/costos) › Cargar costos");
  assert.equal(texto(migas("/checklists/amasado", menuLateral("gerente"))), "Operación diaria › Checklists(/checklists) › Amasado de masa");
});

test("una cuenta bancaria regresa a Banca", () => {
  const r = migas("/banca/cuentas/0c5d2f0e-0000-4000-8000-000000000003", admin);
  assert.equal(texto(r), "Banca › Banca(/banca) › Cuenta bancaria");
  assert.deepEqual(r.regresar, { texto: "Banca", href: "/banca" });
});

test("pantalla del menú: solo migas, sin botón de regresar", () => {
  const r = migas("/compras/facturas", admin);
  assert.equal(texto(r), "Compras › Compras y facturas(/compras/documentos) › Facturas");
  assert.deepEqual(r.regresar, {texto:"Compras y facturas",href:"/compras/documentos"});
});

test("fuera del menú o en el inicio: nada", () => {
  assert.deepEqual(migas("/", admin), { migas: [], regresar: null });
  assert.deepEqual(migas("/cuenta", admin), { migas: [], regresar: null });
});

test("el detalle de un turno no lleva botón genérico (la página regresa a los turnos de su fecha)", () => {
  const r = migas("/turnos/0c5d2f0e-0000-4000-8000-000000000002", menuLateral("gerente"));
  assert.equal(texto(r), "Operación diaria › Turnos(/turnos) › Turno");
  assert.equal(r.regresar, null);
});

test("programar pagos queda bajo Pagos", () => {
  assert.equal(texto(migas("/compras/pagos/programar", admin)), "Compras › Pagos(/compras/pagos) › Programar pagos");
});

test("compromisos fijos quedan bajo Mantenimiento", () => {
  assert.equal(texto(migas("/compras/pagos/compromisos", admin)), "Mantenimiento › Compromisos fijos");
  assert.equal(texto(migas("/compras/pagos/compromisos/nuevo", admin)), "Mantenimiento › Compromisos fijos(/compras/pagos/compromisos) › Nuevo compromiso");
});

test("pagos realizados queda bajo Pagos", () => {
  assert.equal(texto(migas("/compras/pagos/realizados", admin)), "Compras › Pagos(/compras/pagos) › Pagos realizados");
});
