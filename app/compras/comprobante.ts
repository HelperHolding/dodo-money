import type { SupabaseClient } from "@supabase/supabase-js";

export const BUCKET = "facturas";
export const MAX_BYTES = 5 * 1024 * 1024;

const TIPOS: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif",
};

/** Sube un PDF o foto a `carpeta`; devuelve su ruta o el motivo por el que no se pudo. `nombre` es como se le llama al archivo. */
export async function subirArchivo(supabase: SupabaseClient, archivo: File, carpeta: string, nombre: string): Promise<{ ruta: string } | { error: string }> {
  const ext = TIPOS[archivo.type];
  if (!ext) return { error: `El ${nombre} debe ser PDF o foto (JPG, PNG o HEIC).` };
  if (archivo.size > MAX_BYTES) return { error: `El ${nombre} pesa más de 5 MB.` };
  const ruta = `${carpeta}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(ruta, archivo, { contentType: archivo.type, upsert: false });
  return error ? { error: `No se pudo subir el ${nombre}: ${error.message}` } : { ruta };
}

/**
 * ¿La base contestó que no? Solo entonces se sabe que no guardó nada y el archivo subido se puede borrar. Una falla de red o una
 * respuesta ilegible también llega como error, a veces después de guardar.
 */
export function rechazoSeguro(error: { code?: string | null }): boolean {
  const c = error.code ?? "";
  if (/^PGRST\d{3}$/.test(c)) return !/^PGRST00[0-3]$/.test(c);
  // Un SQLSTATE lleva algún dígito (EPIPE no). Las clases 08 y 57 y el 40003 son conexión cortada o tiempo agotado.
  return /^(?=.*\d)[0-9A-Z]{5}$/.test(c) && !/^(08|57|40003)/.test(c);
}

/** Aviso cuando no se sabe si quedó guardado. Solo sirve donde el reintento reenvía la misma `solicitud`. */
export const sinConfirmar = (que: string) =>
  `No se pudo confirmar si ${que} quedó registrado. Revisa Pagos realizados. Si vuelves a intentarlo desde esta misma pantalla no se duplicará.`;
