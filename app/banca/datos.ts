import type { SupabaseClient } from "@supabase/supabase-js";

export type CuentaBanca = {id:string;numero:string;rfc:string;razon_social:string;moneda:string;ultima_fecha:string|null;saldo_final:number|null;importacion_id:string|null};
export async function leerCuentasBanca(db:SupabaseClient){
  const {data,error}=await db.from("banca_saldos").select("id,numero,rfc,razon_social,moneda,ultima_fecha,saldo_final,importacion_id").order("razon_social").returns<CuentaBanca[]>();
  if(error) throw Error("No se pudieron consultar las cuentas bancarias. Revisa la disponibilidad de Banca.");
  return data??[];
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
