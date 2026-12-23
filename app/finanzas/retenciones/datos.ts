import type { SupabaseClient } from "@supabase/supabase-js";
import { aplicacionDeSaldo, porMes, retencionesDePagos } from "@/lib/finanzas/retenciones";
import type { Aplicacion, AplicacionSaldo, Entero } from "@/lib/finanzas/retenciones";
import { leerTodo } from "@/lib/ventas/paginar";

const COLS_FACTURA = "facturas!inner(id, serie, folio, uuid, total, tipo, estado, retencion_iva, retencion_isr, proveedores(razon_social, nombre_comercial, rfc))";

export async function cargarRetenciones(supabase: SupabaseClient, hoy: string) {
  const [aplicaciones, saldos, enteros] = await Promise.all([
    leerTodo<Aplicacion>((desde, hasta) => supabase.from("pago_aplicaciones")
      .select(`pago_id, monto, pagos!inner(fecha, anulado_en), ${COLS_FACTURA}`)
      .is("pagos.anulado_en", null).eq("facturas.tipo", "ingreso").neq("facturas.estado", "cancelada")
      .order("pago_id").order("factura_id").range(desde, hasta).returns<Aplicacion[]>()),
    leerTodo<AplicacionSaldo>((desde, hasta) => supabase.from("saldo_aplicaciones")
      .select(`id, monto, fecha, pago_id, ${COLS_FACTURA}`)
      .is("quitada_en", null).eq("facturas.tipo", "ingreso").neq("facturas.estado", "cancelada")
      .order("id").range(desde, hasta).returns<AplicacionSaldo[]>()),
    leerTodo<Entero>((desde, hasta) => supabase.from("enteros_retenciones")
      .select("id, mes, fecha, iva, isr, operacion, acuse_ruta, anulado_en, motivo_anulacion")
      .order("id").range(desde, hasta).returns<Entero[]>()),
  ]);
  return porMes(retencionesDePagos([...aplicaciones, ...saldos.map(aplicacionDeSaldo)]), enteros, hoy);
}
