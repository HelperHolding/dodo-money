"use server";

import { revalidatePath } from "next/cache";
import { hoyCalendarioMX } from "@/lib/formato";
import { leerPagoAguinaldo } from "@/lib/finanzas/aguinaldo";
import { clienteFinanzas, volver } from "../servidor";

const RUTA = "/finanzas/aguinaldo";
const BUCKET = "nomina-comprobantes";
const texto = (fd: FormData, campo: string) => String(fd.get(campo) ?? "").trim();
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Sube el comprobante y registra el pago; si la base lo rechaza, se retira el archivo. */
export async function registrarAguinaldo(fd: FormData) {
  const anioParam = texto(fd, "anio");
  const ruta = `${RUTA}?anio=${encodeURIComponent(anioParam)}`;
  const supabase = await clienteFinanzas(ruta);
  const lectura = leerPagoAguinaldo((campo) => texto(fd, campo), hoyCalendarioMX());
  if ("error" in lectura) return volver(ruta, "error", lectura.error);
  const d = lectura.datos;
  const archivo = fd.get("comprobante");
  if (!(archivo instanceof File) || !archivo.size) return volver(ruta, "error", "Adjunta el comprobante de la transferencia.");
  const extension = EXT[archivo.type];
  if (!extension) return volver(ruta, "error", "El comprobante debe ser PDF, JPG, PNG o WebP.");
  if (archivo.size > 4 * 1024 * 1024) return volver(ruta, "error", "El comprobante pesa más de 4 MB.");
  const comprobante = `aguinaldo/${d.anio}/${crypto.randomUUID()}.${extension}`;
  const { error: errorArchivo } = await supabase.storage.from(BUCKET).upload(comprobante, archivo, { contentType: archivo.type, upsert: false });
  if (errorArchivo) return volver(ruta, "error", `No se pudo subir el comprobante: ${errorArchivo.message}`);
  const { error } = await supabase.rpc("registrar_pago_nomina", { p_concepto: "aguinaldo", p_anio: d.anio, p_personal: d.personal, p_empresa: d.empresa,
    p_monto: d.monto, p_fecha: d.fecha, p_referencia: d.referencia, p_comprobante: comprobante });
  if (error) {
    await supabase.storage.from(BUCKET).remove([comprobante]);
    return volver(ruta, "error", error.message);
  }
  revalidatePath(RUTA);
  volver(ruta, "ok", "Pago de aguinaldo registrado con su comprobante.");
}

export async function anularAguinaldo(fd: FormData) {
  const ruta = `${RUTA}?anio=${encodeURIComponent(texto(fd, "anio"))}`;
  const supabase = await clienteFinanzas(ruta);
  const motivo = texto(fd, "motivo");
  if (motivo.length < 5) volver(ruta, "error", "Escribe el motivo de anulación.");
  const { error } = await supabase.rpc("anular_pago_nomina", { p_id: texto(fd, "id"), p_motivo: motivo });
  if (error) volver(ruta, "error", error.message);
  revalidatePath(RUTA);
  volver(ruta, "ok", "Pago anulado; se conserva su historial.");
}
