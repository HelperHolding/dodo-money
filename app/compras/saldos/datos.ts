import type { SupabaseClient } from "@supabase/supabase-js";
import { leerTodo } from "@/lib/ventas/paginar";
import type { SaldoFavor } from "@/lib/compras/saldos";

export type AplicacionHecha = {
  id: string; monto: number; fecha: string; creado_en: string; quitada_en: string | null; motivo_quitar: string | null; pago_id: string | null; saldo_id: string | null;
  factura: { id: string; serie: string | null; folio: string | null; uuid: string | null }; creador: string | null; quitador: string | null;
};
type Fila = Omit<AplicacionHecha, "creador" | "quitador"> & { creador: { nombre: string } | null; quitador: { nombre: string } | null };

/** Saldos a favor vigentes del proveedor (y de una razón social) o, sin proveedor, los que tienen disponible en esa razón social; `null` si no se pudieron leer, que no es lo mismo que cero. */
export async function leerSaldos(db: SupabaseClient, filtro: { proveedor: string; rfc?: string } | { proveedor?: undefined; rfc: string }): Promise<SaldoFavor[] | null> {
  try {
    const filas = await leerTodo<SaldoFavor>((d, h) => {
      const q = db.from("saldos_favor").select("origen,id,proveedor_id,rfc,fecha,original,aplicado,disponible,orden_id,motivo,referencia,anticipo");
      const suyos = filtro.proveedor === undefined ? q.gt("disponible", 0) : q.eq("proveedor_id", filtro.proveedor);
      return (filtro.rfc ? suyos.eq("rfc", filtro.rfc) : suyos).order("fecha").order("id").range(d, h).returns<SaldoFavor[]>();
    });
    return filas.map((s) => ({ ...s, original: Number(s.original), aplicado: Number(s.aplicado), disponible: Number(s.disponible) }));
  } catch (e) {
    console.error("Saldo a favor", e);
    return null;
  }
}

/** Aplicaciones de saldo (vigentes y quitadas) de una factura, de un pago o de saldos reconocidos; `null` si no se pudieron leer. */
export async function leerAplicaciones(db: SupabaseClient, por: { factura: string } | { pago: string } | { reconocidos: string[] }): Promise<AplicacionHecha[] | null> {
  if ("reconocidos" in por && !por.reconocidos.length) return [];
  try {
    const filas = await leerTodo<Fila>((d, h) => {
      const q = db.from("saldo_aplicaciones")
        .select("id,monto,fecha,creado_en,quitada_en,motivo_quitar,pago_id,saldo_id,factura:facturas(id,serie,folio,uuid),creador:perfiles!creado_por(nombre),quitador:perfiles!quitada_por(nombre)");
      return ("factura" in por ? q.eq("factura_id", por.factura) : "pago" in por ? q.eq("pago_id", por.pago) : q.in("saldo_id", por.reconocidos))
        .order("creado_en").order("id").range(d, h).returns<Fila[]>();
    });
    return filas.map((a) => ({ ...a, monto: Number(a.monto), creador: a.creador?.nombre ?? null, quitador: a.quitador?.nombre ?? null }));
  } catch (e) {
    console.error("Saldo a favor aplicado", e);
    return null;
  }
}
