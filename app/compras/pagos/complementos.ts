import type { SupabaseClient } from "@supabase/supabase-js";
import { leerComplementoPago } from "@/lib/compras/cfdi";
import { archivoYaSubido, nombreFactura } from "@/lib/compras/facturas";
import { pesos } from "@/lib/formato";
import { BUCKET, MAX_BYTES, rechazoSeguro, subirArchivo } from "../comprobante";

export type ResultadoComplemento = { archivo: string; ok: boolean; texto: string };
/** Vercel corta el envío en 4.5 MB; el PDF va junto con el XML. */
const MAX_PDF = 4 * 1024 * 1024;

export async function subirPdfComplemento(supabase: SupabaseClient, pdf: File, uuid: string) {
  if (pdf.type !== "application/pdf") return { error: "El PDF del complemento debe ser un archivo PDF." };
  if (pdf.size > MAX_PDF) return { error: "El PDF pesa más de 4 MB." };
  return subirArchivo(supabase, pdf, `complementos/${uuid}`, "PDF");
}

/** Lee, revisa y registra un complemento. Con `factura` solo lo acepta si la ampara; si no, no guarda nada. */
export async function guardarComplemento(supabase: SupabaseClient, empresas: { rfc: string; activa: boolean }[], xml: File, extra: { factura?: string; pdf?: File } = {}): Promise<ResultadoComplemento> {
  const no = (texto: string): ResultadoComplemento => ({ archivo: xml.name, ok: false, texto });
  if (xml.size > MAX_BYTES) return no("Pesa más de 5 MB.");
  const leido = leerComplementoPago(await xml.text());
  if ("error" in leido) return no(leido.error);
  const c = leido.complemento;
  if (!empresas.some((e) => e.activa && e.rfc === c.rfc_receptor)) return no(`El RFC receptor ${c.rfc_receptor} no está registrado como razón social activa del grupo.`);
  if (extra.factura && !c.documentos.some((d) => d.uuid === extra.factura!.toUpperCase())) {
    const { data } = await supabase.from("facturas").select("serie, folio, uuid").in("uuid", c.documentos.map((d) => d.uuid)).returns<{ serie: string | null; folio: string | null; uuid: string | null }[]>();
    const cuales = data?.length ? ` Ampara ${data.map(nombreFactura).join(", ")}: súbelo ahí.` : " Las facturas que ampara no están registradas.";
    return no(`Este complemento no es de esta factura; no se guardó.${cuales}`);
  }
  const { data: previo } = await supabase.from("complementos_pago").select("id").eq("uuid", c.uuid).maybeSingle();
  if (previo) return no("Este complemento ya se registró.");
  let pdfRuta: string | null = null;
  if (extra.pdf) {
    const subido = await subirPdfComplemento(supabase, extra.pdf, c.uuid);
    if ("error" in subido) return no(`${subido.error} No se guardó el complemento.`);
    pdfRuta = subido.ruta;
  }
  const quitarPdf = async () => { if (pdfRuta) await supabase.storage.from(BUCKET).remove([pdfRuta]); };
  const ruta = `complementos/${c.uuid}.xml`;
  const { error: errorXml } = await supabase.storage.from(BUCKET).upload(ruta, xml, { contentType: "application/xml", upsert: false });
  if (errorXml && !archivoYaSubido(errorXml.message)) { await quitarPdf(); return no(`No se pudo subir el XML: ${errorXml.message}`); }
  const { error } = await supabase.rpc("registrar_complemento", { p_complemento: { ...c, ...(pdfRuta ? { pdf_ruta: pdfRuta } : {}) }, p_xml: ruta });
  if (error) { if (rechazoSeguro(error)) await quitarPdf(); return no(error.message); }
  return { archivo: xml.name, ok: true, texto: `Complemento de ${c.nombre_emisor || c.rfc_emisor} por ${pesos(c.monto)}: cubre ${c.documentos.length} ${c.documentos.length === 1 ? "factura" : "facturas"}.` };
}
