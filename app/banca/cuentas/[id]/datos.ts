import type { SupabaseClient } from "@supabase/supabase-js";
import type { CuentaBanca } from "@/app/banca/datos";
import { leerConciliacion } from "@/app/banca/sugerencias";
import { leerAplicaciones, leerSaldos } from "@/app/compras/saldos/datos";
import { clabeDestino, type MovimientoBanco } from "@/lib/banca/conciliacion";
import { filtroBusqueda, paginaValida, POR_PAGINA, renglones, type Filtros } from "@/lib/banca/lista";
import { nombreFactura } from "@/lib/compras/facturas";
import { leerRazonesSociales } from "@/lib/compras/razonesSociales";
import { disponiblePorProveedor } from "@/lib/compras/saldos";
import { leerTodo } from "@/lib/ventas/paginar";

type Cuenta = Pick<CuentaBanca, "id" | "rfc">;
const COLS = "id,fecha,fila_origen,descripcion,referencia,cargo,abono";
type Fila = { id: string; fecha: string; fila_origen: number; descripcion: string; referencia: string; cargo: number; abono: number };
const aMov = (m: Fila): MovimientoBanco => ({ id: m.id, fecha: m.fecha, fila: m.fila_origen, descripcion: m.descripcion, referencia: m.referencia ?? "", cargo: Number(m.cargo), abono: Number(m.abono) });
/** Tipos que vinculan con algo que ya existía; los demás crean un registro o quedan solo como movimiento. */
const EMPAREJA = new Set(["pago_proveedor", "cobro_tarjeta", "cobro_rappi"]);
function falla(que: string): never { throw Error(`No se pudo consultar ${que}. Verifica que la migración de Banca esté instalada.`); }

async function leerPagina(db: SupabaseClient, cuentaId: string, f: Filtros, n: number) {
  const vista = f.pestana === "pendientes" ? "banca_por_conciliar" : "banca_movimientos";
  const cols = f.pestana === "categorizados" ? `${COLS},banca_conciliacion_movimientos!inner(activa)` : COLS;
  let q = db.from(vista).select(cols, { count: "exact" }).eq("cuenta_id", cuentaId);
  if (f.pestana === "categorizados") q = q.eq("banca_conciliacion_movimientos.activa", true);
  if (f.desde) q = q.gte("fecha", f.desde);
  if (f.hasta) q = q.lte("fecha", f.hasta);
  if (f.q) q = q.or(filtroBusqueda(f.q));
  return q.order("fecha", { ascending: false }).order("fila_origen", { ascending: false }).order("id").range((n - 1) * POR_PAGINA, n * POR_PAGINA - 1).returns<Fila[]>();
}

export async function leerLista(db: SupabaseClient, cuenta: Cuenta, f: Filtros) {
  let n = f.pagina, r = await leerPagina(db, cuenta.id, f, n);
  // PostgREST responde 416 (PGRST103) si la página ya no existe: se cuenta y se lee la última.
  if (n > 1 && (r.error?.code === "PGRST103" || (!r.error && !r.data.length))) {
    const primera = await leerPagina(db, cuenta.id, f, 1);
    n = paginaValida(n, primera.count ?? 0);
    r = n === 1 ? primera : await leerPagina(db, cuenta.id, f, n);
  }
  // Sin conteo tampoco se sabe cuántos hay: se avisa en vez de mostrar cero.
  if (r.error || r.count === null) falla("los movimientos");
  const movs = r.data.map(aMov), ids = movs.map((m) => m.id);
  const con = ids.length && f.pestana !== "pendientes"
    ? await db.from("banca_conciliacion_movimientos").select("movimiento_id,banca_conciliaciones!inner(tipo)").eq("activa", true).in("movimiento_id", ids)
      .returns<{ movimiento_id: string; banca_conciliaciones: { tipo: string } }[]>()
    : { data: [], error: null };
  if (con.error) falla("el estado de los movimientos");
  const conciliados = new Map(con.data.map((c) => [c.movimiento_id, { creado: !EMPAREJA.has(c.banca_conciliaciones.tipo) }]));
  const libres = movs.filter((m) => !conciliados.has(m.id)).map((m) => m.fecha).sort();
  const rango = libres.length ? { desde: libres[0], hasta: libres[libres.length - 1] } : null;
  // Días completos: así los grupos (comisión + IVA, NetPay) aparecen aunque un miembro caiga en otra página.
  const d = rango ? await leerConciliacion(db, cuenta, rango.desde, rango.hasta) : null;
  return {
    filas: renglones(movs, d?.sugerencias ?? [], conciliados, d?.pendientes), total: r.count, pagina: n, rango,
    // Todas las del rango, aunque la búsqueda oculte alguna: son las que `confirmarExactas` confirma con ese mismo rango.
    exactas: (d?.sugerencias ?? []).filter((s) => s.exacta).length,
  };
}

export type FacturaPendiente = { id: string; proveedor_id: string; serie: string | null; folio: string | null; uuid: string | null; saldo: number; vence_el: string };
export type OrdenCompra = { id: string; folio: string; proveedor_id: string };
type Proveedor = { id: string; razon_social: string; nombre_comercial: string | null; clabe: string | null; activo: boolean };
type Registrado = {
  id: string; tipo: string; concepto: string; nota: string; diferencia: number | null; creado_en: string; pago_creado_id: string | null; factura_creada_id: string | null;
  perfiles: { nombre: string } | null;
  banca_conciliacion_documentos: { tipo_documento: string; pago_id: string | null; lote: string | null; monto: number | null; ventas_dia: { fecha: string } | null }[];
};

type Directa = { factura: { id: string; serie: string | null; folio: string | null; uuid: string | null } };
/**
 * Folios de las facturas que recuperan saldo si se anula el pago creado: las que pagó (`pago`) y las que recibieron después su saldo a
 * favor (`saldo`). Null si algo no se pudo leer: no se enumera a medias. El gasto creado no va: se cancela junto con el pago.
 */
async function leerLiberadas(db: SupabaseClient, pago: string | null, gasto: string | null) {
  if (!pago) return { pago: [], saldo: [] };
  const [directas, despues] = await Promise.all([
    leerTodo<Directa>((a, b) => db.from("pago_aplicaciones").select("id,factura:facturas(id,serie,folio,uuid)").eq("pago_id", pago).order("id").range(a, b).returns<Directa[]>())
      .catch((e) => { console.error("Banca", e); return null; }),
    leerAplicaciones(db, { pago }),
  ]);
  const folios = (fs: Directa["factura"][]) => [...new Set(fs.map(nombreFactura))];
  return directas && despues && { pago: folios(directas.map((a) => a.factura).filter((f) => f.id !== gasto)), saldo: folios(despues.filter((a) => !a.quitada_en).map((a) => a.factura)) };
}

/** Lo que necesita el panel de un movimiento; null si no existe en la cuenta. */
export async function leerPanel(db: SupabaseClient, cuenta: Cuenta, movId: string) {
  const { data: fila, error } = await db.from("banca_movimientos").select(COLS).eq("cuenta_id", cuenta.id).eq("id", movId).maybeSingle<Fila>();
  if (error) falla("el movimiento");
  if (!fila) return null;
  const mov = aMov(fila);
  const { data: v, error: e2 } = await db.from("banca_conciliacion_movimientos").select("conciliacion_id").eq("activa", true).eq("movimiento_id", movId).maybeSingle<{ conciliacion_id: string }>();
  if (e2) falla("el estado del movimiento");
  if (v) {
    const [c, ms] = await Promise.all([
      db.from("banca_conciliaciones").select("id,tipo,concepto,nota,diferencia,creado_en,pago_creado_id,factura_creada_id,perfiles!banca_conciliaciones_creado_por_fkey(nombre),banca_conciliacion_documentos(tipo_documento,pago_id,lote,monto,ventas_dia(fecha))")
        .eq("id", v.conciliacion_id).single<Registrado>(),
      db.from("banca_conciliacion_movimientos").select(`banca_movimientos!inner(${COLS})`).eq("conciliacion_id", v.conciliacion_id).returns<{ banca_movimientos: Fila }[]>(),
    ]);
    if (c.error || ms.error) falla("lo registrado");
    return { tipo: "hecho" as const, movimientos: ms.data.map((x) => aMov(x.banca_movimientos)).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.fila - b.fila), conciliacion: c.data,
      liberadas: await leerLiberadas(db, c.data.pago_creado_id, c.data.factura_creada_id) };
  }

  const [d, provs, facturas, sucs, razones, cta, ordenes, saldos] = await Promise.all([
    leerConciliacion(db, cuenta, mov.fecha, mov.fecha),
    leerTodo<Proveedor>((a, b) => db.from("proveedores").select("id,razon_social,nombre_comercial,clabe,activo").order("razon_social").order("id").range(a, b).returns<Proveedor[]>())
      .catch((): never => falla("los proveedores")),
    leerTodo<FacturaPendiente>((a, b) => db.from("facturas_saldo").select("id,proveedor_id,serie,folio,uuid,saldo,vence_el").eq("tipo", "ingreso").eq("rfc_receptor", cuenta.rfc)
      .in("estado", ["por_pagar", "parcial"]).gt("saldo", 0).order("vence_el").order("id").range(a, b).returns<FacturaPendiente[]>())
      .catch((): never => falla("las facturas pendientes")),
    db.from("sucursales").select("id,nombre").order("nombre").returns<{ id: string; nombre: string }[]>(),
    leerRazonesSociales(db),
    db.from("banca_cuentas").select("proveedor_banco_id").eq("id", cuenta.id).single<{ proveedor_banco_id: string | null }>(),
    // La orden de un anticipo es opcional: si no se pueden leer, el panel abre y lo dice.
    leerTodo<OrdenCompra>((a, b) => db.from("ordenes_compra").select("id,folio,proveedor_id").eq("rfc_receptor", cuenta.rfc).in("estado", ["confirmada", "cerrada"])
      .order("creado_en", { ascending: false }).order("id").range(a, b).returns<OrdenCompra[]>())
      .catch((e) => { console.error("Banca", e); return null; }),
    // Todos los de la razón social de una vez: al elegir proveedor el panel ya sabe si tiene saldo a favor.
    leerSaldos(db, { rfc: cuenta.rfc }),
  ]);
  if (sucs.error) falla("las sucursales");
  if (cta.error) falla("la cuenta");
  const sugerencia = d.sugerencias.find((s) => s.movimientos.includes(movId)) ?? null;
  const movimientos = (sugerencia?.movimientos ?? [movId]).map((id) => d.movimiento(id) ?? (id === movId ? mov : null)).filter((x): x is MovimientoBanco => !!x);
  const clabe = clabeDestino(mov.descripcion);
  // Misma regla que razon_admite_sucursal: la principal admite todas y Oficina; las demás, solo sus sucursales.
  const razon = razones.find((e) => e.rfc === cuenta.rfc && e.activa), propias = new Set(razon?.razon_social_sucursales.map((s) => s.sucursal_id));
  const sucursal = new Map(sucs.data.map((s) => [s.id, s.nombre]));
  return {
    tipo: "libre" as const, sugerencia, elegido: movId, movimientos,
    proveedores: provs.map((p) => ({ id: p.id, nombre: p.nombre_comercial || p.razon_social, activo: p.activo })),
    proveedorSugerido: clabe ? provs.find((p) => p.clabe === clabe)?.id ?? null : null, proveedorBanco: cta.data.proveedor_banco_id,
    /** Disponible por proveedor; null si no se pudo leer. */
    saldosFavor: saldos && disponiblePorProveedor(saldos),
    facturas, ordenes, sucursales: sucs.data.filter((s) => razon?.principal || propias.has(s.id)), admiteOficina: razon?.principal ?? false,
    // Una comisión de NetPay se empareja junto con su depósito: manda el lado del grupo, no el del movimiento abierto.
    candidatos: movimientos.some((m) => m.abono > 0)
      ? [...d.ventas.map((x) => ({ clave: `venta_dia:${x.id}`, texto: `Venta con tarjeta · ${sucursal.get(x.sucursal_id) ?? "Sucursal"}`, fecha: x.fecha, monto: x.tarjeta })),
         ...d.lotes.map((l) => ({ clave: `rappi_lote:${l.importacionId}:${l.lote}`, texto: `Paidlot ${l.lote} de Rappi`, fecha: null, monto: l.neto }))]
      : d.pagos.map((p) => ({ clave: `pago:${p.id}`, texto: p.proveedor, fecha: p.fecha, monto: p.monto })),
  };
}
export type DatosPanel = NonNullable<Awaited<ReturnType<typeof leerPanel>>>;
