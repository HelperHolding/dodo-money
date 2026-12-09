import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { revisionesConCierres, cuadreDelMes } from "@/app/finanzas/inventarios/cuadre";
import { cierreDelMes } from "@/lib/dodois/cuadreInventario";
import { consumosDe, existenciasDe, tokenDeAcceso } from "@/lib/dodois/cliente";
import catalogoUC from "@/lib/costeo/uc-mexico.json";
import { filtrarExistencias, traducirExistencias, type Existencia } from "@/lib/inventario";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import {
  compararConteos, compararSucursales, costosConteo, fechaHoraTexto, reporteConteo, reporteCuadre, reporteMeses, reporteSucursales,
  valuarConteo, type ConsumoCosto, type CostoCapturado, type FilaValuada, type PrecioCatalogo, type RecepcionCosto, type RenglonConteo, type Reporte,
} from "@/lib/inventarioReportes";
import { leerTodo } from "@/lib/ventas/paginar";

export type SucursalDodo = { id: string; nombre: string; dodois_unit_id: string };
export type ConteoResumen = {
  id: string; sucursal_id: string; terminado_en: string; modificado_en: string | null; plantilla: string | null; insumos: number; con_existencia: number;
};
type ConteoCompleto = ConteoResumen & { renglones: RenglonConteo[] };

export type FiltrosExistencias = { sucursal?: string; categoria?: string; q?: string; alerta?: string };

/**
 * Existencias actuales de Dodo IS con los filtros de la página. Por omisión, la sucursal del usuario si está ligada; si no,
 * la primera. "todas" consulta todas juntas. La usan la página y la descarga en CSV, para que salga lo mismo.
 */
export async function existenciasFiltradas(supabase: SupabaseClient, sucursalUsuario: string | null, f: FiltrosExistencias) {
  const sucursales = await sucursalesLigadas(supabase);
  if (!sucursales.length) return { sucursales, elegida: "", existencias: [] as Existencia[], lista: [] as Existencia[] };
  const elegida = f.sucursal === "todas" ? "" : sucursales.some((s) => s.id === f.sucursal) ? f.sucursal!
    : sucursales.find((s) => s.id === sucursalUsuario)?.id ?? sucursales[0].id;
  const consultar = elegida ? sucursales.filter((s) => s.id === elegida) : sucursales;
  const token = await tokenDeAcceso(crearClienteAdmin());
  const api = await existenciasDe(token, consultar.map((s) => s.dodois_unit_id));
  const existencias = traducirExistencias(api, new Map(consultar.map((s) => [s.dodois_unit_id, s.id])));
  return { sucursales, elegida, existencias, lista: filtrarExistencias(existencias, { categoria: f.categoria, q: f.q, alerta: f.alerta === "1" }) };
}

export async function sucursalesLigadas(supabase: SupabaseClient): Promise<SucursalDodo[]> {
  const { data, error } = await supabase.from("sucursales").select("id, nombre, dodois_unit_id").not("dodois_unit_id", "is", null)
    .order("nombre").returns<SucursalDodo[]>();
  if (error) throw new Error(error.message);
  return data ?? [];
}

const dia = (f: string, n: number) => new Date(Date.parse(`${f}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const primero = (mes: string) => `${mes}-01`;
const siguienteMes = (mes: string) => { const [a, m] = mes.split("-").map(Number); return new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 7); };
export const mesAnterior = (mes: string) => { const [a, m] = mes.split("-").map(Number); return new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 7); };

/**
 * Conteos terminados en el mes (y los dos primeros días del siguiente, donde cae el cierre), con cuál es el corte de
 * cada sucursal. Solo lo guardado: el cron de la noche trae los de los últimos 45 días.
 */
export async function conteosDelMes(supabase: SupabaseClient, mes: string, sucursalId?: string) {
  let q = supabase.from("inventarios_dodo").select("id, sucursal_id, terminado_en, modificado_en, plantilla, insumos, con_existencia")
    .gte("terminado_en", `${primero(mes)}T00:00:00`).lte("terminado_en", `${dia(primero(siguienteMes(mes)), 1)}T23:59:59`).order("terminado_en", { ascending: false });
  if (sucursalId) q = q.eq("sucursal_id", sucursalId);
  const { data, error } = await q.returns<ConteoResumen[]>();
  if (error) throw new Error(error.message);
  const lista = data ?? [];
  const cortes = new Set([...new Set(lista.map((c) => c.sucursal_id))].map((s) => cierreDelMes(lista.filter((c) => c.sucursal_id === s), mes)?.id).filter(Boolean));
  // Lo del mes siguiente solo se muestra si es el corte de este mes.
  return lista.filter((c) => c.terminado_en < `${primero(siguienteMes(mes))}T00:00:00` || cortes.has(c.id)).map((c) => ({ ...c, corte: cortes.has(c.id) }));
}

/** Consumos con costo de Dodo IS de los 30 días previos al conteo (costo de semielaborados como masas). Si falla, sin ellos. */
async function consumosConCosto(supabase: SupabaseClient, sucursalId: string, fecha: string): Promise<ConsumoCosto[]> {
  const { data: s } = await supabase.from("sucursales").select("dodois_unit_id").eq("id", sucursalId).maybeSingle<{ dodois_unit_id: string | null }>();
  if (!s?.dodois_unit_id) return [];
  const hasta = fecha.slice(0, 19), desde = new Date(Date.parse(`${hasta.slice(0, 10)}T00:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 19);
  try {
    const token = await tokenDeAcceso(crearClienteAdmin());
    const api = await consumosDe(token, s.dodois_unit_id, { from: desde, to: hasta });
    return api.filter((x) => x.unitId === s.dodois_unit_id)
      .map((x) => ({ id: x.stockItemId, unidad: x.measurementUnit, cantidad: Number(x.quantity), costo: x.costWithoutVat ?? x.costWithVat }));
  } catch { return []; }
}

const catalogo = (catalogoUC as { insumos: PrecioCatalogo[] }).insumos;

/** Costo de cada insumo de un conteo: captura, recepciones de 365 días, consumo de Dodo IS o catálogo (ver costosConteo). */
async function costosDe(supabase: SupabaseClient, c: ConteoCompleto) {
  const f = c.terminado_en.slice(0, 10);
  const [recepciones, capturados, consumos] = await Promise.all([
    leerTodo<RecepcionCosto>((d, h) => supabase.from("recepciones_dodo").select("dodo_insumo_id, unidad, cantidad, importe_sin_iva, fecha")
      .eq("sucursal_id", c.sucursal_id).gte("fecha", dia(f, -365)).lte("fecha", f).order("id").range(d, h)),
    leerTodo<CostoCapturado>((d, h) => supabase.from("inventario_costos").select("dodo_insumo_id, unidad, costo, vigente_desde")
      .lte("vigente_desde", f).order("dodo_insumo_id").order("vigente_desde").range(d, h)),
    consumosConCosto(supabase, c.sucursal_id, c.terminado_en),
  ]);
  return costosConteo({ renglones: c.renglones, fecha: f, recepciones, capturados, consumos, catalogo });
}

async function conteoCompleto(supabase: SupabaseClient, id: string) {
  const { data, error } = await supabase.from("inventarios_dodo")
    .select("id, sucursal_id, terminado_en, modificado_en, plantilla, insumos, con_existencia, renglones").eq("id", id).maybeSingle<ConteoCompleto>();
  if (error) throw new Error(error.message);
  return data;
}

async function valuar(supabase: SupabaseClient, c: ConteoCompleto): Promise<FilaValuada[]> {
  return valuarConteo(c.renglones, await costosDe(supabase, c));
}

/** Id del conteo terminado más reciente (de cualquier sucursal), para la pantalla de costos. */
export async function ultimoConteo(supabase: SupabaseClient) {
  const { data } = await supabase.from("inventarios_dodo").select("id").order("terminado_en", { ascending: false }).limit(1).maybeSingle<{ id: string }>();
  return data?.id ?? null;
}

/** Un conteo con sus renglones valuados, o null si no existe o no se puede ver. */
export async function conteoValuado(supabase: SupabaseClient, id: string) {
  if (!/^[0-9a-f]{32}$/.test(id)) return null;
  const c = await conteoCompleto(supabase, id);
  if (!c) return null;
  const { data: s } = await supabase.from("sucursales").select("nombre").eq("id", c.sucursal_id).maybeSingle<{ nombre: string }>();
  const filas = await valuar(supabase, c);
  return { conteo: c, sucursal: s?.nombre ?? "Sucursal", filas, reporte: reporteConteo({ sucursal: s?.nombre ?? "Sucursal", terminado: c.terminado_en, modificado: c.modificado_en, plantilla: c.plantilla, filas }) };
}

type Corte = { conteo: ConteoCompleto; filas: FilaValuada[] };
/** Corte (inventario de cierre) valuado de cada mes pedido; trae de Dodo IS los cierres que falten. */
async function cortesDe(supabase: SupabaseClient, sucursal: SucursalDodo, meses: string[]): Promise<{ cortes: (Corte | null)[] } | { error: string }> {
  const r = await revisionesConCierres(supabase, sucursal, meses);
  if ("error" in r) return r;
  const cortes = await Promise.all(meses.map(async (m) => {
    const c = cierreDelMes(r.lista, m);
    const completo = c ? await conteoCompleto(supabase, c.id) : null;
    return completo ? { conteo: completo, filas: await valuar(supabase, completo) } : null;
  }));
  return { cortes };
}

export type Resultado = { reporte: Reporte; resumen: string[] } | { error: string };
const sinCorte = (sucursal: string, mes: string) => `${sucursal} no tiene inventario de cierre de ${mes} (uno terminado entre el último día del mes a mediodía y el día 2).`;

export async function comparativaMeses(supabase: SupabaseClient, sucursal: SucursalDodo, mesAntes: string, mesDespues: string): Promise<Resultado> {
  const r = await cortesDe(supabase, sucursal, [mesAntes, mesDespues]);
  if ("error" in r) return r;
  const [a, d] = r.cortes;
  if (!a) return { error: sinCorte(sucursal.nombre, mesAntes) };
  if (!d) return { error: sinCorte(sucursal.nombre, mesDespues) };
  const reporte = reporteMeses({ sucursal: sucursal.nombre, mesAntes, mesDespues, fechaAntes: a.conteo.terminado_en, fechaDespues: d.conteo.terminado_en, filas: compararConteos(a.filas, d.filas) });
  return { reporte, resumen: [] };
}

export async function comparativaSucursales(supabase: SupabaseClient, sucursales: SucursalDodo[], mes: string): Promise<Resultado> {
  const cortes = [], notas: string[] = [], faltan: string[] = [];
  for (const s of sucursales) {
    const r = await cortesDe(supabase, s, [mes]);
    if ("error" in r) return { error: `${s.nombre}: ${r.error}` };
    const c = r.cortes[0];
    if (!c) { faltan.push(s.nombre); continue; }
    cortes.push({ sucursal: s.nombre, filas: c.filas });
    notas.push(`${s.nombre}: corte ${fechaHoraTexto(c.conteo.terminado_en)}`);
  }
  if (!cortes.length) return { error: `Ninguna sucursal tiene inventario de cierre de ${mes}.` };
  const reporte = reporteSucursales({ mes, comparativa: compararSucursales(cortes), cortes: [...notas, ...(faltan.length ? [`Sin corte: ${faltan.join(", ")}`] : [])] });
  return { reporte, resumen: faltan.length ? [`Sin corte de cierre: ${faltan.join(", ")}.`] : [] };
}

export async function cuadre(supabase: SupabaseClient, sucursal: SucursalDodo, mes: string): Promise<Resultado> {
  const r = await cuadreDelMes(supabase, sucursal, mes);
  if (r.estado !== "ok") return { error: r.mensaje };
  return {
    reporte: reporteCuadre({ sucursal: sucursal.nombre, mes, inicial: r.inicial.terminado_en, final: r.final.terminado_en, filas: r.filas }),
    resumen: r.corregidos.length ? [`Inventarios corregidos después de cerrar: ${r.corregidos.join(", ")}.`] : [],
  };
}
