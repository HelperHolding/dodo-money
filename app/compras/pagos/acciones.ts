"use server";
import {leerRazonesSociales} from "@/lib/compras/razonesSociales";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { obtenerPerfil } from "@/lib/contexto";
import { nombreFactura } from "@/lib/compras/facturas";
import { abonosDelPago, faltaParaBanco, formaParaResto, leerMonto, programacionTrasAbono, revisarPago } from "@/lib/compras/pagos";
import { hoyCalendarioMX, pesos } from "@/lib/formato";
import { centavos } from "@/lib/banca/panel";
import { puedeEditarCompras, SOLO_CONSULTA } from "@/lib/roles";
import { avisoFeriado, textoDia } from "@/lib/compras/diasPago";
import { clienteAdmin, volver } from "../servidor";
import { guardarComplemento, subirPdfComplemento, type ResultadoComplemento } from "./complementos";
import { BUCKET, rechazoSeguro, sinConfirmar, subirArchivo } from "../comprobante";

export type ResultadoComplementos = { resultados: ResultadoComplemento[] };

export async function subirComplementos(_previo: ResultadoComplementos | null, fd: FormData): Promise<ResultadoComplementos> {
  const { supabase, perfil } = await obtenerPerfil();
  if (!puedeEditarCompras(perfil.rol)) return { resultados: [{ archivo: "", ok: false, texto: SOLO_CONSULTA }] };
  const xmls = fd.getAll("archivos").filter((a): a is File => a instanceof File && a.size > 0 && a.name.toLowerCase().endsWith(".xml"));
  if (!xmls.length) return { resultados: [{ archivo: "", ok: false, texto: "Elige al menos un XML de complemento de pago." }] };
  const empresas=await leerRazonesSociales(supabase);

  const resultados: ResultadoComplementos["resultados"] = [];
  for (const xml of xmls) resultados.push(await guardarComplemento(supabase, empresas, xml));
  revalidatePath("/compras", "layout");
  return { resultados };
}

const archivo = (fd: FormData, campo: string) => { const a = fd.get(campo); return a instanceof File && a.size > 0 ? a : null; };

/** HD-28: el complemento desde la factura; se rechaza si no la ampara. */
export async function subirComplementoFactura(_previo: ResultadoComplemento | null, fd: FormData): Promise<ResultadoComplemento> {
  const no = (texto: string): ResultadoComplemento => ({ archivo: "", ok: false, texto });
  const { supabase, perfil } = await obtenerPerfil();
  if (!puedeEditarCompras(perfil.rol)) return no(SOLO_CONSULTA);
  const xml = archivo(fd, "xml"), pdf = archivo(fd, "pdf");
  if (!xml || !xml.name.toLowerCase().endsWith(".xml")) return no("Elige el XML del complemento de pago.");
  const { data: f } = await supabase.from("facturas").select("uuid").eq("id", String(fd.get("factura_id") ?? "")).maybeSingle<{ uuid: string | null }>();
  if (!f?.uuid) return no("Esta factura no tiene folio fiscal; primero sube su XML.");
  const r = await guardarComplemento(supabase, await leerRazonesSociales(supabase), xml, { factura: f.uuid, ...(pdf ? { pdf } : {}) });
  if (r.ok) revalidatePath("/compras", "layout");
  return r;
}

/** Agrega el PDF de un complemento ya registrado, o cambia el que tenía. */
export async function subirPdfDeComplemento(_previo: ResultadoComplemento | null, fd: FormData): Promise<ResultadoComplemento> {
  const no = (texto: string): ResultadoComplemento => ({ archivo: "", ok: false, texto });
  const { supabase, perfil } = await obtenerPerfil();
  if (!puedeEditarCompras(perfil.rol)) return no(SOLO_CONSULTA);
  const pdf = archivo(fd, "pdf");
  if (!pdf) return no("Elige el PDF del complemento.");
  const { data: c } = await supabase.from("complementos_pago").select("id, uuid").eq("id", String(fd.get("complemento_id") ?? "")).maybeSingle<{ id: string; uuid: string }>();
  if (!c) return no("El complemento no existe.");
  const subido = await subirPdfComplemento(supabase, pdf, c.uuid);
  if ("error" in subido) return no(subido.error);
  const { error } = await supabase.rpc("adjuntar_pdf_complemento", { p_id: c.id, p_pdf: subido.ruta });
  if (error) { if (rechazoSeguro(error)) await supabase.storage.from(BUCKET).remove([subido.ruta]); return no(error.message); }
  revalidatePath("/compras", "layout");
  return { archivo: pdf.name, ok: true, texto: "PDF guardado." };
}

/**
 * `pide`: la base encontró un pago igual creado desde Banca (`error`) y hay que confirmar que este es otro; `nota` dice qué le
 * falta a la explicación. `para` repite la huella de los datos enviados: la confirmación vale solo para ellos.
 */
export type EstadoPago = { error: string; nota?: string; pide?: "otro_pago"; para: string } | null;

/**
 * El pago que ya dejó esta `solicitud`, si no se anuló. Al reintentar se va a él sin subir otro archivo: se conserva el primero y no
 * estorban las revisiones de saldo, que ya lo cuentan. Null: no se pudo leer y no se sabe si ya existe.
 */
async function pagoDeSolicitud(supabase: Awaited<ReturnType<typeof clienteAdmin>>, solicitud: string): Promise<{ id: string | null } | null> {
  if (!solicitud) return { id: null };
  const { data, error } = await supabase.from("pagos").select("id, anulado_en").eq("solicitud_id", solicitud).limit(1).returns<{ id: string; anulado_en: string | null }[]>();
  if (error) { console.error("Pago de la solicitud", error); return null; }
  return { id: data?.[0] && !data[0].anulado_en ? data[0].id : null };
}

function irAPagoRegistrado(id: string, abono: boolean): never {
  revalidatePath("/compras", "layout");
  revalidatePath("/", "layout");
  redirect(`/compras/pagos/${id}?ok=${encodeURIComponent(`Este pago ya estaba registrado; lo que hayas cambiado después no se guardó.${abono ? " Si era un abono, revisa en Pagos la fecha del resto." : ""}`)}`);
}

/**
 * Las aplicaciones llegan como campos `aplicar_<factura_id>`; se revisan aquí y otra vez en la base.
 * La confirmación «Es otro pago» se responde sin redirigir: así el formulario conserva montos, referencia y comprobante.
 */
export async function registrarPago(previo: EstadoPago, fd: FormData): Promise<EstadoPago> {
  const proveedor = String(fd.get("proveedor_id") ?? "");
  const contexto = (clave: string, campo: string) => { const v = String(fd.get(campo) ?? ""); return v ? `&${clave}=${encodeURIComponent(v)}` : ""; };
  const ruta = `/compras/pagos/nuevo?proveedor=${encodeURIComponent(proveedor)}&empresa=${encodeURIComponent(String(fd.get("empresa") ?? ""))}${contexto("factura", "ctx_factura")}${contexto("reserva", "ctx_reserva")}`;
  const supabase = await clienteAdmin(ruta);
  const ya = await pagoDeSolicitud(supabase, String(fd.get("solicitud") ?? ""));
  const para = String(fd.get("huella") ?? "");
  if (!ya) return { error: sinConfirmar("el pago"), para };
  if (ya.id) irAPagoRegistrado(ya.id, !!fd.get("liquidar_resto"));
  const monto = leerMonto(String(fd.get("monto") ?? "")) ?? 0;
  const aplicaciones = [...fd.entries()]
    .filter(([k]) => k.startsWith("aplicar_"))
    .map(([k, v]) => ({ factura_id: k.slice(8), monto: leerMonto(String(v)) ?? 0 }))
    .filter((a) => a.monto > 0);
  const { data: saldos } = await supabase.from("facturas_saldo").select("id, saldo, pago_programado_el, pago_programado_forma").in("id", aplicaciones.map((a) => a.factura_id).concat("00000000-0000-0000-0000-000000000000"))
    .returns<{ id: string; saldo: number; pago_programado_el: string | null; pago_programado_forma: string | null }[]>();
  const saldoDe = new Map((saldos ?? []).map((s) => [s.id, Number(s.saldo)]));
  // Lo que queda a favor es la parte del total que no se aplica a ninguna factura.
  const aFavor = leerMonto(String(fd.get("a_favor") ?? "")) ?? 0;
  // Con dinero a favor, el rechazo se responde en el formulario: al recargar se perdería «Total pagado» y podría registrarse sin él.
  const rechazar = (texto: string): EstadoPago => (aFavor > 0 ? { error: texto, para } : volver(ruta, "error", texto));
  const problema = revisarPago(centavos(monto - aFavor) / 100, aplicaciones, saldoDe);
  if (problema) return rechazar(problema);
  if (aFavor > 0) {
    if (!["transferencia", "tarjeta"].includes(String(fd.get("origen"))) || fd.get("historico") === "on" || fd.get("confirma_favor") !== "si")
      return rechazar(`Confirma que quedan ${pesos(aFavor)} a favor; solo aplica a transferencia o tarjeta.`);
    if (aplicaciones.some((a) => centavos(a.monto) !== centavos(saldoDe.get(a.factura_id)!))) return rechazar("Para dejar dinero a favor, primero liquida las facturas elegidas.");
  }
  const resto = String(fd.get("liquidar_resto") ?? "");
  if (resto && !(/^\d{4}-\d{2}-\d{2}$/.test(resto) && resto >= hoyCalendarioMX())) return rechazar("La fecha para liquidar el resto debe ser hoy o después.");
  const feriadoResto = resto ? avisoFeriado(resto, hoyCalendarioMX()) : null;
  if (feriadoResto) return rechazar(`Para liquidar el resto: ${feriadoResto}`);

  const otroPago = fd.get("otro_pago") === "si", notaOtroPago = String(fd.get("nota_otro_pago") ?? "").trim();
  if (otroPago && (notaOtroPago.length < 5 || notaOtroPago.length > 500)) return {
    error: previo?.para === para ? previo.error : "Banca ya registró un pago igual a este proveedor.",
    nota: "Explica por qué es otro pago (5 a 500 caracteres).", pide: "otro_pago", para,
  };

  const archivo = fd.get("comprobante");
  const comprobante = archivo instanceof File && archivo.size > 0 ? archivo : null;
  if (["boveda_acumulado","ventas"].includes(String(fd.get("origen"))) || fd.get("historico")==="on") {
    const nota = String(fd.get("nota_boveda") ?? "").trim();
    if (nota.length < 5 || nota.length > 1000) return rechazar("Especifica el motivo del uso del efectivo (5 a 1000 caracteres).");
    if (!comprobante) return rechazar("Adjunta el ticket o comprobante del pago.");
  }
  const falta = faltaParaBanco({ origen: String(fd.get("origen") ?? ""), historico: fd.get("historico") === "on", referencia: String(fd.get("referencia") ?? ""), comprobante: !!comprobante });
  if (falta) return rechazar(falta);
  let rutaComprobante: string | null = null;
  if (comprobante) {
    const subida = await subirArchivo(supabase, comprobante, "pagos", "comprobante");
    if ("error" in subida) return rechazar(subida.error);
    rutaComprobante = subida.ruta;
  }

  // Con dinero a favor se registra con la función de saldo; sin él, la llamada de siempre.
  const { data: id, error } = aFavor > 0 ? await supabase.rpc("registrar_pago_con_saldo", { p_datos: {
    solicitud: String(fd.get("solicitud") ?? ""), proveedor, empresa: String(fd.get("empresa") ?? ""), fecha: String(fd.get("fecha") ?? ""), monto, a_favor: aFavor,
    origen: String(fd.get("origen") ?? ""), referencia: String(fd.get("referencia") ?? ""), comprobante: rutaComprobante, aplicaciones,
    motivo: String(fd.get("motivo_fuera_de_dia") ?? "").trim() || null,
    ...(otroPago ? { otro_pago: true, nota_otro_pago: notaOtroPago } : {}),
  } }) : await supabase.rpc("registrar_pago_simple", {p_datos:{
    historico:fd.get("historico")==="on",confirmado:String(fd.get("confirmado")??""),sucursal_historica:String(fd.get("sucursal_historica")??""),
    turno:String(fd.get("turno_ventas")??""),sucursal:String(fd.get("sucursal_boveda")??""),nota:String(fd.get("nota_boveda")??"").trim(),
    solicitud:String(fd.get("solicitud")??""),proveedor,fecha:String(fd.get("fecha")??""),monto,origen:String(fd.get("origen")??""),
    cuenta:"",reserva:String(fd.get("reserva")??"")||null,
    referencia:String(fd.get("referencia")??""),comprobante:rutaComprobante,aplicaciones,
    motivo:String(fd.get("motivo_fuera_de_dia")??fd.get("nota_boveda")??"").trim()||null,
    ...(otroPago ? { otro_pago: true, nota_otro_pago: notaOtroPago } : {}),
  }});
  if (error) {
    // Sin respuesta clara no se sale del formulario (así se reenvía la misma solicitud) ni se borra el comprobante.
    if (error.hint !== "otro_pago" && !rechazoSeguro(error)) return { error: sinConfirmar("el pago"), para };
    if (rutaComprobante) await supabase.storage.from(BUCKET).remove([rutaComprobante]);
    if (error.hint === "otro_pago") return { error: error.message, pide: "otro_pago", para };
    return rechazar(error.message);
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

/** Dinero entregado sin factura: todo queda a favor. Los errores regresan al formulario sin perder lo capturado. */
export async function registrarAnticipo(previo: EstadoPago, fd: FormData): Promise<EstadoPago> {
  const txt = (k: string) => String(fd.get(k) ?? "").trim(), para = txt("huella");
  const falla = (error: string): EstadoPago => ({ error, para });
  const supabase = await clienteAdmin("/compras/pagos");
  const ya = await pagoDeSolicitud(supabase, txt("solicitud"));
  if (!ya) return falla(sinConfirmar("el anticipo"));
  if (ya.id) irAPagoRegistrado(ya.id, false);
  const monto = leerMonto(txt("monto")), archivo = fd.get("comprobante"), motivo = txt("motivo_anticipo"), origen = txt("origen");
  const comprobante = archivo instanceof File && archivo.size > 0 ? archivo : null;
  if (!monto) return falla("Escribe el monto con números, por ejemplo 1,250.50.");
  if (motivo.length < 5 || motivo.length > 500) return falla("Escribe el motivo del anticipo (5 a 500 caracteres).");
  if (origen !== "transferencia" && origen !== "tarjeta") return falla("El anticipo solo se registra por transferencia o tarjeta.");
  const falta = faltaParaBanco({ origen, historico: false, referencia: txt("referencia"), comprobante: !!comprobante });
  if (falta || !comprobante) return falla(falta ?? "Adjunta el comprobante de la transferencia o del cargo.");
  const otroPago = txt("otro_pago") === "si", nota = txt("nota_otro_pago");
  if (otroPago && (nota.length < 5 || nota.length > 500)) return {
    error: previo?.para === para ? previo.error : "Banca ya registró un pago igual a este proveedor.",
    nota: "Explica por qué es otro pago (5 a 500 caracteres).", pide: "otro_pago", para,
  };
  const subida = await subirArchivo(supabase, comprobante, "pagos", "comprobante");
  if ("error" in subida) return falla(subida.error);
  const { data: id, error } = await supabase.rpc("registrar_pago_con_saldo", { p_datos: {
    solicitud: txt("solicitud"), proveedor: txt("proveedor_id"), empresa: txt("empresa"), fecha: txt("fecha"), monto, a_favor: monto, origen,
    referencia: txt("referencia"), comprobante: subida.ruta, aplicaciones: [], motivo: txt("motivo_fuera_de_dia") || null, motivo_anticipo: motivo, orden: txt("orden") || null,
    ...(otroPago ? { otro_pago: true, nota_otro_pago: nota } : {}),
  } });
  if (error) {
    if (error.hint !== "otro_pago" && !rechazoSeguro(error)) return falla(sinConfirmar("el anticipo"));
    await supabase.storage.from(BUCKET).remove([subida.ruta]);
    return error.hint === "otro_pago" ? { error: error.message, pide: "otro_pago", para } : falla(error.code === "P0001" ? error.message : "No se pudo registrar el anticipo. Inténtalo de nuevo.");
  }
  revalidatePath("/compras", "layout");
  revalidatePath("/", "layout");
  redirect(`/compras/pagos/${id as string}?ok=${encodeURIComponent("Anticipo registrado. Queda a favor hasta que lo apliques a una factura.")}`);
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
