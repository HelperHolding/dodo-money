import type { SupabaseClient } from "@supabase/supabase-js";
import { resumenEfectivo, type SaldoCaja } from "@/lib/banca/efectivo";

export type CuentaBanca = {id:string;numero:string;rfc:string;razon_social:string;moneda:string;ultima_fecha:string|null;saldo_final:number|null;importacion_id:string|null};
export async function leerCuentasBanca(db:SupabaseClient){
  const {data,error}=await db.from("banca_saldos").select("id,numero,rfc,razon_social,moneda,ultima_fecha,saldo_final,importacion_id").order("razon_social").returns<CuentaBanca[]>();
  if(error) throw Error("No se pudieron consultar las cuentas bancarias. Revisa la disponibilidad de Banca.");
  return data??[];
}

/** Bóveda y caja chica de cada sucursal. Null si no se pudo leer: Banca sigue sirviendo sin esa sección. */
export async function leerEfectivo(db: SupabaseClient) {
  const [saldos, sucursales] = await Promise.all([
    db.from("saldos_cajas").select("sucursal_id,tipo,saldo").in("tipo", ["boveda", "caja_chica"]).returns<SaldoCaja[]>(),
    db.from("sucursales").select("id,nombre").order("nombre").returns<{ id: string; nombre: string }[]>()]);
  if (saldos.error || sucursales.error || !saldos.data || !sucursales.data) return null;
  return resumenEfectivo(saldos.data, sucursales.data);
}

/** Movimientos sin categorizar de cada cuenta. */
export async function pendientesPorCuenta(db: SupabaseClient, ids: readonly string[]) {
  const filas = await Promise.all(ids.map(async (id) => {
    const { count, error } = await db.from("banca_por_conciliar").select("id", { count: "exact", head: true }).eq("cuenta_id", id);
    // Un 404 sin cuerpo llega sin error y sin conteo: no es lo mismo que cero pendientes.
    if (error || count === null) throw Error("No se pudo consultar los movimientos sin categorizar.");
    return [id, count] as const;
  }));
  return new Map(filas);
}
