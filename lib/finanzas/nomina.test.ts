import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { costoPuesto, nominaMes, nominaPeriodo, PCT_PROVISION, plantillaVigente, provisionEmpleado, provisionMes, type NominaReal } from "./nomina.ts";

const p = (puesto: string, renglon: "cocina" | "gerencia", personas: number, sueldo: number, pct_cargas: number, vigente_desde: string, sucursal_id: string | null = "s1", bono = 0) =>
  ({ sucursal_id, puesto, renglon, personas, sueldo, pct_cargas, bono, vigente_desde });

const PUESTOS = [
  p("Gerente", "gerencia", 1, 22000, 0.2, "2026-10-01"),
  p("Jefe de turno", "cocina", 2, 12223.2, 0.129, "2026-10-01"),
  p("Pizzero / cajero", "cocina", 4, 10741.2, 0.1171, "2026-10-01"),
  p("Pizzero / cajero", "cocina", 5, 10741.2, 0.1171, "2026-11-15"),   // se contrata uno más a medio noviembre
  p("Contador", "gerencia", 1, 30000, 0.2, "2026-10-01", null),        // oficina central
];

test("carga septiembre conserva obligaciones reportadas y Ricardo sin cargas", () => {
  const sql = readFileSync(new URL("../../supabase/cargas/0050_nomina_septiembre.sql", import.meta.url), "utf8");
  const empleados = JSON.parse(sql.split("$datos$")[1]);
  const real: NominaReal = {id:"septiembre",mes:"2026-09-01",sucursal_id:"s1",fuente:"Acumulado septiembre",empleados};
  const n = nominaPeriodo(PUESTOS,[],"s1",[{mes:"2026-09",fin:"2026-09-30",fraccion:1}],[real]);
  assert.equal(empleados.length,6);
  assert.deepEqual(n.plantilla,{cocina:41109.16,gerencia:58918.08});
  // 100,027.24 del reporte + la provisión de aguinaldo y prima vacacional sobre los sueldos.
  const prov = empleados.reduce((t:number,e:{sueldo:number})=>t+provisionEmpleado(e),0);
  assert.equal(Math.round((n.cocina+n.gerencia)*100)/100,Math.round((100027.24+prov)*100)/100);
  assert.equal(Math.round(empleados.reduce((t:number,e:{ajuste:number})=>t+e.ajuste,0)*100)/100,-23.5);
});

test("nómina real sustituye plantilla, conserva ajustes y no pasa al mes siguiente", () => {
  const reales: NominaReal[] = [{id:"n1", sucursal_id:"s1", mes:"2026-10-01", fuente:"Reporte real", empleados:[{nombre:"Ricardo", puesto:"Distrital", renglon:"gerencia", sueldo:22000, imss:0,cesantia:0,retiro:0,impuesto:0,infonavit:0,ajuste:0},{nombre:"Operación",puesto:"Cajero",renglon:"cocina",sueldo:10000,imss:2000,cesantia:500,retiro:200,impuesto:200,infonavit:500,ajuste:-23.5}]}];
  const n = nominaPeriodo(PUESTOS,[{sucursal_id:"s1",mes:"2026-10-01",renglon:"cocina",monto:100,concepto:"Extra"}],"s1",[{mes:"2026-10",fin:"2026-10-31",fraccion:1}],reales);
  // Real + provisión (4.93 % del sueldo: 493.15 y 1,084.93) + ajuste del mes.
  assert.deepEqual(n,{plantilla:{cocina:13376.5,gerencia:22000},cocina:13969.65,gerencia:23084.93});
  const parcial = nominaPeriodo(PUESTOS,[],"s1",[{mes:"2026-10",fin:"2026-10-31",fraccion:7/31}],reales);
  assert.equal(parcial.gerencia,5212.73);
  assert.deepEqual(nominaPeriodo(PUESTOS,[],"s1",[{mes:"2026-11",fin:"2026-11-30",fraccion:1}],reales),nominaPeriodo(PUESTOS,[],"s1",[{mes:"2026-11",fin:"2026-11-30",fraccion:1}]));
  assert.deepEqual(nominaPeriodo(PUESTOS,[],null,[{mes:"2026-10",fin:"2026-10-31",fraccion:1}],reales).plantilla,{cocina:0,gerencia:36000});
});

test("costoPuesto: personas × (sueldo × (1 + cargas) + bono)", () => {
  assert.equal(costoPuesto(PUESTOS[0]), 26400);
  assert.equal(costoPuesto({ ...PUESTOS[1], bono: 500 }), 28599.99);
});

test("plantillaVigente: la versión de cada puesto vigente al cierre del mes; oficina aparte", () => {
  assert.deepEqual(plantillaVigente(PUESTOS, "s1", "2026-10-31").map((x) => [x.puesto, x.personas]), [["Gerente", 1], ["Jefe de turno", 2], ["Pizzero / cajero", 4]]);
  assert.deepEqual(plantillaVigente(PUESTOS, "s1", "2026-11-30").find((x) => x.puesto === "Pizzero / cajero")?.personas, 5);
  assert.deepEqual(plantillaVigente(PUESTOS, "s1", "2026-09-30"), []);
  assert.deepEqual(plantillaVigente(PUESTOS, null, "2026-10-31").map((x) => x.puesto), ["Contador"]);
});

test("nominaMes: plantilla + ajustes por renglón (como LC Inputs: $101,995.96)", () => {
  const n = nominaMes(PUESTOS, [{ sucursal_id: "s1", renglon: "cocina", monto: 1500, concepto: "Bono" }, { sucursal_id: "s2", renglon: "cocina", monto: 999, concepto: "otra" }], "s1", "2026-10-31");
  assert.deepEqual(n.plantilla, { cocina: 75595.96, gerencia: 26400 });
  assert.deepEqual({ cocina: n.cocina, gerencia: n.gerencia }, { cocina: 77095.96, gerencia: 26400 });
});

test("nominaPeriodo: cada mes que toca × su fracción, con su plantilla y sus ajustes", () => {
  const ajustes = [
    { sucursal_id: "s1", renglon: "cocina" as const, monto: 1500, concepto: "Bono", mes: "2026-10-01" },
    { sucursal_id: "s1", renglon: "cocina" as const, monto: 9999, concepto: "Otro mes", mes: "2026-11-01" },
  ];
  const n = nominaPeriodo(PUESTOS, ajustes, "s1", [
    { mes: "2026-09", fraccion: 0.1, fin: "2026-09-30" },
    { mes: "2026-10", fraccion: 4 / 31, fin: "2026-10-31" },
  ]);
  assert.deepEqual(n, { plantilla: { cocina: 9754.32, gerencia: 3406.45 }, cocina: 9947.87, gerencia: 3406.45 });
  const mes = nominaPeriodo(PUESTOS, ajustes, "s1", [{ mes: "2026-10", fraccion: 1, fin: "2026-10-31" }]);
  assert.deepEqual({ cocina: mes.cocina, gerencia: mes.gerencia }, { cocina: 77095.96, gerencia: 26400 });
});

test("provisión de aguinaldo (15 días) y prima vacacional (25 % de 12 días) sobre el sueldo del reporte real", () => {
  assert.equal(Math.round(PCT_PROVISION * 1e6) / 1e6, 0.049315);
  assert.equal(provisionEmpleado({ sueldo: 12000 }), 591.78);
  const reales: NominaReal[] = [{ id: "n", sucursal_id: "s1", mes: "2026-11-01", fuente: "Quincena ×2", empleados: [
    { nombre: "A", puesto: "Pizzero", renglon: "cocina", sueldo: 12000, imss: 1403.84, cesantia: 0, retiro: 0, impuesto: 0, infonavit: 0, ajuste: 0 },
    { nombre: "B", puesto: "Jefe de turno", renglon: "gerencia", sueldo: 13800, imss: 0, cesantia: 0, retiro: 0, impuesto: 0, infonavit: 0, ajuste: 0 },
  ] }];
  assert.deepEqual(provisionMes(reales, "s1", "2026-11"), { cocina: 591.78, gerencia: 680.55 });
  // Sin reporte real (plantilla estimada) no se provisiona.
  assert.deepEqual(provisionMes(reales, "s1", "2026-10"), { cocina: 0, gerencia: 0 });
  const n = nominaPeriodo([], [], "s1", [{ mes: "2026-11", fin: "2026-11-30", fraccion: 1 }], reales);
  assert.equal(n.cocina, 13995.62);
  assert.equal(n.gerencia, 14480.55);
});