/** Nómina del P&L: plantilla por sucursal (null = oficina central) con vigencia, más ajustes del mes. */
export type RenglonNomina = "cocina" | "gerencia";
export type Puesto = {
  sucursal_id: string | null; puesto: string; renglon: RenglonNomina;
  personas: number; sueldo: number; pct_cargas: number; bono: number; vigente_desde: string;
};
export type Ajuste = { sucursal_id: string | null; renglon: RenglonNomina; monto: number; concepto: string };

const centavos = (n: number) => Math.round(n * 100) / 100;

/** Personas × (sueldo × (1 + cargas) + bono). */
const costoExacto = (p: Puesto) => Number(p.personas) * (Number(p.sueldo) * (1 + Number(p.pct_cargas)) + Number(p.bono));
export const costoPuesto = (p: Puesto) => centavos(costoExacto(p));

/** Por cada puesto, su versión vigente al cierre del mes (vigente_desde ≤ fin de mes, la más reciente). */
export function plantillaVigente(puestos: readonly Puesto[], sucursal: string | null, finDeMes: string): Puesto[] {
  const porPuesto = new Map<string, Puesto>();
  for (const p of puestos) {
    if (p.sucursal_id !== sucursal || p.vigente_desde > finDeMes) continue;
    const k = p.puesto.trim().toLowerCase();
    const previo = porPuesto.get(k);
    if (!previo || p.vigente_desde > previo.vigente_desde) porPuesto.set(k, p);
  }
  return [...porPuesto.values()].filter((p) => Number(p.personas) > 0);
}

export function nominaMes(puestos: readonly Puesto[], ajustes: readonly Ajuste[], sucursal: string | null, finDeMes: string) {
  const plantilla = { cocina: 0, gerencia: 0 };
  // Se suma sin redondear y se redondea el total, como la hoja de LC Inputs.
  for (const p of plantillaVigente(puestos, sucursal, finDeMes)) plantilla[p.renglon] += costoExacto(p);
  plantilla.cocina = centavos(plantilla.cocina);
  plantilla.gerencia = centavos(plantilla.gerencia);
  const ajuste = { cocina: 0, gerencia: 0 };
  for (const a of ajustes) if (a.sucursal_id === sucursal) ajuste[a.renglon] = centavos(ajuste[a.renglon] + Number(a.monto));
  return { plantilla, cocina: centavos(plantilla.cocina + ajuste.cocina), gerencia: centavos(plantilla.gerencia + ajuste.gerencia) };
}

export type AjusteMes = Ajuste & { mes: string };

export const conceptosNomina = {
  sueldo: "Sueldo bruto / importe reconocido", bono: "Bonos y otras percepciones", imss: "IMSS patronal", cesantia: "Cesantía y vejez",
  retiro: "Retiro SAR", impuesto: "Impuesto estatal", infonavit: "Infonavit patronal",
  ajuste: "Ajuste al total de obligaciones del reporte",
} as const;
export type EmpleadoReal = {
  nombre: string; puesto: string; renglon: RenglonNomina; nota?: string;
  bono?: number;
} & Record<Exclude<keyof typeof conceptosNomina,"bono">, number>;
export type NominaReal = { id: string; sucursal_id: string | null; mes: string; fuente: string; empleados: EmpleadoReal[] };
export function realDelMes(reales: readonly NominaReal[], sucursal: string | null, mes: string) {
  return reales.find((r) => r.sucursal_id === sucursal && r.mes.slice(0, 7) === mes.slice(0, 7));
}
export function totalEmpleado(e: EmpleadoReal) {
  return centavos(Object.keys(conceptosNomina).reduce((t, k) => t + Number(e[k as keyof typeof conceptosNomina] ?? 0), 0));
}
/**
 * Provisión mensual de prestaciones que se pagan una vez al año (mínimos de ley): aguinaldo de 15 días y prima
 * vacacional del 25 % sobre 12 días de vacaciones. Se calcula sobre el sueldo del reporte real del mes, así el gasto
 * se reparte en todos los meses en lugar de caer completo cuando se paga.
 */
export const PROVISION_NOMINA = { aguinaldoDias: 15, vacacionesDias: 12, primaVacacional: 0.25 } as const;
export const PCT_PROVISION = (PROVISION_NOMINA.aguinaldoDias + PROVISION_NOMINA.vacacionesDias * PROVISION_NOMINA.primaVacacional) / 365;
export const provisionEmpleado = (e: Pick<EmpleadoReal, "sueldo">) => centavos(Number(e.sueldo ?? 0) * PCT_PROVISION);

/** Provisión del mes por renglón; solo con nómina real (la plantilla estimada no la lleva). */
export function provisionMes(reales: readonly NominaReal[], sucursal: string | null, mes: string) {
  const r = { cocina: 0, gerencia: 0 };
  const real = realDelMes(reales, sucursal, mes);
  for (const e of real?.empleados ?? []) r[e.renglon] = centavos(r[e.renglon] + provisionEmpleado(e));
  return r;
}

export function baseNominaMes(puestos: readonly Puesto[], reales: readonly NominaReal[], sucursal: string | null, fin: string) {
  const real = realDelMes(reales, sucursal, fin);
  if (!real) return nominaMes(puestos, [], sucursal, fin).plantilla;
  const base = { cocina: 0, gerencia: 0 };
  for (const e of real.empleados) base[e.renglon] = centavos(base[e.renglon] + totalEmpleado(e));
  return base;
}

/** Nómina de un periodo: la de cada mes que toca (plantilla al cierre de ese mes + sus ajustes) × su fracción. */
export function nominaPeriodo(
  puestos: readonly Puesto[], ajustes: readonly AjusteMes[], sucursal: string | null,
  meses: readonly { mes: string; fraccion: number; fin: string }[],
  reales: readonly NominaReal[] = [],
) {
  const r = { plantilla: { cocina: 0, gerencia: 0 }, cocina: 0, gerencia: 0 };
  for (const m of meses) {
    const aj = ajustes.filter((a) => a.mes.slice(0, 7) === m.mes);
    const base = baseNominaMes(puestos, reales, sucursal, m.fin);
    const prov = provisionMes(reales, sucursal, m.mes);
    const n = { plantilla: base, cocina: centavos(base.cocina + prov.cocina), gerencia: centavos(base.gerencia + prov.gerencia) };
    for (const a of aj) if (a.sucursal_id === sucursal) n[a.renglon] = centavos(n[a.renglon] + Number(a.monto));
    r.plantilla.cocina += n.plantilla.cocina * m.fraccion;
    r.plantilla.gerencia += n.plantilla.gerencia * m.fraccion;
    r.cocina += n.cocina * m.fraccion;
    r.gerencia += n.gerencia * m.fraccion;
  }
  return {
    plantilla: { cocina: centavos(r.plantilla.cocina), gerencia: centavos(r.plantilla.gerencia) },
    cocina: centavos(r.cocina), gerencia: centavos(r.gerencia),
  };
}
