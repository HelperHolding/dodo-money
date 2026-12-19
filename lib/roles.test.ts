import { test } from "node:test";
import assert from "node:assert/strict";
import { puedeCerrarDia } from './roles.ts';

test('corte diario: encargado de sucursal puede cerrar sin ampliar otros permisos',()=>{
 for(const rol of ['encargado','gerente','admin'] as const)assert.equal(puedeCerrarDia(rol),true);
 for(const rol of ['operacion','corporativo'] as const)assert.equal(puedeCerrarDia(rol),false);
 assert.equal(puedeGestionar('encargado'),false);
 assert.equal(puedeImportarVentas('encargado'),false);
 assert.equal(puedeEditarCompras('encargado'),false);
});
import {
  accesosRapidos, areaActiva, puedeVerAperturasCompleto, enlaceActivo, enlacesDelMenu, esCorporativo, grupoAbierto, menuLateral, SECCIONES, NOMBRE_ROL, puedeAbrirTurno, puedeEditarCompras, puedeEntrar, puedeRecibirCompras,
  puedeGestionar, puedeImportarVentas, puedeRecibirEfectivo, puedeRecibirSalida, puedeVerEfectivo, puedeVerTurnos, puedeSupervisar, puedeVerCompras, puedeVerVentas, veAvisoSinCosto, veVentasDeTodas,
  puedeVerFinanzas, puedeEditarFinanzas, puedeCambiarSucursal, puedeVerVistaGeneral, puedeVerCorreos, puedeEditarCorreos } from "./roles.ts";

test("corporativo solo consulta: no abre turno, no supervisa, no gestiona", () => {
  assert.equal(esCorporativo("corporativo"), true);
  assert.equal(puedeAbrirTurno("corporativo"), false);
  assert.equal(puedeSupervisar("corporativo"), false);
  assert.equal(puedeGestionar("corporativo"), false);
});

test("los roles de sucursal conservan sus permisos", () => {
  assert.equal(puedeAbrirTurno("operacion"), false);
  assert.equal(puedeSupervisar("operacion"), false);
  assert.equal(puedeAbrirTurno("encargado"), true);
  assert.equal(puedeSupervisar("encargado"), true);
  assert.equal(puedeGestionar("encargado"), false);
  for (const rol of ["gerente", "admin"] as const) {
    assert.equal(puedeAbrirTurno(rol), true);
    assert.equal(puedeSupervisar(rol), true);
    assert.equal(puedeGestionar(rol), true);
    assert.equal(esCorporativo(rol), false);
  }
});

test("ventas: gerente, admin y corporativo ven; solo admin importa", () => {
  for (const rol of ["operacion", "encargado"] as const) assert.equal(puedeVerVentas(rol), false);
  for (const rol of ["gerente", "admin", "corporativo"] as const) assert.equal(puedeVerVentas(rol), true);
  assert.equal(veVentasDeTodas("gerente"), false);
  assert.equal(veVentasDeTodas("admin"), true);
  assert.equal(veVentasDeTodas("corporativo"), true);
  for (const rol of ["operacion", "encargado", "gerente", "corporativo"] as const) assert.equal(puedeImportarVentas(rol), false);
  assert.equal(puedeImportarVentas("admin"), true);
});

test("compras: admin edita, corporativo consulta, sucursal no entra", () => {
  assert.equal(puedeEditarCompras("admin"), true);
  assert.equal(puedeVerCompras("admin"), true);
  assert.equal(puedeVerCompras("corporativo"), true);
  assert.equal(puedeEditarCompras("corporativo"), false);
  for (const rol of ["operacion", "encargado", "gerente"] as const) {
    assert.equal(puedeVerCompras(rol), false);
    assert.equal(puedeEditarCompras(rol), false);
  }
});

test("recepciones de compras: encargado, gerente y admin reciben; operación y corporativo no", () => {
  for (const rol of ["encargado", "gerente", "admin"] as const) {
    assert.equal(puedeRecibirCompras(rol), true);
  }
  for (const rol of ["operacion", "corporativo"] as const) {
    assert.equal(puedeRecibirCompras(rol), false);
  }
});

type R = Parameters<typeof menuLateral>[0];
const grupos = (rol: R) => menuLateral(rol).grupos.map((g) => g.titulo);
const grupo = (rol: R, titulo: string) => menuLateral(rol).grupos.find((g) => g.titulo === titulo)?.enlaces.map((e) => e.href);

test("Menú Dodo: admin con carga, corporativo con combos, gerente solo menú y diferencias", () => {
  assert.deepEqual(grupo("admin", "Menú Dodo"), ["/menu", "/menu/diferencias", "/menu/combos", "/menu/cargar", "/menu/uber"]);
  assert.deepEqual(grupo("corporativo", "Menú Dodo"), ["/menu", "/menu/diferencias", "/menu/combos", "/menu/uber"]);
  assert.deepEqual(grupo("gerente", "Menú Dodo"), ["/menu", "/menu/diferencias"]);
  assert.equal(grupo("operacion", "Menú Dodo"), undefined);
});

test("menú lateral: cada puesto ve solo sus áreas", () => {
  assert.deepEqual(grupos("operacion"), ["Inicio", "Tareas", "Ayuda", "Operación diaria", "Conocimiento"]);
  assert.deepEqual(grupos("encargado"), ["Inicio", "Tareas", "Ayuda", "Operación diaria", "Conocimiento"]);
  assert.deepEqual(grupos("gerente"), ["Inicio", "Tareas", "Ayuda", "Ventas", "Menú Dodo", "Operación diaria", "Efectivo", "Conocimiento"]);
  assert.deepEqual(grupos("admin"), ["Inicio", "Tareas", "Ayuda", "Ventas", "Menú Dodo", "Operación diaria", "Efectivo", "Compras", "Inventario", "Mantenimiento", "P&L", "Banca", "CAPEX", "Nómina", "Catálogos", "Aperturas", "Cumplimiento", "Usuarios y sucursales", "Correos", "Conocimiento"]);
  assert.deepEqual(grupos("corporativo"), ["Vista general", "Tareas", "Ayuda", "Ventas", "Menú Dodo", "Operación diaria", "Efectivo", "Compras", "Inventario", "Mantenimiento", "P&L", "Banca", "CAPEX", "Nómina", "Catálogos", "Aperturas", "Cumplimiento", "Correos", "Conocimiento"]);
  assert.deepEqual(grupo("corporativo", "Inventario"), ["/inventario", "/inventario/conteos", "/inventario/comparativas", "/inventario/costos", "/inventario/uniformes"]);
  assert.deepEqual(grupo("operacion", "Tareas"), ["/tareas"]);
  assert.deepEqual(grupo("encargado", "Tareas"), ["/tareas", "/tareas/tablero"]);
  assert.deepEqual(grupo("admin", "Aperturas"), ["/aperturas"]);
  assert.deepEqual(grupo("admin", "Usuarios y sucursales"), ["/administracion/usuarios"]);
  assert.equal(grupo("corporativo", "Usuarios y sucursales"), undefined);
  assert.deepEqual(grupo("operacion", "Ayuda"), ["/soporte", "/soporte/nuevo"]);
  assert.deepEqual(grupo("admin", "Ayuda"), ["/soporte", "/soporte/nuevo", "/soporte/ajustes"]);
  assert.deepEqual(grupo("marketing", "Ayuda"), ["/soporte", "/soporte/nuevo"]);
});

// Foto tomada de main (6258adf) antes de reorganizar, más el Help Desk (2026-11-23) el área Menú Dodo (2026-12-17) y Uber Eats y Ligar Uber (2026-12-18): cada puesto debe ver exactamente estas páginas.
const FOTO: Record<R, string[]> = {
  operacion: ["/","/arqueo","/caja-chica","/checklists","/cierre","/conocimiento","/movimientos","/soporte","/soporte/nuevo","/tareas"],
  encargado: ["/","/arqueo","/caja-chica","/checklists","/cierre","/conocimiento","/movimientos","/recepciones","/soporte","/soporte/nuevo","/tareas","/tareas/tablero","/turnos"],
  gerente: ["/","/arqueo","/asistente","/caja-chica","/checklists","/cierre","/conocimiento","/menu","/menu/diferencias","/movimientos","/recepciones","/recolecciones","/soporte","/soporte/nuevo","/tareas","/tareas/tablero","/turnos","/ventas","/ventas/conciliacion","/ventas/rappi","/ventas/uber"],
  admin: ["/","/activos","/administracion/usuarios","/aperturas","/arqueo","/asistente","/banca","/caja-chica","/catalogos","/checklists","/cierre","/compras","/compras/articulos","/compras/cargar","/compras/documentos","/compras/pagos","/compras/pagos/compromisos","/compras/pagos/reservas","/compras/razones-sociales","/compras/recepciones","/conocimiento","/corporativo","/correos","/correos/contactos","/cumplimiento","/efectivo","/finanzas","/finanzas/asignacion","/finanzas/capex","/finanzas/catalogo","/finanzas/flujo","/finanzas/inventarios","/finanzas/mermas","/finanzas/nomina","/finanzas/parametros","/finanzas/personal","/finanzas/retenciones","/finanzas/transito","/inventario","/inventario/comparativas","/inventario/conteos","/inventario/costos","/inventario/uniformes","/menu","/menu/cargar","/menu/combos","/menu/diferencias","/menu/uber","/movimientos","/recolecciones","/soporte","/soporte/ajustes","/soporte/nuevo","/tareas","/tareas/tablero","/turnos","/ventas","/ventas/bi","/ventas/cierre-semanal","/ventas/conciliacion","/ventas/costos","/ventas/dodois","/ventas/importar","/ventas/rappi","/ventas/uber"],
  corporativo: ["/","/activos","/aperturas","/arqueo","/asistente","/banca","/caja-chica","/catalogos","/checklists","/cierre","/compras","/compras/articulos","/compras/documentos","/compras/pagos","/compras/pagos/compromisos","/compras/pagos/reservas","/compras/razones-sociales","/compras/recepciones","/conocimiento","/corporativo","/correos","/cumplimiento","/efectivo","/finanzas","/finanzas/asignacion","/finanzas/capex","/finanzas/catalogo","/finanzas/flujo","/finanzas/inventarios","/finanzas/mermas","/finanzas/nomina","/finanzas/parametros","/finanzas/personal","/finanzas/retenciones","/finanzas/transito","/inventario","/inventario/comparativas","/inventario/conteos","/inventario/costos","/inventario/uniformes","/menu","/menu/combos","/menu/diferencias","/menu/uber","/movimientos","/recolecciones","/soporte","/soporte/nuevo","/tareas","/tareas/tablero","/turnos","/ventas","/ventas/bi","/ventas/cierre-semanal","/ventas/conciliacion","/ventas/costos","/ventas/rappi","/ventas/uber"],
  marketing: ["/correos","/correos/contactos","/soporte","/soporte/nuevo"],
  aperturas: ["/aperturas"],
};
test("menú por áreas: cada puesto ve exactamente las mismas páginas que antes", () => {
  for (const rol of Object.keys(FOTO) as R[]) {
    assert.deepEqual([...new Set(enlacesDelMenu(menuLateral(rol)).map((e) => e.href))].sort(), FOTO[rol], rol);
  }
});
test("menú por áreas: toda área tiene ícono, sección válida y al menos una página; secciones en orden", () => {
  for (const rol of Object.keys(FOTO) as R[]) {
    const areas = menuLateral(rol).grupos;
    for (const a of areas) { assert.ok(a.icono, a.titulo); assert.ok(SECCIONES.includes(a.seccion), a.titulo); assert.ok(a.enlaces.length > 0, a.titulo); }
    const orden = areas.map((a) => SECCIONES.indexOf(a.seccion));
    assert.deepEqual(orden, [...orden].sort((x, y) => x - y), rol);
  }
});
test("areaActiva: rutas de detalle, alias y la raíz", () => {
  const admin = menuLateral("admin"), corp = menuLateral("corporativo"), gerente = menuLateral("gerente");
  assert.equal(areaActiva(admin, "/compras/proveedores/123")?.titulo, "Compras");
  assert.equal(areaActiva(admin, "/recepciones")?.titulo, "Compras");
  assert.equal(areaActiva(gerente, "/recepciones")?.titulo, "Operación diaria");
  assert.equal(areaActiva(admin, "/finanzas/asignacion/concepto:1")?.titulo, "Catálogos");
  assert.equal(areaActiva(admin, "/")?.titulo, "Inicio");
  assert.equal(areaActiva(corp, "/")?.titulo, "Vista general");
  assert.equal(areaActiva(corp, "/corporativo")?.titulo, "Vista general");
  assert.equal(areaActiva(admin, "/finanzas/nomina")?.titulo, "Nómina");
  assert.equal(areaActiva(admin, "/banca/movimientos")?.titulo, "Banca");
  // Mantenimiento junta activos (con su calendario) y compromisos recurrentes; Pagos sigue en Compras
  assert.equal(areaActiva(admin, "/activos/abc")?.titulo, "Mantenimiento");
  assert.equal(areaActiva(corp, "/compras/pagos/compromisos")?.titulo, "Mantenimiento");
  assert.equal(areaActiva(admin, "/compras/pagos")?.titulo, "Compras");
  assert.equal(areaActiva(admin, "/compras/pagos/reservas")?.titulo, "Compras");
  for (const rol of ["admin", "corporativo"] as const) assert.deepEqual(menuLateral(rol).grupos.find((g) => g.titulo === "Mantenimiento")?.enlaces.map((e) => e.href), ["/activos", "/compras/pagos/compromisos"]);
  for (const rol of ["gerente", "encargado", "operacion"] as const) assert.equal(menuLateral(rol).grupos.some((g) => g.titulo === "Mantenimiento"), false);
});

test("menú lateral: Inicio arriba; corporativo empieza en la vista general", () => {
  assert.deepEqual(menuLateral("admin").inicio, { href: "/", texto: "Inicio" });
  assert.deepEqual(menuLateral("operacion").inicio, { href: "/", texto: "Inicio" });
  assert.deepEqual(menuLateral("corporativo").inicio, { href: "/corporativo", texto: "Vista general" });
});

test("menú lateral: área Operación diaria por puesto (Recepciones solo para quien recibe)", () => {
  assert.deepEqual(grupo("operacion", "Operación diaria"), ["/arqueo", "/movimientos", "/caja-chica", "/cierre", "/checklists"]);
  assert.equal(puedeVerTurnos("operacion"), false);
  for (const rol of ["encargado", "gerente", "admin", "corporativo"] as const) assert.equal(puedeVerTurnos(rol), true);
  for (const rol of ["encargado", "gerente"] as const) {
    assert.deepEqual(grupo(rol, "Operación diaria"), ["/arqueo", "/turnos", "/movimientos", "/caja-chica", "/cierre", "/checklists", "/recepciones"]);
  }
  // El admin tiene una sola "Recepciones" (en Compras): la de tienda es una pestaña dentro.
  assert.deepEqual(grupo("admin", "Operación diaria"), ["/arqueo", "/turnos", "/movimientos", "/caja-chica", "/cierre", "/checklists"]);
  assert.deepEqual(grupo("corporativo", "Operación diaria"), ["/arqueo", "/turnos", "/movimientos", "/caja-chica", "/cierre", "/checklists"]);
  // El admin entra por su inicio y tiene la vista general al lado; corporativo al revés.
  assert.deepEqual(grupo("admin", "Inicio"), ["/", "/corporativo"]);
  assert.deepEqual(grupo("corporativo", "Vista general"), ["/corporativo", "/"]);
});

test("menú lateral: Ventas y Compras por puesto", () => {
  assert.deepEqual(grupo("admin", "Ventas"), ["/ventas", "/ventas/rappi", "/ventas/uber", "/ventas/conciliacion", "/ventas/cierre-semanal", "/ventas/bi", "/ventas/importar", "/ventas/dodois", "/ventas/costos"]);
  assert.deepEqual(grupo("gerente", "Ventas"), ["/ventas", "/ventas/rappi", "/ventas/uber", "/ventas/conciliacion"]);
  assert.deepEqual(grupo("corporativo", "Ventas"), ["/ventas", "/ventas/rappi", "/ventas/uber", "/ventas/conciliacion", "/ventas/cierre-semanal", "/ventas/bi", "/ventas/costos"]);
  assert.deepEqual(grupo("admin", "Compras"),
    ["/compras", "/compras/articulos", "/compras/documentos", "/compras/recepciones", "/compras/pagos", "/compras/pagos/reservas", "/compras/cargar"]);
  assert.deepEqual(grupo("corporativo", "Compras"),
    ["/compras", "/compras/articulos", "/compras/documentos", "/compras/recepciones", "/compras/pagos", "/compras/pagos/reservas"]);
});

test("enlaceActivo elige la ruta más larga de todo el menú", () => {
  const todos = enlacesDelMenu(menuLateral("admin"));
  assert.equal(enlaceActivo("/ventas", todos), "/ventas");
  assert.equal(enlaceActivo("/ventas/costos", todos), "/ventas/costos");
  assert.equal(enlaceActivo("/", todos), "/");
  assert.equal(enlaceActivo("/checklists/ronda", todos), "/checklists");
  assert.equal(enlaceActivo("/turnos/abc", todos), "/turnos");
  assert.equal(enlaceActivo("/compras/proveedores/abc", todos), "/compras");
  assert.equal(enlaceActivo("/compras/ordenes/abc", todos), "/compras/documentos");
  assert.equal(enlaceActivo("/compras/facturas/abc", todos), "/compras/documentos");
  assert.equal(enlaceActivo("/recepciones", todos), "/compras/recepciones");
  assert.equal(enlaceActivo("/otra", todos), undefined);
});

test("efectivo a corporativo: admin y corporativo lo ven; recibe corporativo o un admin con la bandera", () => {
  for (const rol of ["admin", "corporativo"] as const) {
    assert.equal(puedeVerEfectivo(rol), true);
    assert.deepEqual(grupo(rol, "Efectivo"), ["/recolecciones", "/efectivo"]);
  }
  for (const rol of ["operacion", "encargado", "gerente"] as const) assert.equal(puedeVerEfectivo(rol), false);
  assert.equal(puedeRecibirEfectivo({ rol: "corporativo" }), true);
  for (const rol of ["operacion", "encargado", "gerente", "admin"] as const) assert.equal(puedeRecibirEfectivo({ rol }), false);
  // La bandera solo la aprovecha un admin, que así recibe sin cambiar de puesto.
  assert.equal(puedeRecibirEfectivo({ rol: "admin", acepta_como_corporativo: true }), true);
  for (const rol of ["operacion", "encargado", "gerente"] as const) assert.equal(puedeRecibirEfectivo({ rol, acepta_como_corporativo: true }), false);
  const ernesto = { id: "e", rol: "admin" as const, acepta_como_corporativo: true };
  assert.equal(puedeRecibirSalida(ernesto, { registrado_por: "r", confirmado_por: "j" }), true);
  assert.equal(puedeRecibirSalida(ernesto, { registrado_por: "r", confirmado_por: "e" }), false);
  assert.equal(puedeRecibirSalida(ernesto, { registrado_por: "e", confirmado_por: "j" }), false);
  assert.equal(grupoAbierto(menuLateral("admin"), "/efectivo"), "Efectivo");
});

test("grupoAbierto: se abre el grupo de la página actual", () => {
  const admin = menuLateral("admin");
  assert.equal(grupoAbierto(admin, "/compras/ordenes/abc"), "Compras");
  assert.equal(grupoAbierto(admin, "/ventas/costos"), "Ventas");
  assert.equal(grupoAbierto(admin, "/cierre"), "Operación diaria");
  assert.equal(grupoAbierto(admin, "/"), "Inicio");
  assert.equal(grupoAbierto(menuLateral("corporativo"), "/"), "Vista general");
  assert.equal(grupoAbierto(menuLateral("corporativo"), "/corporativo"), "Vista general");
});

test("aviso de productos sin costo: admin y corporativo lo ven; gerente, encargado y operación no", () => {
  for (const rol of ["admin", "corporativo"] as const) assert.equal(veAvisoSinCosto(rol), true);
  for (const rol of ["gerente", "encargado", "operacion"] as const) assert.equal(veAvisoSinCosto(rol), false);
});

test("nombre de cada puesto como se muestra en la app", () => {
  assert.deepEqual(NOMBRE_ROL, { operacion: "Operación", encargado: "Encargado", gerente: "Gerente", admin: "Administrador", corporativo: "Corporativo", marketing: "Marketing", aperturas: "Aperturas" });
});

test("un usuario desactivado no entra", () => {
  assert.equal(puedeEntrar({ activo: true }), true);
  assert.equal(puedeEntrar({ activo: false }), false);
});

test("finanzas: admin y corporativo ven; solo admin edita; grupo Finanzas", () => {
  for (const rol of ["admin", "corporativo"] as const) assert.equal(puedeVerFinanzas(rol), true);
  for (const rol of ["operacion", "encargado", "gerente"] as const) assert.equal(puedeVerFinanzas(rol), false);
  assert.equal(puedeEditarFinanzas("admin"), true);
  assert.equal(puedeEditarFinanzas("corporativo"), false);
  assert.deepEqual(grupo("admin", "P&L"), ["/finanzas", "/finanzas/flujo", "/finanzas/mermas", "/finanzas/inventarios", "/finanzas/transito", "/finanzas/parametros"]);
  assert.deepEqual(grupo("admin", "Banca"), ["/banca"]);
  assert.deepEqual(grupo("admin", "Nómina"), ["/finanzas/nomina", "/finanzas/personal", "/finanzas/retenciones"]);
  assert.deepEqual(grupo("admin", "CAPEX"), ["/finanzas/capex"]);
  for (const a of ["P&L", "Banca", "Nómina", "CAPEX"]) assert.deepEqual(grupo("corporativo", a), grupo("admin", a));
  assert.equal(grupo("gerente", "P&L"), undefined);
});

test("cambiar de sucursal y vista general: el admin cambia y opera; corporativo solo ve", () => {
  assert.equal(puedeCambiarSucursal("admin"), true);
  for (const rol of ["operacion", "encargado", "gerente", "corporativo"] as const) assert.equal(puedeCambiarSucursal(rol), false);
  for (const rol of ["admin", "corporativo"] as const) assert.equal(puedeVerVistaGeneral(rol), true);
  for (const rol of ["operacion", "encargado", "gerente"] as const) assert.equal(puedeVerVistaGeneral(rol), false);
});

test("una sola entrada Recepciones por puesto", () => {
  const recepciones = (rol: R) => enlacesDelMenu(menuLateral(rol)).filter((e) => e.texto === "Recepciones").map((e) => e.href);
  assert.deepEqual(recepciones("admin"), ["/compras/recepciones"]);
  assert.deepEqual(recepciones("corporativo"), ["/compras/recepciones"]);
  for (const rol of ["encargado", "gerente"] as const) assert.deepEqual(recepciones(rol), ["/recepciones"]);
  assert.deepEqual(recepciones("operacion"), []);
});

test("accesos rápidos del celular: 3 por puesto y todos están en su menú", () => {
  for (const rol of ["operacion", "encargado", "gerente", "admin", "corporativo"] as const) {
    const accesos = accesosRapidos(rol);
    assert.equal(accesos.length, 3);
    const todos = enlacesDelMenu(menuLateral(rol));
    for (const a of accesos) assert.ok(enlaceActivo(a.href, todos), `${rol}: ${a.href} no está en su menú`);
  }
  assert.deepEqual(accesosRapidos("gerente").map((a) => a.href), ["/", "/arqueo", "/ventas"]);
  assert.deepEqual(accesosRapidos("admin").map((a) => a.href), ["/corporativo", "/ventas", "/compras/documentos"]);
});

test("marketing: solo Ayuda y Correos; corporativo consulta", () => {
  assert.equal(NOMBRE_ROL.marketing, "Marketing");
  for (const rol of ["marketing", "admin"] as const) { assert.equal(puedeVerCorreos(rol), true); assert.equal(puedeEditarCorreos(rol), true); }
  assert.equal(puedeVerCorreos("corporativo"), true); assert.equal(puedeEditarCorreos("corporativo"), false);
  for (const rol of ["gerente", "encargado", "operacion"] as const) assert.equal(puedeVerCorreos(rol), false);
  const menu = menuLateral("marketing");
  assert.deepEqual(menu.inicio, { href: "/correos", texto: "Campañas" });
  assert.deepEqual(menu.grupos.map((g) => g.titulo), ["Ayuda", "Correos"]);
  assert.deepEqual(menuLateral("admin").grupos.find((g) => g.titulo === "Correos")?.enlaces.map((e) => e.href), ["/correos", "/correos/contactos"]);
  assert.deepEqual(menuLateral("corporativo").grupos.find((g) => g.titulo === "Correos")?.enlaces.map((e) => e.href), ["/correos"]);
  assert.deepEqual(accesosRapidos("marketing").map((e) => e.href), ["/correos", "/correos/contactos", "/correos/nueva"]);
  for (const rol of ["gerente", "operacion"] as const) assert.equal(menuLateral(rol).grupos.some((g) => g.titulo === "Correos"), false);
});

test("aperturas: el puesto solo ve Aperturas y un responsable de otro puesto gana el enlace", () => {
  assert.equal(NOMBRE_ROL.aperturas, "Aperturas");
  const menu = menuLateral("aperturas");
  assert.deepEqual(menu.inicio, { href: "/aperturas", texto: "Aperturas" });
  assert.deepEqual(menu.grupos.map((g) => g.titulo), ["Aperturas"]);
  assert.deepEqual(accesosRapidos("aperturas").map((a) => a.href), ["/aperturas"]);
  assert.equal(puedeVerAperturasCompleto("aperturas"), false);
  assert.equal(puedeVerAperturasCompleto("admin"), true);
  assert.equal(puedeVerAperturasCompleto("corporativo"), true);
  assert.equal(puedeVerAperturasCompleto("gerente"), false);
  assert.equal(menuLateral("gerente").grupos.some((g) => g.titulo === "Aperturas"), false);
  assert.deepEqual(menuLateral("gerente", { responsableApertura: true }).grupos.find((g) => g.titulo === "Aperturas")?.enlaces.map((e) => e.href), ["/aperturas"]);
  assert.deepEqual(menuLateral("encargado", { responsableApertura: false }).grupos.some((g) => g.titulo === "Aperturas"), false);
});
