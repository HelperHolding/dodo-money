"use server";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { obtenerPerfil } from "@/lib/contexto";
import { leerCuentasBanca } from "@/app/banca/datos";
import { leerConciliacion } from "@/app/banca/sugerencias";
import { COLS_APLICACIONES, conceptoDeCuenta, cuentaDelPago, documentosRpc, type AplicacionPago } from "@/lib/banca/conciliacion";
import { armarSolicitud, ErrorDeCaptura, UUID } from "@/lib/banca/formulario";
import { leerFiltros, queryDe } from "@/lib/banca/lista";
import type { CuentaPl } from "@/lib/finanzas/cuentas";
import { centavos, type Confirmacion } from "@/lib/banca/panel";

/** `para` repite la huella de los datos enviados: la confirmación que se pide vale solo para ellos. */
export type EstadoPanel = { error?: string; pide?: Confirmacion; para?: string };
const txt = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
async function admin() {
  const { supabase, perfil } = await obtenerPerfil();
  if (perfil.rol !== "admin") throw new ErrorDeCaptura("Solo administración registra movimientos bancarios.");
  return supabase;
}
/** Regresa a la lista con sus filtros; `volver` se vuelve a leer para no aceptar direcciones ajenas. */
function regresar(fd: FormData, aviso: { ok?: string; error?: string }): never {
  const cuenta = txt(fd, "cuenta");
  for (const r of ["/banca", "/compras", "/finanzas"]) revalidatePath(r, "layout");
  if (!UUID.test(cuenta)) redirect("/banca");
  const extra = Object.fromEntries(Object.entries(aviso).map(([k, v]) => [k, v.slice(0, 300)]));
  redirect(`/banca/cuentas/${cuenta}?${queryDe(leerFiltros(Object.fromEntries(new URLSearchParams(txt(fd, "volver")))), extra)}`);
}
const REINTENTA = "No se pudo guardar. Inténtalo de nuevo.", RECARGA = "No se pudo confirmar si se deshizo. Recarga la página para ver cómo quedó.";
/** Mensaje de un error; los técnicos van al registro. Las redirecciones de Next (sesión vencida) siguen su camino. */
function texto(e: unknown, generico = REINTENTA) {
  unstable_rethrow(e);
  if (e instanceof ErrorDeCaptura) return e.message;
  console.error("Banca", e);
  return generico;
}
/** Solo los mensajes propios de la base (P0001, en español) llegan a la pantalla. */
function deBase(error: { code?: string; message: string }, generico = REINTENTA) {
  if (error.code === "P0001") return error.message;
  console.error("Banca", error);
  return generico;
}

/** Lo que decide la categoría y el concepto sale de la base, no de los campos ocultos. */
async function completar(db: SupabaseClient, fd: FormData) {
  const ids = txt(fd, "movimientos").split(",").filter((x) => UUID.test(x)), cuenta = txt(fd, "cuenta");
  const m = ids.length && UUID.test(cuenta) ? await db.from("banca_movimientos").select("cargo,abono").eq("cuenta_id", cuenta).in("id", ids).returns<{ cargo: number; abono: number }[]>() : null;
  if (m?.error) console.error("Banca", m.error);
  if (m?.error) throw new ErrorDeCaptura("No se pudo consultar el movimiento. Inténtalo de nuevo.");
  if (!m?.data?.length || m.data.length !== ids.length) throw new ErrorDeCaptura("Vuelve a abrir el movimiento.");
  fd.set("lado", m.data.reduce((t, x) => t + centavos(x.abono) - centavos(x.cargo), 0) < 0 ? "cargo" : "abono");
  if (txt(fd, "modo") !== "emparejar") return;
  fd.delete("concepto_flujo");
  const pagos = fd.getAll("documento").map(String).filter((d) => d.startsWith("pago:")).map((d) => d.slice(5)).filter((x) => UUID.test(x));
  if (!pagos.length) return;
  // En orden fijo: sin facturas, la cuenta es la del proveedor del primer pago.
  const p = await db.from("pagos").select(`${COLS_APLICACIONES},proveedores(cuenta_pl)`).in("id", pagos).order("fecha").order("id")
    .returns<{ pago_aplicaciones: AplicacionPago[]; proveedores: { cuenta_pl: CuentaPl | null } | null }[]>();
  if (p.error) console.error("Banca", p.error);
  if (p.error) throw new ErrorDeCaptura("No se pudieron consultar los pagos elegidos. Inténtalo de nuevo.");
  fd.set("concepto_flujo", conceptoDeCuenta(cuentaDelPago({ pago_aplicaciones: p.data.flatMap((x) => x.pago_aplicaciones), proveedores: p.data[0]?.proveedores ?? null })));
}

export async function guardarMovimiento(_: EstadoPanel, fd: FormData): Promise<EstadoPanel> {
  const para = txt(fd, "huella");
  let conciliado = false;
  try {
    const db = await admin();
    await completar(db, fd);
    const s = armarSolicitud(fd), { error } = await db.rpc(s.rpc, s.args);
    if (error) {
      // Si alguien más ya lo registró, lo capturado no sirve: se regresa a la lista actualizada.
      const { data } = await db.from("banca_conciliacion_movimientos").select("movimiento_id").eq("activa", true).in("movimiento_id", s.args.p_movimientos as string[]).limit(1);
      if (!data?.length) return { error: deBase(error), pide: error.hint === "otro_pago" || error.hint === "no_es_factura" ? error.hint : undefined, para };
      conciliado = true;
    }
  } catch (e) { return { error: texto(e), para }; }
  regresar(fd, conciliado ? { error: "Ese movimiento ya está conciliado. La lista ya está actualizada; ábrelo para ver qué se registró." } : { ok: "Movimiento guardado." });
}

/** El CFDI de un gasto deshecho sigue vigente: el mismo documento convertido, o el que lo sustituyó y recibió su pago. */
async function avisoCfdi(db: SupabaseClient, conciliacion: string) {
  const leer = (id: string) => db.from("facturas").select("id,estado,sustituido_por").eq("id", id).maybeSingle<{ id: string; estado: string; sustituido_por: string | null }>();
  const c = await db.from("banca_conciliaciones").select("factura_creada_id").eq("id", conciliacion).maybeSingle<{ factura_creada_id: string | null }>();
  let f = c.data?.factura_creada_id ? await leer(c.data.factura_creada_id) : null;
  if (f?.data?.sustituido_por) f = await leer(f.data.sustituido_por);
  // Ya se deshizo: que falle esta lectura no lo cambia, pero tampoco se calla.
  if (c.error || f?.error) { console.error("Banca", c.error ?? f?.error); return " Si era un gasto que ya tenía CFDI, revisa en Compras que la factura siga por pagar."; }
  return f?.data && f.data.estado !== "cancelada" ? " El gasto ya tenía CFDI: su factura se conserva por pagar." : "";
}

export async function deshacerMovimiento(_: EstadoPanel, fd: FormData): Promise<EstadoPanel> {
  let ok = "Se deshizo; el movimiento vuelve a estar sin categorizar.";
  try {
    const db = await admin(), id = txt(fd, "id");
    if (!UUID.test(id)) throw new ErrorDeCaptura("Vuelve a abrir el movimiento.");
    const { error } = await db.rpc("anular_conciliacion", { p_id: id, p_motivo: txt(fd, "motivo") });
    if (error) return { error: deBase(error, RECARGA) };
    ok += await avisoCfdi(db, id);
  } catch (e) { return { error: texto(e, RECARGA) }; }
  regresar(fd, { ok });
}

/** Confirma las coincidencias exactas que contó la lista: misma lectura y mismo rango. Solo empareja; nunca crea registros. */
export async function confirmarExactas(fd: FormData) {
  let aviso: { ok?: string; error?: string };
  try {
    const db = await admin(), f = leerFiltros({ desde: txt(fd, "rango_desde"), hasta: txt(fd, "rango_hasta") });
    const cuenta = (await leerCuentasBanca(db)).find((c) => c.id === txt(fd, "cuenta"));
    if (!cuenta || !f.desde || !f.hasta) throw new ErrorDeCaptura("Recarga la lista.");
    const { sugerencias } = await leerConciliacion(db, cuenta, f.desde, f.hasta);
    let n = 0;
    const fallas: string[] = [];
    for (const s of sugerencias.filter((x) => x.exacta)) {
      const r = await db.rpc("conciliar_banca", { p_solicitud: randomUUID(), p_movimientos: s.movimientos, p_tipo: s.tipo, p_concepto: s.concepto, p_documentos: documentosRpc(s.documentos), p_nota: s.nota });
      if (r.error) fallas.push(deBase(r.error)); else n++;
    }
    aviso = fallas.length ? { error: `${n} confirmadas; ${fallas.length} no: ${fallas[0]}` } : { ok: `${n} coincidencias confirmadas.` };
  } catch (e) { aviso = { error: texto(e) }; }
  regresar(fd, aviso);
}
