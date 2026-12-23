/** Formulario del panel → llamada a la base (puro). La base vuelve a validar todo. */
// @ts-expect-error Node strip-types requiere extensión explícita.
import { categoria } from "./categorias.ts";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { CONCEPTOS } from "./conciliacion.ts";

/** Falta o sobra algo en lo capturado: su mensaje es para quien captura. Los demás errores son técnicos. */
export class ErrorDeCaptura extends Error {}

export const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const txt = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
/** Importe escrito → centavos. Null si es ambiguo («1,6» no es 16) o lleva más de dos decimales. */
export function aCentavos(s: string): number | null {
  const m = s.trim().match(/^\$?\s?(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/);
  return m ? Number(m[1].replace(/,/g, "")) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : null;
}
export type Solicitud = { rpc: "categorizar_banca" | "conciliar_banca"; args: Record<string, unknown> };

export function armarSolicitud(fd: FormData): Solicitud {
  const p_solicitud = txt(fd, "solicitud"), p_movimientos = txt(fd, "movimientos").split(",").filter(Boolean), lado = txt(fd, "lado"), nota = txt(fd, "nota");
  if (!UUID.test(p_solicitud) || !p_movimientos.length || p_movimientos.length > 200 || !p_movimientos.every((m) => UUID.test(m))) throw new ErrorDeCaptura("Vuelve a abrir el movimiento.");
  if (txt(fd, "modo") === "emparejar") {
    const docs = fd.getAll("documento").map((d) => String(d).split(":"));
    if (!docs.length) throw new ErrorDeCaptura("Elige con qué se empareja.");
    const tipo = docs[0][0];
    if (docs.some((d) => d[0] !== tipo)) throw new ErrorDeCaptura("Elige documentos del mismo tipo.");
    const mapa: Record<string, [string, string]> = { pago: ["pago_proveedor", "proveedores"], venta_dia: ["cobro_tarjeta", "cobranza_tarjeta"], rappi_lote: ["cobro_rappi", "cobranza_rappi"] };
    if (!mapa[tipo] || docs.some((d) => !UUID.test(d[1] ?? ""))) throw new ErrorDeCaptura("Vuelve a elegir los documentos.");
    const concepto = txt(fd, "concepto_flujo");
    return { rpc: "conciliar_banca", args: { p_solicitud, p_movimientos, p_tipo: mapa[tipo][0], p_concepto: CONCEPTOS.some((c) => c.clave === concepto) ? concepto : mapa[tipo][1],
      p_documentos: docs.map(([t, id, ...lote]) => (t === "rappi_lote" ? { tipo: t, importacion: id, lote: lote.join(":") } : { tipo: t, id })), p_nota: nota } };
  }
  const c = categoria(txt(fd, "categoria"));
  if (!c || (c.lado !== "ambos" && c.lado !== lado)) throw new ErrorDeCaptura("Elige una categoría.");
  if (c.notaObligatoria && !nota) throw new ErrorDeCaptura("Escribe una nota.");
  if (!c.crea) {
    const concepto = c.concepto ?? txt(fd, "concepto_flujo");
    if (!CONCEPTOS.some((x) => x.clave === concepto)) throw new ErrorDeCaptura("Elige el concepto de flujo.");
    return { rpc: "conciliar_banca", args: { p_solicitud, p_movimientos, p_tipo: c.clave === "nomina" ? "nomina" : "sin_documento", p_concepto: concepto, p_documentos: [], p_nota: nota } };
  }
  const proveedor = txt(fd, "proveedor");
  if (!UUID.test(proveedor)) throw new ErrorDeCaptura("Elige el proveedor.");
  const datos: Record<string, unknown> = { categoria: c.clave, nota, proveedor };
  if (c.clave === "pago_factura") {
    const aplicaciones = [...fd.entries()].filter(([k, v]) => k.startsWith("aplicar_") && String(v).trim()).map(([k, v]) => ({ factura_id: k.slice(8), monto: (aCentavos(String(v)) ?? 0) / 100 }));
    if (!aplicaciones.length) throw new ErrorDeCaptura("Elige al menos una factura.");
    if (aplicaciones.some((a) => !(a.monto > 0))) throw new ErrorDeCaptura("Revisa el monto de cada factura.");
    datos.aplicaciones = aplicaciones;
    if (txt(fd, "dejar_a_favor") === "si") {
      const favor = aCentavos(txt(fd, "a_favor"));
      if (!favor) throw new ErrorDeCaptura("Vuelve a revisar lo que queda a favor.");
      datos.a_favor = favor / 100;
    }
  } else if (c.clave === "anticipo") {
    const motivo = txt(fd, "motivo_anticipo"), orden = txt(fd, "orden");
    if (motivo.length < 5 || motivo.length > 500) throw new ErrorDeCaptura("Escribe el motivo del anticipo (5 a 500 caracteres).");
    datos.motivo_anticipo = motivo;
    if (UUID.test(orden)) datos.orden = orden;
  } else {
    datos.sucursal = txt(fd, "sucursal");
    if (c.clave === "gasto") {
      const iva = txt(fd, "iva") ? aCentavos(txt(fd, "iva")) : 0;
      if (iva === null) throw new ErrorDeCaptura("Revisa el IVA.");
      Object.assign(datos, { cuenta_pl: txt(fd, "cuenta_pl"), concepto: txt(fd, "concepto"), iva: iva / 100 });
    } else if (txt(fd, "movimiento_iva")) datos.movimiento_iva = txt(fd, "movimiento_iva");
  }
  for (const k of ["otro_pago", "no_es_factura"]) if (txt(fd, k) === "si") datos[k] = true;
  return { rpc: "categorizar_banca", args: { p_solicitud, p_movimientos, p_datos: datos } };
}
