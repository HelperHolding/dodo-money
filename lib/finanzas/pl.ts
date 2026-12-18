/** Arma el P&L con los renglones del modelo de Dodo a partir de los montos del mes, y lo compara contra las metas. */
import type { CuentaGasto, CuentaMemo, Memos } from "./cuentas";

/** Igual que CUENTAS_MEMO de ./cuentas (aquí solo se importan tipos para que las pruebas corran sin compilar). */
const CUENTAS_MEMO: readonly CuentaMemo[] = ["insumos", "inversiones", "regalias"];
const memosVacios = (): Memos => ({ insumos: 0, inversiones: 0, regalias: 0 });

export type ClaveRenglon =
  | "venta_bruta" | "venta_bruta_dodo" | "venta_bruta_rappi" | "descuentos_venta" | "venta_neta_dodo" | "venta_neta_rappi" | "alimento_dodo" | "alimento_rappi"
  | "venta_bruta_uber" | "venta_neta_uber" | "alimento_uber"
  | "venta_neta" | "rappi_fuera_base" | "rappi_excedente" | "rappi_ajustes" | "alimento" | "merma" | "merma_productos" | "merma_insumos" | "nomina_cocina" | "nomina_gerencia" | "repartidores" | "agregadores"
  | "marketing_agregadores" | "marketing" | "renta" | "servicios" | "mantenimiento" | "consumibles_equipo"
  | "regalias" | "shared_services" | "otros" | "ebitda_tienda" | "oficina" | "ebitda" | "margen_bruto"
  | `nomina_${"cocina" | "gerencia"}_${ConceptoNominaPL}`;

/** Desglose de cada nómina en el P&L. «otros» junta el ajuste del reporte, la plantilla estimada y los ajustes del mes. */
export const CONCEPTOS_NOMINA_PL = [
  ["sueldo", "Sueldos"], ["bono", "Otras percepciones (bonos, vacaciones, aguinaldo)"], ["imss", "IMSS patronal"],
  ["retiro", "Retiro SAR"], ["cesantia", "Cesantía y vejez"], ["infonavit", "Infonavit"], ["impuesto", "Impuesto sobre nómina"],
  ["provision", "Provisión de aguinaldo y prima vacacional"],
  ["otros", "Ajustes y plantilla estimada"],
] as const;
export type ConceptoNominaPL = (typeof CONCEPTOS_NOMINA_PL)[number][0];
export type DesgloseNomina = Record<"cocina" | "gerencia", Partial<Record<ConceptoNominaPL, number>>>;
const detallesNomina = (renglon: "cocina" | "gerencia") =>
  CONCEPTOS_NOMINA_PL.map(([c, nombre]) => ({ clave: `nomina_${renglon}_${c}` as ClaveRenglon, nombre, tipo: "detalle" as const }));
/** Los renglones del desglose de nómina en cero no se muestran (casi siempre faltan percepciones extra o ajustes). */
export const esDetalleNomina = (clave: string) => /^nomina_(cocina|gerencia)_/.test(clave);
/** Renglones que no se muestran en cero: el desglose de nómina y el canal Uber Eats (solo una sucursal lo tiene). */
export const ocultaEnCero = (clave: string) => esDetalleNomina(clave) || /_uber$/.test(clave);

export const RENGLONES: readonly { clave: ClaveRenglon; nombre: string; tipo: "venta" | "gasto" | "total" | "detalle" }[] = [
  // Informativos: sin IVA, como la venta neta; no entran a márgenes ni a EBITDA.
  { clave: "venta_bruta", nombre: "Venta bruta (sin IVA)", tipo: "venta" },
  { clave: "venta_bruta_dodo", nombre: "Dodo IS / POS · venta bruta", tipo: "detalle" },
  { clave: "venta_bruta_rappi", nombre: "Rappi · venta bruta", tipo: "detalle" },
  { clave: "venta_bruta_uber", nombre: "Uber Eats · venta bruta", tipo: "detalle" },
  { clave: "descuentos_venta", nombre: "Descuentos (sin IVA)", tipo: "detalle" },
  { clave: "venta_neta", nombre: "Venta neta", tipo: "venta" },
  { clave: "venta_neta_dodo", nombre: "Dodo IS / POS · venta neta", tipo: "detalle" },
  { clave: "venta_neta_rappi", nombre: "Rappi · venta neta", tipo: "detalle" },
  { clave: "venta_neta_uber", nombre: "Uber Eats · venta neta", tipo: "detalle" },
  { clave: "rappi_fuera_base", nombre: "Rappi · ingresos fuera de base de retención", tipo: "venta" },
  { clave: "rappi_excedente", nombre: "Rappi · excedente DAR sin IVA", tipo: "venta" },
  { clave: "alimento", nombre: "Alimento y empaque", tipo: "gasto" },
  { clave: "alimento_dodo", nombre: "Dodo IS / POS · alimento y empaque", tipo: "detalle" },
  { clave: "alimento_rappi", nombre: "Rappi · alimento y empaque", tipo: "detalle" },
  { clave: "alimento_uber", nombre: "Uber Eats · alimento y empaque", tipo: "detalle" },
  { clave: "merma", nombre: "Merma", tipo: "gasto" },
  { clave: "merma_productos", nombre: "Merma de productos terminados", tipo: "detalle" },
  { clave: "merma_insumos", nombre: "Merma de insumos", tipo: "detalle" },
  { clave: "margen_bruto", nombre: "Margen bruto", tipo: "total" },
  { clave: "nomina_cocina", nombre: "Nómina cocina", tipo: "gasto" },
  ...detallesNomina("cocina"),
  { clave: "nomina_gerencia", nombre: "Nómina gerencia", tipo: "gasto" },
  ...detallesNomina("gerencia"),
  { clave: "repartidores", nombre: "Repartidores", tipo: "gasto" },
  { clave: "agregadores", nombre: "Comisión de agregadores", tipo: "gasto" },
  { clave: "rappi_ajustes", nombre: "Rappi · compensaciones y cancelaciones", tipo: "gasto" },
  { clave: "marketing_agregadores", nombre: "Marketing de agregadores", tipo: "gasto" },
  { clave: "marketing", nombre: "Marketing", tipo: "gasto" },
  { clave: "renta", nombre: "Renta", tipo: "gasto" },
  { clave: "servicios", nombre: "Servicios", tipo: "gasto" },
  { clave: "mantenimiento", nombre: "Mantenimiento", tipo: "gasto" },
  { clave: "consumibles_equipo", nombre: "Consumibles y equipo menor", tipo: "gasto" },
  { clave: "regalias", nombre: "Regalías", tipo: "gasto" },
  { clave: "shared_services", nombre: "Shared Services (Master Sitru)", tipo: "gasto" },
  { clave: "otros", nombre: "Otros gastos de operación", tipo: "gasto" },
  { clave: "ebitda_tienda", nombre: "EBITDA de tienda", tipo: "total" },
  { clave: "oficina", nombre: "Oficina central", tipo: "gasto" },
  { clave: "ebitda", nombre: "EBITDA", tipo: "total" },
];

/** `bruta` lleva IVA; `brutaSinIva` la quita con la proporción (total − iva)/total de cada día. */
export type CanalPL = {
  bruta: number | null; brutaSinIva: number | null; neta: number; alimento: number;
  /** Pedidos del canal (para el ticket promedio); sin dato en entradas que no lo traen. */
  pedidos?: number;
};

/** La venta bruta exige que el detalle por producto cubra el total de cada día. */
export function resumenCanalPL(
  dias: readonly { fecha: string; total: number; iva: number; conciliada?: boolean }[],
  productos: readonly { fecha: string; importe: number; importe_sin_descuento: number }[],
  alimento: number,
): CanalPL {
  const detalle = new Map<string, { cobrada: number; bruta: number }>();
  for (const p of productos) {
    const d = detalle.get(p.fecha) ?? { cobrada: 0, bruta: 0 };
    d.cobrada += Number(p.importe); d.bruta += Number(p.importe_sin_descuento); detalle.set(p.fecha, d);
  }
  const completo = dias.every(d => (detalle.has(d.fecha) || Number(d.total) === 0) && (Math.abs(Number(d.total) - (detalle.get(d.fecha)?.cobrada ?? 0)) <= 1 || d.conciliada === true));
  return {
    bruta: completo ? centavos(dias.reduce((t, d) => t + (detalle.get(d.fecha)?.bruta ?? 0), 0)) : null,
    brutaSinIva: completo ? centavos(dias.reduce((t, d) => Number(d.total) === 0 ? t
      : t + (detalle.get(d.fecha)?.bruta ?? 0) * (Number(d.total) - Number(d.iva)) / Number(d.total), 0)) : null,
    neta: centavos(dias.reduce((t, d) => t + Number(d.total) - Number(d.iva), 0)), alimento,
  };
}

export type EntradaPL = {
  rappiFueraBase?:number; rappiExcedente?:number; rappiAjustes?:number; rappiPendiente?:boolean;
  /** uber: solo desde diciembre 2026 y en las sucursales que venden por Uber Eats. */
  canales: { dodo: CanalPL; rappi: CanalPL; uber?: CanalPL };
  /** Parte de `agregadores` y de Marketing de agregadores que es de Uber Eats (para separarla de Rappi en los formatos). */
  uberComision?: number; uberPromo?: number;
  ventaNeta: number; descuentos: number; alimento: number; merma: number | null; mermaPendiente: boolean;
  mermaProductos: number | null; mermaInsumos: number | null;
  mermaProductosPendiente: boolean; mermaInsumosPendiente: boolean;
  nomina: { cocina: number; gerencia: number };
  /** Lo mismo que `nomina`, por concepto. */
  nominaDesglose?: DesgloseNomina;
  /** Gastos sin IVA por cuenta: facturas (− notas de crédito), caja chica y gastos del mes. */
  gastos: Partial<Record<CuentaGasto, number>>;
  /** Facturas y caja chica sin cuenta asignada: van a "Otros". */
  sinCuenta: number;
  agregadores: number; comisionesCobro: number; faltantes: number; regalias: number;
  /** Shared Services que cobra Master Sitru (sobre venta neta, como las regalías); sin dato en entradas anteriores. */
  sharedServices?: number;
  /** Oficina central: prorrateada en la sucursal; completa en el consolidado. */
  oficina: number;
  /** Fuera del resultado: compras de insumos, inversiones y regalías facturadas (las regalías del resultado son las calculadas). */
  memos: Memos;
};

export const entradaVacia = (): EntradaPL => ({
  canales: { dodo: { bruta: 0, brutaSinIva: 0, neta: 0, alimento: 0 }, rappi: { bruta: 0, brutaSinIva: 0, neta: 0, alimento: 0 } },
  ventaNeta: 0, descuentos: 0, alimento: 0, merma: null, mermaPendiente: false, nomina: { cocina: 0, gerencia: 0 }, gastos: {}, sinCuenta: 0,
  mermaProductos:null,mermaInsumos:null,mermaProductosPendiente:false,mermaInsumosPendiente:false,
  agregadores: 0, comisionesCobro: 0, faltantes: 0, regalias: 0, oficina: 0, memos: memosVacios(),
});

const centavos = (n: number) => Math.round(n * 100) / 100;

export function sumarEntradas(entradas: readonly EntradaPL[]): EntradaPL {
  const s = entradaVacia();
  for (const e of entradas) {
    s.rappiFueraBase=centavos((s.rappiFueraBase??0)+(e.rappiFueraBase??0));s.rappiExcedente=centavos((s.rappiExcedente??0)+(e.rappiExcedente??0));s.rappiAjustes=centavos((s.rappiAjustes??0)+(e.rappiAjustes??0));
    s.rappiPendiente ||= e.rappiPendiente;
    for (const canal of ["dodo", "rappi"] as const) {
      const a = s.canales[canal], b = e.canales[canal];
      a.bruta = a.bruta === null || b.bruta === null ? null : centavos(a.bruta + b.bruta);
      a.brutaSinIva = a.brutaSinIva === null || b.brutaSinIva === null ? null : centavos(a.brutaSinIva + b.brutaSinIva);
      a.neta = centavos(a.neta + b.neta); a.alimento = centavos(a.alimento + b.alimento);
      if (b.pedidos !== undefined) a.pedidos = (a.pedidos ?? 0) + b.pedidos;
    }
    if (e.canales.uber) {
      const a = (s.canales.uber ??= { bruta: 0, brutaSinIva: 0, neta: 0, alimento: 0 }), b = e.canales.uber;
      a.bruta = a.bruta === null || b.bruta === null ? null : centavos(a.bruta + b.bruta);
      a.brutaSinIva = a.brutaSinIva === null || b.brutaSinIva === null ? null : centavos(a.brutaSinIva + b.brutaSinIva);
      a.neta = centavos(a.neta + b.neta); a.alimento = centavos(a.alimento + b.alimento);
      if (b.pedidos !== undefined) a.pedidos = (a.pedidos ?? 0) + b.pedidos;
    }
    if (e.uberComision) s.uberComision = centavos((s.uberComision ?? 0) + e.uberComision);
    if (e.uberPromo) s.uberPromo = centavos((s.uberPromo ?? 0) + e.uberPromo);
    s.ventaNeta += e.ventaNeta; s.descuentos += e.descuentos; s.alimento += e.alimento;
    s.mermaPendiente ||= e.mermaPendiente;
    s.mermaProductosPendiente ||= e.mermaProductosPendiente;
    s.mermaInsumosPendiente ||= e.mermaInsumosPendiente;
    for(const k of ["mermaProductos","mermaInsumos"] as const)if(e[k]!==null)s[k]=centavos((s[k]??0)+e[k]);
    if (e.merma !== null) s.merma = (s.merma ?? 0) + e.merma;
    s.nomina.cocina += e.nomina.cocina; s.nomina.gerencia += e.nomina.gerencia;
    if (e.nominaDesglose) {
      s.nominaDesglose ??= { cocina: {}, gerencia: {} };
      for (const r of ["cocina", "gerencia"] as const) for (const [c, v] of Object.entries(e.nominaDesglose[r]) as [ConceptoNominaPL, number][])
        s.nominaDesglose[r][c] = centavos((s.nominaDesglose[r][c] ?? 0) + v);
    }
    for (const [k, v] of Object.entries(e.gastos) as [CuentaGasto, number][]) s.gastos[k] = centavos((s.gastos[k] ?? 0) + v);
    s.sinCuenta += e.sinCuenta; s.agregadores += e.agregadores; s.comisionesCobro += e.comisionesCobro;
    s.faltantes += e.faltantes; s.regalias += e.regalias; s.oficina += e.oficina;
    if (e.sharedServices) s.sharedServices = centavos((s.sharedServices ?? 0) + e.sharedServices);
    for (const m of CUENTAS_MEMO) s.memos[m] += e.memos[m] ?? 0;
  }
  for (const k of ["ventaNeta", "descuentos", "alimento", "sinCuenta", "agregadores", "comisionesCobro", "faltantes", "regalias", "oficina"] as const) s[k] = centavos(s[k]);
  s.nomina = { cocina: centavos(s.nomina.cocina), gerencia: centavos(s.nomina.gerencia) };
  for (const m of CUENTAS_MEMO) s.memos[m] = centavos(s.memos[m]);
  if (s.merma !== null) s.merma = centavos(s.merma);
  return s;
}

export type Meta = {
  renglon: string; tipo: "pct" | "monto" | "pct_rappi" | "plantilla"; valor: number;
  /** En el consolidado (todo pasa a monto): si en las sucursales era un monto fijo o plantilla. */
  fijo?: boolean;
};
export type ContextoMeta = { ventaNeta: number; ventaRappi: number; plantilla: { cocina: number; gerencia: number } };

export function metaMonto(meta: Meta, ctx: ContextoMeta): number {
  const v = Number(meta.valor);
  if (meta.tipo === "pct") return centavos(ctx.ventaNeta * v);
  if (meta.tipo === "pct_rappi") return centavos(ctx.ventaRappi * v);
  if (meta.tipo === "plantilla") return meta.renglon === "nomina_gerencia" ? ctx.plantilla.gerencia : ctx.plantilla.cocina;
  return centavos(v);
}

export type FilaPL = {
  clave: ClaveRenglon; nombre: string; tipo: "venta" | "gasto" | "total" | "detalle";
  monto: number | null; pct: number | null; meta: number | null; metaPct: number | null; diferencia: number | null;
  /** La meta es un monto fijo (renta, servicios, plantilla de nómina…): se muestra en pesos. */
  metaFija: boolean;
  /** Costo fijo con meta y real en cero: falta capturarlo, no es un ahorro. */
  sinCapturar: boolean;
};

export function calcularPL(e: EntradaPL, metas: readonly Meta[], ctx: ContextoMeta): FilaPL[] {
  const g = (k: CuentaGasto) => e.gastos[k] ?? 0;
  /** Venta bruta sin IVA de todos los canales; sin dato si a alguno le falta. */
  const uber = e.canales.uber ?? { bruta: 0, brutaSinIva: 0, neta: 0, alimento: 0 };
  const bruta = e.canales.dodo.brutaSinIva === null || e.canales.rappi.brutaSinIva === null || uber.brutaSinIva === null ? null : centavos(e.canales.dodo.brutaSinIva + e.canales.rappi.brutaSinIva + uber.brutaSinIva);
  const montos: Partial<Record<ClaveRenglon, number | null>> = {
    rappi_fuera_base:e.rappiFueraBase??0,rappi_excedente:e.rappiExcedente??0,rappi_ajustes:e.rappiAjustes??0,
    venta_bruta: bruta, venta_bruta_dodo: e.canales.dodo.brutaSinIva, venta_bruta_rappi: e.canales.rappi.brutaSinIva,
    descuentos_venta: bruta === null ? null : centavos(bruta - e.canales.dodo.neta - e.canales.rappi.neta - uber.neta),
    venta_neta_dodo: e.canales.dodo.neta, venta_neta_rappi: e.canales.rappi.neta,
    alimento_dodo: e.canales.dodo.alimento, alimento_rappi: e.canales.rappi.alimento,
    venta_bruta_uber: uber.brutaSinIva, venta_neta_uber: uber.neta, alimento_uber: uber.alimento,
    venta_neta: e.ventaNeta, alimento: e.alimento, merma: e.merma,
    merma_productos:e.mermaProductos,merma_insumos:e.mermaInsumos,
    nomina_cocina: e.nomina.cocina, nomina_gerencia: e.nomina.gerencia,
    repartidores: g("repartidores"), agregadores: e.agregadores, marketing_agregadores: g("marketing_agregadores"),
    marketing: g("marketing"), renta: g("renta"), servicios: g("servicios"), mantenimiento: g("mantenimiento"),
    consumibles_equipo: g("consumibles_equipo"), regalias: e.regalias, shared_services: e.sharedServices ?? 0,
    otros: centavos(g("otros") + e.sinCuenta + e.comisionesCobro + e.faltantes), oficina: e.oficina,
  };
  for (const r of ["cocina", "gerencia"] as const) {
    // Sin desglose (entradas antiguas o de prueba) todo el renglón cae en «otros», para que el detalle siempre sume el total.
    const d = e.nominaDesglose?.[r] ?? {};
    const conocido = CONCEPTOS_NOMINA_PL.filter(([c]) => c !== "otros").reduce((t, [c]) => t + (d[c] ?? 0), 0);
    for (const [c] of CONCEPTOS_NOMINA_PL) montos[`nomina_${r}_${c}`] = c === "otros" ? centavos(e.nomina[r] - conocido) : centavos(d[c] ?? 0);
  }
  const gastosTienda = RENGLONES.filter((r) => r.tipo === "gasto" && r.clave !== "oficina");
  const sumaTienda = gastosTienda.reduce((s, r) => s + (montos[r.clave] ?? 0), 0);
  montos.ebitda_tienda = centavos(e.ventaNeta + (e.rappiFueraBase??0) + (e.rappiExcedente??0) - sumaTienda);
  montos.ebitda = centavos(montos.ebitda_tienda - e.oficina);
  montos.margen_bruto = centavos(e.ventaNeta - e.alimento - (e.merma ?? 0));

  const metaDe = new Map(metas.map((m) => [m.renglon, metaMonto(m, ctx)]));
  const metasTienda = gastosTienda.map((r) => metaDe.get(r.clave));
  const hayMetas = metas.length > 0;
  const metaTienda = hayMetas ? centavos(ctx.ventaNeta - metasTienda.reduce<number>((s, m) => s + (m ?? 0), 0)) : null;
  metaDe.set("ebitda_tienda", metaTienda as number);
  if (metaTienda !== null) metaDe.set("ebitda", centavos(metaTienda - (metaDe.get("oficina") ?? 0)));
  if (hayMetas) metaDe.set("venta_neta", ctx.ventaNeta);
  if (hayMetas) metaDe.set("margen_bruto", centavos(ctx.ventaNeta - (metaDe.get("alimento") ?? 0) - (metaDe.get("merma") ?? 0)));

  const pct = (n: number | null | undefined) => (n === null || n === undefined || e.ventaNeta <= 0 ? null : Math.round((n / e.ventaNeta) * 10000) / 10000);
  const fija = new Set(metas.filter((m) => (m.tipo === "monto" || m.tipo === "plantilla") && m.fijo !== false).map((m) => m.renglon));
  return RENGLONES.map((r) => {
    const monto = montos[r.clave] ?? null;
    const meta = metaDe.has(r.clave) ? metaDe.get(r.clave) ?? null : null;
    const metaFija = r.tipo === "gasto" && fija.has(r.clave);
    return {
      clave: r.clave, nombre: (e.mermaPendiente||e.rappiPendiente) && r.tipo === "total" ? `${r.nombre} (provisional)` : ((r.clave==="merma"&&e.mermaPendiente)||(r.clave==="merma_productos"&&e.mermaProductosPendiente)||(r.clave==="merma_insumos"&&e.mermaInsumosPendiente)) ? `${r.nombre} (pendiente/parcial)` : r.nombre, tipo: r.tipo, monto, pct: pct(monto), meta,
      metaPct: meta === null || ctx.ventaNeta <= 0 ? null : Math.round((meta / ctx.ventaNeta) * 10000) / 10000,
      diferencia: meta === null || monto === null ? null : centavos(monto - meta),
      metaFija, sinCapturar: metaFija && (meta ?? 0) > 0 && monto === 0,
    };
  });
}

const mxn = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });

/** Avisos de costos fijos que tienen meta pero nada capturado en el periodo. */
export const avisosSinCapturar = (filas: readonly FilaPL[]) =>
  filas.filter((f) => f.sinCapturar).map((f) => `${f.nombre} sin capturar en este periodo (meta ${mxn.format(f.meta ?? 0)}).`);

/** Metas del consolidado: por renglón, la suma de la meta en pesos de cada sucursal (como monto fijo). */
export function sumarMetas(sucursales: readonly { metas: readonly Meta[]; ctx: ContextoMeta }[]): Meta[] {
  const suma = new Map<string, number>();
  const fijo = new Set<string>();
  for (const s of sucursales) for (const m of s.metas) {
    suma.set(m.renglon, centavos((suma.get(m.renglon) ?? 0) + metaMonto(m, s.ctx)));
    if (m.tipo === "monto" || m.tipo === "plantilla") fijo.add(m.renglon);
  }
  return [...suma].map(([renglon, valor]) => ({ renglon, tipo: "monto" as const, valor, fijo: fijo.has(renglon) }));
}

/** Primer mes con datos del P&L: el acumulado del año no va antes. */
export const INICIO_PL = "2026-10";
export const INICIO_FECHA = `${INICIO_PL}-01`;

/** Metas de un periodo: los % no cambian; el monto fijo mensual se reparte por la fracción de días. La plantilla ya viene prorrateada en el contexto. */
export const escalarMetas = (metas: readonly Meta[], fraccion: number): Meta[] =>
  metas.map((m) => (m.tipo === "monto" ? { ...m, valor: centavos(Number(m.valor) * fraccion) } : m));

export function finDeMes(mes: string): string {
  const d = new Date(`${mes}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

