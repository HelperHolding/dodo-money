import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { consumosDe, mermasDe, recepcionesDe, revisionesDe, tokenDeAcceso } from "@/lib/dodois/cliente";
import { traducirRevision } from "@/lib/dodois/inventarios";
import { cierreDelMes, cuadrarInventario, totalesCuadre, type Baja, type Conteo } from "@/lib/dodois/cuadreInventario";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { leerTodo } from "@/lib/ventas/paginar";

type Revision = { id: string; terminado_en: string; modificado_en: string | null; plantilla: string | null; renglones: { id: string; nombre: string; unidad: string | null; cantidad: number; correcciones: number }[] };
export type ResultadoCuadre =
  | { estado: "sin_inventario"; mensaje: string }
  | { estado: "error"; mensaje: string }
  | {
    estado: "ok"; inicial: Omit<Revision, "renglones">; final: Omit<Revision, "renglones">;
    filas: ReturnType<typeof cuadrarInventario>; totales: ReturnType<typeof totalesCuadre>; corregidos: string[];
  };

const mesAnterior = (mes: string) => { const [a, m] = mes.split("-").map(Number); return new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 7); };

/** Partes de hasta 15 días: la API de consumo y bajas no acepta más de 31 días y un mes entre cierres puede pasar de 31. */
function partir(desde: string, hasta: string) {
  const v: { from: string; to: string }[] = [];
  let a = Date.parse(`${desde}Z`);
  const fin = Date.parse(`${hasta}Z`);
  while (a < fin) { const b = Math.min(fin, a + 15 * 86_400_000); v.push({ from: new Date(a).toISOString().slice(0, 19), to: new Date(b).toISOString().slice(0, 19) }); a = b; }
  return v;
}

export type RevisionGuardada = Omit<Revision, "renglones">;

/**
 * Inventarios guardados de una sucursal (sin renglones), en orden. Si falta el cierre de alguno de `meses` (meses antes
 * del cron), se trae de Dodo IS alrededor del cambio de mes y se guarda.
 */
export async function revisionesConCierres(supabase: SupabaseClient, sucursal: { id: string; dodois_unit_id: string }, meses: readonly string[]): Promise<{ lista: RevisionGuardada[] } | { error: string }> {
  // `vez` cambia el filtro: Next deduplica consultas GET idénticas dentro del mismo render y la segunda lectura no vería lo recién guardado.
  const leer = (vez = 0) => supabase.from("inventarios_dodo").select("id, terminado_en, modificado_en, plantilla")
    .eq("sucursal_id", sucursal.id).gte("terminado_en", `${2000 - vez}-01-01T00:00:00`).order("terminado_en").returns<RevisionGuardada[]>();
  let { data: lista, error } = await leer();
  if (error) return { error: error.message };
  const faltan = meses.filter((m) => !cierreDelMes(lista ?? [], m));
  if (faltan.length) {
    try {
      const token = await tokenDeAcceso(crearClienteAdmin());
      const filas = [];
      for (const m of faltan) {
        const [a, n] = m.split("-").map(Number);
        const desde = new Date(Date.UTC(a, n, 0)).toISOString().slice(0, 10), hasta = new Date(Date.UTC(a, n, 3)).toISOString().slice(0, 10);
        filas.push(...(await revisionesDe(token, sucursal.dodois_unit_id, { from: `${desde}T00:00:00`, to: `${hasta}T00:00:00` })).map((x) => traducirRevision(x, sucursal.id)));
      }
      if (filas.length) {
        const { error: e } = await crearClienteAdmin().from("inventarios_dodo").upsert(filas, { onConflict: "id" });
        if (e) return { error: e.message };
        ({ data: lista, error } = await leer(1));
        if (error) return { error: error.message };
      }
    } catch (e) {
      return { error: `Dodo IS: ${(e as Error).message}` };
    }
  }
  return { lista: lista ?? [] };
}

/**
 * Cuadre del mes de una sucursal entre su inventario de cierre del mes anterior y el del mes: los conteos salen de
 * inventarios_dodo (que guarda el cron); entradas, consumo por tipo y bajas se leen en vivo de Dodo IS para esa ventana exacta.
 */
export async function cuadreDelMes(supabase: SupabaseClient, sucursal: { id: string; dodois_unit_id: string }, mes: string): Promise<ResultadoCuadre> {
  const guardadas = await revisionesConCierres(supabase, sucursal, [mesAnterior(mes), mes]);
  if ("error" in guardadas) return { estado: "error", mensaje: guardadas.error };
  const lista = guardadas.lista;
  const inicial = cierreDelMes(lista ?? [], mesAnterior(mes)), final = cierreDelMes(lista ?? [], mes);
  if (!inicial || !final) {
    const falta = !inicial ? `el de cierre de ${mesAnterior(mes)}` : `el de cierre de ${mes}`;
    return { estado: "sin_inventario", mensaje: `No hay ${falta} en Dodo IS: un inventario terminado entre el último día del mes y el día 2.` };
  }
  const [{ data: conteos, error: e2 }, comprados] = await Promise.all([
    supabase.from("inventarios_dodo").select("id, renglones").in("id", [inicial.id, final.id]).returns<Pick<Revision, "id" | "renglones">[]>(),
    leerTodo<{ dodo_insumo_id: string }>((d, h) => supabase.from("recepciones_dodo").select("dodo_insumo_id").eq("sucursal_id", sucursal.id).order("id").range(d, h)),
  ]);
  if (e2) return { estado: "error", mensaje: e2.message };
  const de = (id: string): Conteo[] => (conteos ?? []).find((c) => c.id === id)?.renglones.map((r) => ({ id: r.id, nombre: r.nombre, unidad: r.unidad, cantidad: Number(r.cantidad) })) ?? [];
  try {
    const token = await tokenDeAcceso(crearClienteAdmin());
    const entradas = [], consumos = [], bajas: Baja[] = [];
    for (const v of partir(inicial.terminado_en, final.terminado_en)) {
      const [rec, con, mer] = await Promise.all([recepcionesDe(token, sucursal.dodois_unit_id, v), consumosDe(token, sucursal.dodois_unit_id, v), mermasDe(token, sucursal.dodois_unit_id, v)]);
      entradas.push(...rec.filter((x) => x.unitId === sucursal.dodois_unit_id && Number(x.quantity) > 0)
        .map((x) => ({ id: x.stockItemId, nombre: x.stockItemName, unidad: x.measurementUnit, cantidad: Number(x.quantity), importeSinIva: Number(x.totalPriceWithoutVat ?? 0) })));
      consumos.push(...con.filter((x) => x.unitId === sucursal.dodois_unit_id)
        .map((x) => ({ id: x.stockItemId, nombre: x.stockItemName, unidad: x.measurementUnit, tipo: x.consumptionType, cantidad: Number(x.quantity), costoSinIva: Number(x.costWithoutVat ?? x.costWithVat ?? 0) })));
      for (const x of mer.insumos) if (x.unitId === sucursal.dodois_unit_id) bajas.push({ id: x.stockItemId, nombre: x.stockItemName, unidad: x.measurementUnit, cantidad: Number(x.quantity), origen: "insumo" });
      for (const p of mer.productos) if (p.unitId === sucursal.dodois_unit_id)
        for (const s of p.stockItems ?? []) bajas.push({ id: s.id, nombre: s.name ?? "", unidad: s.measurementUnit ?? null, cantidad: Number(s.quantity), origen: "producto" });
    }
    const filas = cuadrarInventario({
      inicial: de(inicial.id), final: de(final.id), entradas, consumos, bajas,
      comprados: new Set([...comprados.map((c) => c.dodo_insumo_id.toLowerCase()), ...entradas.map((e) => e.id.toLowerCase())]),
    });
    const corregidos = [inicial, final].filter((r) => r.modificado_en && r.modificado_en > r.terminado_en).map((r) => `${r.terminado_en.slice(0, 10)} (corregido ${r.modificado_en!.slice(0, 10)})`);
    return { estado: "ok", inicial, final, filas, totales: totalesCuadre(filas), corregidos };
  } catch (e) {
    return { estado: "error", mensaje: `Dodo IS: ${(e as Error).message}` };
  }
}
