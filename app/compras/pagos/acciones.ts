"use server";
import {leerRazonesSociales} from "@/lib/compras/razonesSociales";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { obtenerPerfil } from "@/lib/contexto";
import { leerComplementoPago } from "@/lib/compras/cfdi";
import { archivoYaSubido, nombreFactura } from "@/lib/compras/facturas";
import { abonosDelPago, faltaParaBanco, formaParaResto, leerMonto, programacionTrasAbono, revisarPago } from "@/lib/compras/pagos";
import { hoyCalendarioMX } from "@/lib/formato";
import { puedeEditarCompras, SOLO_CONSULTA } from "@/lib/roles";
import { avisoFeriado, textoDia } from "@/lib/compras/diasPago";
import { clienteAdmin, volver } from "../servidor";

const BUCKET = "facturas";
const MAX_BYTES = 5 * 1024 * 1024;

export type ResultadoComplementos = { resultados: { archivo: string; ok: boolean; texto: string }[] };

export async function subirComplementos(_previo: ResultadoComplementos | null, fd: FormData): Promise<ResultadoComplementos> {
  const { supabase, perfil } = await obtenerPerfil();
  if (!puedeEditarCompras(perfil.rol)) return { resultados: [{ archivo: "", ok: false, texto: SOLO_CONSULTA }] };
  const xmls = fd.getAll("archivos").filter((a): a is File => a instanceof File && a.size > 0 && a.name.toLowerCase().endsWith(".xml"));
  if (!xmls.length) return { resultados: [{ archivo: "", ok: false, texto: "Elige al menos un XML de complemento de pago." }] };
  const empresas=await leerRazonesSociales(supabase);

  const resultados: ResultadoComplementos["resultados"] = [];
  for (const xml of xmls) {
    if (xml.size > MAX_BYTES) { resultados.push({ archivo: xml.name, ok: false, texto: "Pesa más de 5 MB." }); continue; }
    const leido = leerComplementoPago(await xml.text());
    if ("error" in leido) { resultados.push({ archivo: xml.name, ok: false, texto: leido.error }); continue; }
    const c = leido.complemento;
    if (!empresas.some(e=>e.activa&&e.rfc===c.rfc_receptor)) { resultados.push({ archivo: xml.name, ok: false, texto: `El RFC receptor ${c.rfc_receptor} no está registrado como razón social activa del grupo.` }); continue; }
    const { data: previo } = await supabase.from("complementos_pago").select("id").eq("uuid", c.uuid).maybeSingle();
    if (previo) { resultados.push({ archivo: xml.name, ok: false, texto: "Este complemento ya se registró." }); continue; }
    const ruta = `complementos/${c.uuid}.xml`;
    const { error: errorXml } = await supabase.storage.from(BUCKET).upload(ruta, xml, { contentType: "application/xml", upsert: false });
    if (errorXml && !archivoYaSubido(errorXml.message)) { resultados.push({ archivo: xml.name, ok: false, texto: `No se pudo subir el XML: ${errorXml.message}` }); continue; }
    const { error } = await supabase.rpc("registrar_complemento", { p_complemento: c, p_xml: ruta });
    if (error) { resultados.push({ archivo: xml.name, ok: false, texto: error.message }); continue; }
    resultados.push({ archivo: xml.name, ok: true, texto: `Complemento de ${c.nombre_emisor || c.rfc_emisor} por ${c.monto.toLocaleString("es-MX", { style: "currency", currency: "MXN" })}: cubre ${c.documentos.length} ${c.documentos.length === 1 ? "factura" : "facturas"}.` });
  }
  revalidatePath("/compras", "layout");
  return { resultados };
}

const COMPROBANTE: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif",
};

/**
 * `pide`: la base encontró un pago igual creado desde Banca (`error`) y hay que confirmar que este es otro; `nota` dice qué le
 * falta a la explicación. `para` repite la huella de los datos enviados: la confirmación vale solo para ellos.
 */
export type EstadoPago = { error: string; nota?: string; pide: "otro_pago"; para: string } | null;

/**
 * Las aplicaciones llegan como campos `aplicar_<factura_id>`; se revisan aquí y otra vez en la base.
 * La confirmación «Es otro pago» se responde sin redirigir: así el formulario conserva montos, referencia y comprobante.
 */
export async function registrarPago(previo: EstadoPago, fd: FormData): Promise<EstadoPago> {
  const proveedor = String(fd.get("proveedor_id") ?? "");
  const contexto = (clave: string, campo: string) => { const v = String(fd.get(campo) ?? ""); return v ? `&${clave}=${encodeURIComponent(v)}` : ""; };
  const ruta = `/compras/pagos/nuevo?proveedor=${encodeURIComponent(proveedor)}&empresa=${encodeURIComponent(String(fd.get("empresa") ?? ""))}${contexto("factura", "ctx_factura")}${contexto("reserva", "ctx_reserva")}`;
  const supabase = await clienteAdmin(ruta);
  const monto = leerMonto(String(fd.get("monto") ?? "")) ?? 0;
  const aplicaciones = [...fd.entries()]
    .filter(([k]) => k.startsWith("aplicar_"))
    .map(([k, v]) => ({ factura_id: k.slice(8), monto: leerMonto(String(v)) ?? 0 }))
    .filter((a) => a.monto > 0);
  const { data: saldos } = await supabase.from("facturas_saldo").select("id, saldo, pago_programado_el, pago_programado_forma").in("id", aplicaciones.map((a) => a.factura_id).concat("00000000-0000-0000-0000-000000000000"))
    .returns<{ id: string; saldo: number; pago_programado_el: string | null; pago_programado_forma: string | null }[]>();
  const saldoDe = new Map((saldos ?? []).map((s) => [s.id, Number(s.saldo)]));
  const problema = revisarPago(monto, aplicaciones, saldoDe);
  if (problema) volver(ruta, "error", problema);
  const resto = String(fd.get("liquidar_resto") ?? "");
  if (resto && !(/^\d{4}-\d{2}-\d{2}$/.test(resto) && resto >= hoyCalendarioMX())) volver(ruta, "error", "La fecha para liquidar el resto debe ser hoy o después.");
  const feriadoResto = resto ? avisoFeriado(resto, hoyCalendarioMX()) : null;
  if (feriadoResto) volver(ruta, "error", `Para liquidar el resto: ${feriadoResto}`);

  const otroPago = fd.get("otro_pago") === "si", notaOtroPago = String(fd.get("nota_otro_pago") ?? "").trim();
  const para = String(fd.get("huella") ?? "");
  if (otroPago && (notaOtroPago.length < 5 || notaOtroPago.length > 500)) return {
    error: previo?.para === para ? previo.error : "Banca ya registró un pago igual a este proveedor.",
    nota: "Explica por qué es otro pago (5 a 500 caracteres).", pide: "otro_pago", para,
  };

  const archivo = fd.get("comprobante");
  const comprobante = archivo instanceof File && archivo.size > 0 ? archivo : null;
  if (["boveda_acumulado","ventas"].includes(String(fd.get("origen"))) || fd.get("historico")==="on") {
    const nota = String(fd.get("nota_boveda") ?? "").trim();
    if (nota.length < 5 || nota.length > 1000) volver(ruta, "error", "Especifica el motivo del uso del efectivo (5 a 1000 caracteres).");
    if (!comprobante) volver(ruta, "error", "Adjunta el ticket o comprobante del pago.");
  }
  const falta = faltaParaBanco({ origen: String(fd.get("origen") ?? ""), historico: fd.get("historico") === "on", referencia: String(fd.get("referencia") ?? ""), comprobante: !!comprobante });
  if (falta) volver(ruta, "error", falta);
  let rutaComprobante: string | null = null;
  if (comprobante) {
    const ext = COMPROBANTE[comprobante.type];
    if (!ext) volver(ruta, "error", "El comprobante debe ser PDF o foto (JPG, PNG o HEIC).");
    if (comprobante.size > 5 * 1024 * 1024) volver(ruta, "error", "El comprobante pesa más de 5 MB.");
    rutaComprobante = `pagos/${crypto.randomUUID()}.${ext}`;
    const { error: errorArchivo } = await supabase.storage.from(BUCKET).upload(rutaComprobante, comprobante, { contentType: comprobante.type, upsert: false });
    if (errorArchivo) volver(ruta, "error", `No se pudo subir el comprobante: ${errorArchivo.message}`);
  }

  const { data: id, error } = await supabase.rpc("registrar_pago_simple", {p_datos:{
    historico:fd.get("historico")==="on",confirmado:String(fd.get("confirmado")??""),sucursal_historica:String(fd.get("sucursal_historica")??""),
    turno:String(fd.get("turno_ventas")??""),sucursal:String(fd.get("sucursal_boveda")??""),nota:String(fd.get("nota_boveda")??"").trim(),
    solicitud:String(fd.get("solicitud")??""),proveedor,fecha:String(fd.get("fecha")??""),monto,origen:String(fd.get("origen")??""),
    cuenta:"",reserva:String(fd.get("reserva")??"")||null,
    referencia:String(fd.get("referencia")??""),comprobante:rutaComprobante,aplicaciones,
    motivo:String(fd.get("motivo_fuera_de_dia")??fd.get("nota_boveda")??"").trim()||null,
    ...(otroPago ? { otro_pago: true, nota_otro_pago: notaOtroPago } : {}),
  }});
  if (error) {
    if (rutaComprobante) await supabase.storage.from(BUCKET).remove([rutaComprobante]);
    if (error.hint === "otro_pago") return { error: error.message, pide: "otro_pago", para };
    volver(ruta, "error", error.message);
  }

  // Lo que queda de un abono: se programa en la fecha elegida o se libera la programación que era para este pago.
  const fallos: { id: string; mensaje: string }[] = [];
  for (const facturaId of abonosDelPago(aplicaciones, saldoDe)) {
    const actual = (saldos ?? []).find((s) => s.id === facturaId);
    const plan = programacionTrasAbono(actual?.pago_programado_el ?? null, String(fd.get("fecha") ?? ""), resto);
    if (!plan) continue;
    const { error: errorPlan } = await supabase.rpc("programar_pago_detalle", {
      p_factura: facturaId, p_fecha: plan.fecha,
      p_forma: plan.fecha ? formaParaResto(actual?.pago_programado_forma ?? null, String(fd.get("origen") ?? "")) : null,
    });
    if (errorPlan) fallos.push({ id: facturaId, mensaje: errorPlan.message });
  }
  revalidatePath("/compras", "layout");
  revalidatePath("/", "layout");
  let aviso = "Pago registrado.";
  if (fallos.length) {
    const { data: folios } = await supabase.from("facturas").select("id, serie, folio, uuid").in("id", fallos.map((f) => f.id))
      .returns<{ id: string; serie: string | null; folio: string | null; uuid: string }[]>();
    const detalle = fallos.map((f) => {
      const fa = (folios ?? []).find((x) => x.id === f.id);
      return `No se pudo programar el resto de ${fa ? nombreFactura(fa) : "una factura"}: ${f.mensaje}`;
    }).join(" ");
    aviso = `Pago registrado. ${detalle} Prográmalo desde Pagos.`;
  }
  redirect(`/compras/pagos/${id as string}?ok=${encodeURIComponent(aviso)}`);
}

export async function anularPago(fd: FormData) {
  const id = String(fd.get("id") ?? "");
  const ruta = `/compras/pagos/${id}`;
  const supabase = await clienteAdmin(ruta);
  const motivo = String(fd.get("motivo") ?? "").trim();
  if (motivo.length < 10) volver(ruta, "error", "Explica el motivo de la anulación (mínimo 10 caracteres).");
  const { error } = await supabase.rpc("anular_pago", { p_id: id, p_motivo: motivo });
  if (error) volver(ruta, "error", error.message);
  revalidatePath("/compras", "layout");
  revalidatePath("/", "layout");
  volver(ruta, "ok", "Pago anulado. Las facturas recuperaron su saldo.");
}

/** Programa en bloque las facturas marcadas para cualquier fecha desde hoy. */
export async function programarPagos(fd: FormData) {
  const ruta = `/compras/pagos/programar${String(fd.get("volver") ?? "")}`;
  const supabase = await clienteAdmin(ruta);
  const facturas = fd.getAll("factura").map(String);
  const dia = String(fd.get("dia") ?? "");
  if (!facturas.length) volver(ruta, "error", "Marca al menos una factura.");
  const feriado = avisoFeriado(dia, hoyCalendarioMX());
  if (feriado) volver(ruta, "error", feriado);
  const { data: n, error } = await supabase.rpc("programar_pagos_detalle", { p_facturas: facturas, p_fecha: dia, p_forma: String(fd.get("forma_programada")??"") });
  if (error) volver(ruta, "error", error.message);
  revalidatePath("/compras", "layout");
  volver(ruta, "ok", `${n} ${n === 1 ? "factura programada" : "facturas programadas"} para el ${textoDia(dia)}.`);
}
