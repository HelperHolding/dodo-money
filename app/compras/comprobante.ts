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
