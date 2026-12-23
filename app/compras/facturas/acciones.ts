"use server";

import { revalidatePath } from "next/cache";
import { obtenerPerfil } from "@/lib/contexto";
import { leerCfdi } from "@/lib/compras/cfdi";
import { archivoYaSubido, avisoGastosSinCfdi, baseArchivo, rutaArchivoFactura } from "@/lib/compras/facturas";
import { hoyCalendarioMX, pesos } from "@/lib/formato";
import { leerGastoManual, type GastoManual } from "@/lib/compras/gastoManual";
import { avisoFeriado, leerDiasPago } from "@/lib/compras/diasPago";
import { CUENTAS_GASTO, CUENTAS_MEMO } from "@/lib/finanzas/cuentas";
import { leerPeriodoMeses } from "@/lib/finanzas/cubre";
import { REGIMENES } from "@/lib/compras/proveedores";
import {leerRazonesSociales} from "@/lib/compras/razonesSociales";
import { leerEmpresa } from "@/lib/compras/empresa";
import { puedeEditarCompras, SOLO_CONSULTA } from "@/lib/roles";
import { avisoDeError, buscarUuidRepetido } from "@/lib/compras/uuidCfdi";
import { clienteAdmin, volver } from "../servidor";

const BUCKET = "facturas";
const MAX_BYTES = 5 * 1024 * 1024;
const texto = (fd: FormData, campo: string) => String(fd.get(campo) ?? "").trim();

export async function guardarEmpresa(fd: FormData) {
  const ruta = "/compras/facturas/empresa";
  const supabase = await clienteAdmin(ruta);
  const r = leerEmpresa((c) => texto(fd, c), REGIMENES);
  if ("error" in r) volver(ruta, "error", r.error);
  const { datos } = r as Exclude<typeof r, { error: string }>;
  const d = leerDiasPago(fd.getAll("dias_pago").map(String));
  if ("error" in d) volver(ruta, "error", d.error);
  const { dias } = d as { dias: number[] };
  const { error } = await supabase.from("empresa").upsert({ id: true, ...datos, dias_pago: dias });
  if (error) volver(ruta, "error", error.message);
  revalidatePath("/compras", "layout");
  volver("/compras/facturas", "ok", "Datos de la empresa guardados.");
}

export type ResultadoSubida = { resultados: { archivo: string; ok: boolean; texto: string; id?: string; liga?: string }[] };

/**
 * Cada XML se valida antes de subir nada (para no dejar archivos huérfanos): que sea CFDI, que no esté registrado
 * y que sea para la empresa. Después se suben XML y PDF (mismo nombre) y se registra en la base, que vuelve a validar.
 */
export async function subirFacturas(_previo: ResultadoSubida | null, fd: FormData): Promise<ResultadoSubida> {
  const { supabase, perfil } = await obtenerPerfil();
  if (!puedeEditarCompras(perfil.rol)) return { resultados: [{ archivo: "", ok: false, texto: SOLO_CONSULTA }] };
  const archivos = fd.getAll("archivos").filter((a): a is File => a instanceof File && a.size > 0);
  const xmls = archivos.filter((a) => a.name.toLowerCase().endsWith(".xml"));
  const pdfs = new Map(archivos.filter((a) => a.name.toLowerCase().endsWith(".pdf")).map((a) => [baseArchivo(a.name), a]));
  if (!xmls.length) return { resultados: [{ archivo: "", ok: false, texto: "Elige al menos un XML de factura." }] };
  const altaProveedor = fd.get("alta_proveedor") === "si";

  const empresas = await leerRazonesSociales(supabase);

  const resultados: ResultadoSubida["resultados"] = [];
  const vistos = new Set<string>();
  for (const xml of xmls) {
    if (xml.size > MAX_BYTES) { resultados.push({ archivo: xml.name, ok: false, texto: "Pesa más de 5 MB." }); continue; }
    const leido = leerCfdi(await xml.text());
    if ("error" in leido) { resultados.push({ archivo: xml.name, ok: false, texto: leido.error }); continue; }
    const cfdi = leido.cfdi;
    if (vistos.has(cfdi.uuid)) { resultados.push({ archivo: xml.name, ok: false, texto: "Viene dos veces en esta subida." }); continue; }
    vistos.add(cfdi.uuid);
    if (!empresas.some(e=>e.activa&&e.rfc===cfdi.rfc_receptor)) {
      resultados.push({ archivo: xml.name, ok: false, texto: `El RFC receptor ${cfdi.rfc_receptor} no está dado de alta como razón social activa del grupo.` });
      continue;
    }
    // HD-19: el UUID no puede estar ya en otra factura (XML o captura manual) ni en un gasto de caja chica.
    const repetido = await buscarUuidRepetido(supabase, cfdi.uuid);
    if (repetido) { resultados.push({ archivo: xml.name, ok: false, texto: repetido.texto, liga: repetido.liga ?? undefined }); continue; }
    if (!altaProveedor) {
      const { data: prov } = await supabase.from("proveedores").select("id").eq("rfc", cfdi.rfc_emisor).maybeSingle<{ id: string }>();
      if (!prov) { resultados.push({ archivo: xml.name, ok: false, texto: `El proveedor con RFC ${cfdi.rfc_emisor} no está en la cartera.` }); continue; }
    }

    // Ruta única por folio fiscal: si quedó de un intento que no se registró, se reutiliza.
    const rutaXml = rutaArchivoFactura(cfdi.uuid, "xml");
    const { error: errorXml } = await supabase.storage.from(BUCKET).upload(rutaXml, xml, { contentType: "application/xml", upsert: false });
    if (errorXml && !archivoYaSubido(errorXml.message)) { resultados.push({ archivo: xml.name, ok: false, texto: `No se pudo subir el XML: ${errorXml.message}` }); continue; }
    const pdf = pdfs.get(baseArchivo(xml.name));
    let pdfRuta: string | null = null;
    let avisoPdf = "";
    if (pdf && pdf.size > MAX_BYTES) avisoPdf = " El PDF pesa más de 5 MB y no se guardó.";
    else if (pdf) {
      const rutaPdf = rutaArchivoFactura(cfdi.uuid, "pdf");
      const { error: errorPdf } = await supabase.storage.from(BUCKET).upload(rutaPdf, pdf, { contentType: "application/pdf", upsert: false });
      if (!errorPdf || archivoYaSubido(errorPdf.message)) pdfRuta = rutaPdf;
      else avisoPdf = ` El PDF no se pudo guardar: ${errorPdf.message}`;
    }
    const { data: id, error } = await supabase.rpc("registrar_factura", { p_cfdi: cfdi, p_alta_proveedor: altaProveedor, p_xml: rutaXml, p_pdf: pdfRuta });
    if (error) { const aviso = avisoDeError(error); resultados.push({ archivo: xml.name, ok: false, texto: aviso.texto, liga: aviso.liga ?? undefined }); continue; }
    const nombre = cfdi.tipo === "egreso" ? "Nota de crédito" : "Factura";
    // Si el proveedor tiene gastos sin CFDI abiertos, se recuerda sustituirlos (si no, el gasto se cuenta doble).
    let avisoSinCfdi = "";
    if (cfdi.tipo === "ingreso") {
      const { data: nueva } = await supabase.from("facturas").select("proveedor_id").eq("id", id as string).maybeSingle<{ proveedor_id: string }>();
      const { count } = nueva
        ? await supabase.from("facturas").select("id", { count: "exact", head: true }).eq("proveedor_id", nueva.proveedor_id).eq("rfc_receptor",cfdi.rfc_receptor).eq("origen", "manual").neq("estado", "cancelada")
        : { count: 0 };
      avisoSinCfdi = avisoGastosSinCfdi(count ?? 0);
    }
    const avisoVarias = cfdi.uuids_relacionados.length > 1
      ? ` Corrige ${cfdi.uuids_relacionados.length} facturas: se restó completa de la primera; revisa los saldos.` : "";
    resultados.push({ archivo: xml.name, ok: true, texto: `${nombre} ${cfdi.serie ?? ""}${cfdi.folio ?? ""} de ${cfdi.nombre_emisor} registrada${pdfRuta ? " con PDF" : ""}.${avisoVarias}${avisoPdf}${avisoSinCfdi}`, id: id as string });
  }
  revalidatePath("/compras", "layout");
  return { resultados };
}

const rutaFactura = (id: string) => `/compras/facturas/${id}`;

async function llamarFactura(fd: FormData, funcion: string, argumentos: Record<string, unknown>, mensaje: string) {
  const id = texto(fd, "id");
  const supabase = await clienteAdmin(rutaFactura(id));
  const { error } = await supabase.rpc(funcion, argumentos);
  if (error) { const aviso = avisoDeError(error); volver(rutaFactura(id), "error", aviso.texto, aviso.liga); }
  revalidatePath("/compras", "layout");
  if (funcion === "cancelar_factura") { revalidatePath("/finanzas", "layout"); revalidatePath("/recepciones"); revalidatePath("/", "page"); }
  if (funcion === "programar_recepcion_factura") revalidatePath("/recepciones");
  volver(rutaFactura(id), "ok", mensaje);
}

export async function ligarOrdenes(fd: FormData) {
  const ordenes = fd.getAll("ordenes").map(String).filter(Boolean);
  await llamarFactura(fd, "ligar_factura_ordenes", { p_factura: texto(fd, "id"), p_ordenes: ordenes },
    ordenes.length ? "Factura ligada a sus órdenes." : "La factura quedó sin orden.");
}
export async function asignarDestino(fd: FormData) {
  const s = texto(fd, "sucursal_id");
  await llamarFactura(fd, "asignar_destino_factura", { p_factura: texto(fd, "id"), p_sucursal: s === "oficina" || !s ? null : s }, "Destino guardado.");
}
export async function guardarUuidManualFactura(fd:FormData) {
 const id=texto(fd,'id');
 const supabase=await clienteAdmin(rutaFactura(id));
 // HD-19: avisa con liga si otro registro ya tiene el UUID; la propia factura no cuenta.
 const repetido=await buscarUuidRepetido(supabase,texto(fd,'uuid_manual'),id);
 if(repetido)volver(rutaFactura(id),'error',repetido.texto,repetido.liga);
 await llamarFactura(fd,'guardar_uuid_manual_factura',{p_solicitud:texto(fd,'solicitud'),p_factura:texto(fd,'id'),p_anterior:texto(fd,'uuid_anterior')||null,p_uuid:texto(fd,'uuid_manual'),p_motivo:texto(fd,'motivo')},'UUID manual guardado. El XML sigue pendiente.');
}
export async function asignarCuentaFactura(fd: FormData) {
  await llamarFactura(fd, "asignar_cuenta_factura", { p_factura: texto(fd, "id"), p_cuenta: texto(fd, "cuenta_pl") }, "Cuenta del P&L guardada.");
}
export async function cambiarPeriodoFactura(fd: FormData) {
  const id = texto(fd, "id");
  const r = leerPeriodoMeses(texto(fd, "cubre_desde"), texto(fd, "cubre_hasta"));
  if ("error" in r) volver(rutaFactura(id), "error", r.error);
  const { periodo } = r as { periodo: { desde: string; hasta: string } | null };
  if (!periodo) volver(rutaFactura(id), "error", "Elige de qué mes a qué mes cubre.");
  await llamarFactura(fd, "cambiar_periodo_factura", { p_factura: id, p_desde: periodo!.desde, p_hasta: periodo!.hasta },
    "Periodo guardado: el P&L reparte la factura en esos meses.");
}
export async function marcarRevisada(fd: FormData) {
  await llamarFactura(fd, "marcar_factura_revisada", { p_id: texto(fd, "id"), p_nota: texto(fd, "nota") }, "Factura marcada como revisada.");
}
export async function cambiarVencimientoFactura(fd: FormData) {
  await llamarFactura(fd, "cambiar_vencimiento", { p_id: texto(fd, "id"), p_fecha: texto(fd, "vence_el") || null }, "Vencimiento actualizado.");
}
export async function cancelarFacturaAccion(fd: FormData) {
  await llamarFactura(fd, "cancelar_factura", { p_id: texto(fd, "id"), p_motivo: texto(fd, "motivo") }, "Factura cancelada.");
}

export async function programarPagoFactura(fd: FormData) {
  const feriado = texto(fd, "pago_programado_el") ? avisoFeriado(texto(fd, "pago_programado_el"), hoyCalendarioMX()) : null;
  if (feriado) volver(rutaFactura(texto(fd, "id")), "error", feriado);
  await llamarFactura(fd, "programar_pago_detalle", { p_factura: texto(fd, "id"), p_fecha: texto(fd, "pago_programado_el") || null, p_forma: texto(fd,"pago_programado_forma") || null },
    texto(fd, "pago_programado_el") ? "Pago programado." : "Se quitó la fecha programada.");
}

const MAX_ADJUNTO = 4 * 1024 * 1024;
const EXTENSION: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif" };

/** Gasto sin CFDI (prefactura, recibo): se guarda como factura "Sin CFDI" con sus renglones y su adjunto. */
export async function registrarGastoManual(fd: FormData) {
  const ruta = "/compras/facturas/nueva";
  const supabase = await clienteAdmin(ruta);
  const r = leerGastoManual((c) => String(fd.get(c) ?? ""), (c) => fd.getAll(c).map(String), [...CUENTAS_GASTO, ...CUENTAS_MEMO], hoyCalendarioMX());
  if ("error" in r) volver(ruta, "error", r.error);
  const { datos } = r as { datos: GastoManual };
  const c = leerPeriodoMeses(texto(fd, "cubre_desde"), texto(fd, "cubre_hasta"));
  if ("error" in c) volver(ruta, "error", c.error);
  const { periodo } = c as { periodo: { desde: string; hasta: string } | null };
  let adjunto: string | null = null;
  const archivo = fd.get("adjunto");
  if (archivo instanceof File && archivo.size > 0) {
    if (archivo.size > MAX_ADJUNTO) volver(ruta, "error", "El adjunto pesa más de 4 MB.");
    const ext = EXTENSION[archivo.type];
    if (!ext) volver(ruta, "error", "El adjunto debe ser PDF o foto.");
    adjunto = `manual/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET).upload(adjunto, archivo, { contentType: archivo.type, upsert: false });
    if (error) volver(ruta, "error", `No se pudo subir el adjunto: ${error.message}`);
  }
  const { data: id, error } = await supabase.rpc("registrar_gasto_manual", { p: { ...datos, adjunto, rfc_receptor:texto(fd,"rfc_receptor") } });
  if (error) volver(ruta, "error", error.message);
  // La base ya le puso el periodo de la regla del proveedor; se guarda el del formulario (el admin pudo cambiarlo).
  let aviso = "";
  if (periodo) {
    const { error: errorPeriodo } = await supabase.rpc("cambiar_periodo_factura", { p_factura: id, p_desde: periodo.desde, p_hasta: periodo.hasta });
    if (errorPeriodo) aviso = ` El periodo no se guardó (${errorPeriodo.message}); corrígelo aquí.`;
  }
  // Capturado desde un compromiso fijo: se liga a su fecha para que deje de contarse como previsto.
  const compromiso = texto(fd, "compromiso_id");
  if (compromiso) {
    const { error: errorLiga } = await supabase.rpc("ligar_factura_compromiso", { p_compromiso: compromiso, p_vence: texto(fd, "compromiso_vence"), p_revision: Number(texto(fd, "compromiso_revision") || 0), p_factura: id });
    aviso += errorLiga ? ` No se ligó al compromiso (${errorLiga.message}); lígalo desde Compromisos fijos.` : " Quedó ligado al compromiso.";
  }
  revalidatePath("/compras", "layout");
  volver(`/compras/facturas/${id}`, "ok", `Gasto sin CFDI registrado.${aviso} Cuando llegue el CFDI, súbelo y elige qué gasto sustituye.`);
}

export async function guardarCuentasConceptos(fd: FormData) {
  const ids = fd.getAll("concepto_id").map(String), cuentas = fd.getAll("concepto_cuenta").map(String);
  await llamarFactura(fd, "asignar_cuentas_conceptos",
    { p_factura: texto(fd, "id"), p_cuentas: ids.map((id, i) => ({ id: Number(id), cuenta: cuentas[i] ?? "" })) }, "Cuentas guardadas.");
}

/** El CFDI sustituye al gasto sin CFDI elegido: sus pagos pasan al CFDI; avisa si los totales difieren por más de $1. */
export async function sustituirGastoManual(fd: FormData) {
  const id = texto(fd, "id"), manual = texto(fd, "manual_id");
  const supabase = await clienteAdmin(rutaFactura(id));
  if (!manual) volver(rutaFactura(id), "error", "Elige el gasto sin CFDI que sustituye.");
  const { data: totales } = await supabase.from("facturas").select("id, total").in("id", [id, manual]).returns<{ id: string; total: number }[]>();
  const { data: resultado, error } = await supabase.rpc("sustituir_factura_manual", { p_cfdi: id, p_manual: manual });
  if (error) volver(rutaFactura(id), "error", error.message);
  const t = new Map((totales ?? []).map((x) => [x.id, Number(x.total)]));
  const diferencia = Math.abs((t.get(id) ?? 0) - (t.get(manual) ?? 0));
  revalidatePath("/compras", "layout");
  volver(rutaFactura(id), "ok", `Sustituyó al gasto sin CFDI; sus pagos pasaron a esta factura.`
    + `${diferencia > 1 ? ` Ojo: los totales difieren por ${pesos(diferencia)}.` : ""}`
    + `${resultado?.sucursal_cambio ? " Se dejó la sucursal que elegiste en el gasto sin CFDI." : ""}`
    + `${resultado?.faltan_cuentas ? " Revisa la cuenta de cada concepto (el gasto tenía varias o renglones sin cuenta)." : ""}`);
}

export async function programarRecepcionFactura(fd: FormData) {
  await llamarFactura(fd, "programar_recepcion_factura", {p_factura:texto(fd,"id"),p_fecha:texto(fd,"recepcion_programada_el")||null},
    texto(fd,"recepcion_programada_el")?"Recepción programada.":"Se quitó la recepción programada.");
}

export async function agregarNotaFactura(fd: FormData) {
 const id=texto(fd,"id"),supabase=await clienteAdmin(rutaFactura(id));
 const {error}=await supabase.rpc("agregar_compra_nota",{p_solicitud:texto(fd,"solicitud"),p_tipo:"factura",p_id:id,p_texto:texto(fd,"nota")});
 if(error)volver(rutaFactura(id),"error",error.message);
 revalidatePath("/compras","layout");
 volver(rutaFactura(id),"ok","Nota interna guardada.");
}

export async function recibirFacturaDirecta(fd:FormData){
 const id=texto(fd,"id"),db=await clienteAdmin(`/compras/facturas/${id}`);
 const renglones=fd.getAll("concepto").map(c=>({id:Number(c),cantidad:Number(texto(fd,`cantidad_${c}`).replace(/[,\s]/g,""))})).filter(c=>c.cantidad!==0);
 if(!renglones.length||renglones.some(c=>!Number.isFinite(c.cantidad)||c.cantidad<=0))volver(`/compras/facturas/${id}`,"error","Indica cantidades recibidas válidas.");
 const {error}=await db.rpc("recibir_factura_directa",{p_id:texto(fd,"solicitud"),p_factura:id,p_fecha:texto(fd,"fecha"),p_motivo:texto(fd,"motivo"),p_renglones:renglones});
 if(error)volver(`/compras/facturas/${id}`,"error",error.message);
 revalidatePath("/compras","layout");volver(`/compras/facturas/${id}`,"ok","Recepción registrada sin orden de compra.");
}
export async function anularRecepcionFactura(fd:FormData){
 const id=texto(fd,"id"),db=await clienteAdmin(`/compras/facturas/${id}`);
 const {error}=await db.rpc("anular_recepcion_factura",{p_id:texto(fd,"recepcion_id"),p_motivo:texto(fd,"motivo")});
 if(error)volver(`/compras/facturas/${id}`,"error",error.message);
 revalidatePath("/compras","layout");volver(`/compras/facturas/${id}`,"ok","Recepción anulada; cantidades liberadas.");
}
