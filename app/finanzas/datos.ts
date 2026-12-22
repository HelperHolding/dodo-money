import { datosMermas } from "./mermas/datos";
import { valorarMermas, mermaParaPL } from "@/lib/finanzas/mermasPL";
import { aplicarConciliaciones } from "@/lib/ventas/conciliacion";
import { leerConciliaciones } from "@/app/ventas/conciliacion/datos";
import type { SupabaseClient } from "@supabase/supabase-js";
import { comisionesCobro, comisionRappi, regalias, sharedServices, type DiaVenta, type Vigente } from "@/lib/finanzas/comisiones";
import { cobrosReclasificados, enResultado, facturasAGastos, faltantesDe, partesFactura, sumarGastos } from "@/lib/finanzas/gastos";
import { documentosDuplicados } from "@/lib/finanzas/duplicados";
import { CUENTAS_MEMO, esCuentaMemo, NOMBRE_CUENTA, type CuentaMemo, type CuentaPl, type Memos } from "@/lib/finanzas/cuentas";
import { conceptosNomina, realDelMes, costoPuesto, nominaPeriodo, plantillaVigente, PCT_PROVISION, PROVISION_NOMINA, provisionEmpleado, type AjusteMes, type Puesto, type NominaReal } from "@/lib/finanzas/nomina";
import { valorVigente, type Parametro } from "@/lib/finanzas/parametros";
import { acumuladoDe, anteriorDe, columnasComparativo, COLUMNAS, diasEntre, mesesDelRango, rangosPorMes, type Periodo, type Rango } from "@/lib/finanzas/periodo";
import {
  avisosSinCapturar, calcularPL, resumenCanalPL, entradaVacia, escalarMetas, INICIO_FECHA, sumarEntradas, sumarMetas,
  type ConceptoNominaPL, type ContextoMeta, type DesgloseNomina, type EntradaPL, type FilaPL, type Meta,
} from "@/lib/finanzas/pl";
import type { ColumnaPL } from "@/lib/finanzas/excel";
import { formatoAsesores, type FormatoAsesores } from "@/lib/finanzas/formatoAsesores";
import { aplicarAjustes, conDeltas, esAjustable, faltaTabla, sumarDeltas, type AjustePL, type AjusteVigente } from "@/lib/finanzas/ajustes";
import { prorratear } from "@/lib/finanzas/prorrateo";
import { costearProductos, costeo, type Categoria, type Costo, type VentaDia, type VentaProducto } from "@/lib/ventas/calculos";
import { leerTodo } from "@/lib/ventas/paginar";
import { separarRegalados, type PedidoVenta, type PiezaPedido } from "@/lib/finanzas/regalados";
import { primerError } from "@/lib/corporativo";
import { fechaMX, fechaTexto, hoyMX, pesos } from "@/lib/formato";
import { capturasTardias, esMesDeEmision, fraccionCubre, textoCubre } from "@/lib/finanzas/cubre";
import {cargarRappi} from "@/app/ventas/rappi/datos";
import {cargarUberMontos} from "@/app/ventas/uber/datos";
import {diasUber,gastosUberPL,resumenUber} from "@/lib/ventas/uber";
import {claveDia,diasConAgregador,ventasRappi} from "@/lib/ventas/rappi";
import {leerFinancierosRappi} from '@/app/banca/rappi/datos';
import {efectoPLRappi,esPedidoRappi} from '@/lib/banca/rappi';

type Fila = { sucursal_id: string | null };
type Detalle = import("@/lib/finanzas/reporteCuentas").AportacionPL[];
const de = <T extends Fila>(filas: readonly T[], id: string | null) => filas.filter((f) => f.sucursal_id === id);
const centavos = (n: number) => Math.round(n * 100) / 100;
/** Renglón del P&L donde cae una cuenta (las cuentas memo —insumos, inversiones, regalías— no son renglón: van al memo). */
const renglonDe = (cuenta: string | null) => (esCuentaMemo(cuenta) ? `memo_${cuenta}` : cuenta || "otros");
const sumarMemos = (...partes: Memos[]): Memos => Object.fromEntries(CUENTAS_MEMO.map((m) => [m, centavos(partes.reduce((t, p) => t + (p[m] ?? 0), 0))])) as Memos;
/** Textos con que se anotan las comisiones de cobro en el detalle de "Otros"; el formato de asesores las separa por estos textos. */
const TEXTO_COBRO = { dlocal: "Comisión dLocal (pagos en la app, sin Rappi)", netpay: "Comisión NetPay (terminal, sin Rappi)" } as const;
const esComisionCobro = (texto: string) => texto === TEXTO_COBRO.dlocal || texto === TEXTO_COBRO.netpay;

export type SucursalPL = { id: string; nombre: string; entrada: EntradaPL; ctx: ContextoMeta; metas: Meta[]; avisos: string[]; ajustes: AjusteVigente[] };
export type DatosPeriodo = {
  rango: Rango; porSucursal: SucursalPL[]; oficina: number;
  /** Avisos de oficina central (van en el consolidado). */
  avisosOficina: string[];
  consolidado: { entrada: EntradaPL; ctx: ContextoMeta };
  /** Llave `sucursal|renglón` → de dónde sale el monto. */
  detalle: Map<string, Detalle>;
};

/**
 * Todo lo de un rango de días: lo diario (ventas, caja chica, efectivo) filtrado por fecha, y lo que se registra por mes
 * (nómina, oficina) de cada mes que toca × la fracción de días de ese mes que entra; cada factura, por los días de su periodo (lo que cubre) que caen en el rango.
 */
export async function datosPL(supabase: SupabaseClient, rango: Rango): Promise<DatosPeriodo> {
  const { desde, hasta } = rango;
  const meses = mesesDelRango(desde, hasta);
  const mesDe = new Map(meses.map((m) => [m.mes, m]));
  const fraccionTotal = meses.reduce((t, m) => t + m.fraccion, 0);
  /** " · $30,000.00 × 7/31" si del mes de esa fecha solo entra una parte. */
  const proporcion = (f: string, completo: number) => {
    const m = mesDe.get(f.slice(0, 7));
    return m && m.fraccion < 1 ? ` · ${pesos(completo)} × ${m.dias}/${m.diasMes}` : "";
  };
  // Sin meses (periodo vacío) se consulta un mes que no existe en lugar de una lista vacía.
  const primerosDeMes = meses.length ? meses.map((m) => `${m.mes}-01`) : ["1900-01-01"];

  const res0 = await Promise.all([
    supabase.from("sucursales").select("id, nombre").order("nombre").returns<{ id: string; nombre: string }[]>(),
    supabase.from("pl_parametros").select("clave, valor, vigente_desde").returns<Parametro[]>(),
    supabase.from("nomina_plantilla").select("sucursal_id, puesto, renglon, personas, sueldo, pct_cargas, bono, vigente_desde").returns<Puesto[]>(),
    supabase.from("nomina_ajustes").select("sucursal_id, renglon, monto, concepto, mes").in("mes", primerosDeMes).returns<AjusteMes[]>(),
    supabase.from("nomina_reales").select("id, sucursal_id, mes, fuente, empleados").is("anulada_en", null).in("mes", primerosDeMes).returns<NominaReal[]>(),
    supabase.from("pl_metas").select("sucursal_id, renglon, tipo, valor").returns<(Meta & { sucursal_id: string })[]>(),
    supabase.from("pl_ajustes").select("id, sucursal_id, mes, renglon, tipo, valor, nota").is("anulado_en", null).in("mes", primerosDeMes)
      .returns<{ id: string; sucursal_id: string; mes: string; renglon: string; tipo: string; valor: number | string; nota: string }[]>(),
  ]);
  // Sin la tabla pl_ajustes (migración pendiente) se calcula sin ajustes; otro error sigue fallando.
  const res = [...res0.slice(0, 6), faltaTabla(res0[6].error) ? { data: [], error: null } : res0[6]] as unknown as typeof res0;
  const error = primerError(res);
  if (error) throw new Error(`No se pudieron cargar los datos del P&L: ${error}`);
  const sucursales = res[0].data ?? [], params = res[1].data ?? [], puestos = res[2].data ?? [], ajustes = res[3].data ?? [];
  const reales = res[4].data ?? [];
  const metas = res[5].data ?? [];
  const ajustesPL: AjusteVigente[] = (res[6].data ?? []).flatMap((a) => esAjustable(a.renglon) && (a.tipo === "tope_pct" || a.tipo === "monto")
    ? [{ id: a.id, sucursalId: a.sucursal_id, mes: a.mes, renglon: a.renglon, tipo: a.tipo, valor: Number(a.valor), nota: a.nota }] : []);

  type FacturaPL = Fila & { id: string; proveedor_id: string | null;
    uuid:string|null;uuid_manual:string|null;rfc_receptor:string;total:number;tipo: "ingreso" | "egreso"; estado: string; subtotal: number; descuento: number; cuenta_pl: string | null; serie: string | null; folio: string | null;
    nombre_emisor: string; fecha_emision: string; cubre_desde: string; cubre_hasta: string; creado_en: string; origen: "cfdi" | "manual"; factura_conceptos: { id: number; descripcion: string; importe: number; cuenta_pl: string | null }[];
  };
  const [facturasLeidas, cajaChica, cierres, arqueos, dias, desglose, ventasLeidas, catalogo, costos, datosRappi, pedidosEnCero, ordenesUber, comisiones] = await Promise.all([
    desde > hasta ? Promise.resolve([] as FacturaPL[]) : leerTodo<FacturaPL>((d, h) => supabase.from("facturas")
      .select("id, sucursal_id, proveedor_id, uuid, uuid_manual, rfc_receptor, total, tipo, estado, subtotal, descuento, cuenta_pl, serie, folio, nombre_emisor, fecha_emision, cubre_desde, cubre_hasta, creado_en, origen, factura_conceptos(id, descripcion, importe, cuenta_pl)")
      .lte("cubre_desde", hasta).gte("cubre_hasta", desde).order("id").range(d, h).returns<FacturaPL[]>()),
    leerTodo<Fila & { id:string; proveedor:string|null; uuid_cfdi:string|null; fecha: string; concepto: string; monto: number; cuenta_pl: string | null; informativo: boolean }>((d, h) => supabase.from("gastos_caja_chica")
      .select("id, sucursal_id, proveedor, uuid_cfdi, fecha, concepto, monto, cuenta_pl, informativo").is("anulado_en",null).gte("fecha", desde).lte("fecha", hasta).order("id").range(d, h)
      .returns<(Fila & { id:string; proveedor:string|null; uuid_cfdi:string|null; fecha: string; concepto: string; monto: number; cuenta_pl: string | null; informativo: boolean })[]>()),
    leerTodo<Fila & { boveda_diferencia: number }>((d, h) => supabase.from("cierres_dia").select("sucursal_id, boveda_diferencia")
      .gte("fecha", desde).lte("fecha", hasta).order("id").range(d, h).returns<(Fila & { boveda_diferencia: number })[]>()),
    leerTodo<{ diferencia: number; turnos: { sucursal_id: string; fecha: string } }>((d, h) => supabase.from("arqueos").select("diferencia, turnos!inner(sucursal_id, fecha)")
      .eq("momento", "cierre").is("anulado_en", null).gte("turnos.fecha", desde).lte("turnos.fecha", hasta).order("id").range(d, h)
      .returns<{ diferencia: number; turnos: { sucursal_id: string; fecha: string } }[]>()),
    leerTodo<VentaDia & { id: string; importacion_id: string }>((d, h) => supabase.from("ventas_dia").select("id, importacion_id, sucursal_id, fecha, pedidos, total, efectivo, tarjeta, en_linea, iva, venta_m2")
      .gte("fecha", desde).lte("fecha", hasta).order("sucursal_id").order("fecha").range(d, h).returns<(VentaDia & { id: string; importacion_id: string })[]>()),
    leerTodo<{ ventas_dia_id: string; total: number; tarjeta: number; en_linea: number }>((d, h) => supabase.from("ventas_dia_desglose")
      .select("ventas_dia_id, total, tarjeta, en_linea, ventas_dia!inner(fecha)").eq("tipo", "agregador")
      .gte("ventas_dia.fecha", desde).lte("ventas_dia.fecha", hasta).order("ventas_dia_id").range(d, h)
      .returns<{ ventas_dia_id: string; total: number; tarjeta: number; en_linea: number }[]>()),
    leerTodo<VentaProducto>((d, h) => supabase.from("ventas_producto").select("sucursal_id, fecha, dodo_id, nombre, cantidad, importe, importe_sin_descuento")
      .gte("fecha", desde).lte("fecha", hasta).order("sucursal_id").order("fecha").order("dodo_id").range(d, h).returns<VentaProducto[]>()),
    leerTodo<{ dodo_id: number; categoria: Categoria | null }>((d, h) => supabase.from("productos_venta").select("dodo_id, categoria").order("dodo_id").range(d, h)
      .returns<{ dodo_id: number; categoria: Categoria | null }[]>()),
    leerTodo<Costo & { dodo_id: number }>((d, h) => supabase.from("costos_producto").select("dodo_id, costo, vigente_desde").lte("vigente_desde", hasta)
      .order("dodo_id").order("vigente_desde").range(d, h).returns<(Costo & { dodo_id: number })[]>()),
    cargarRappi(supabase,null,desde,hasta),
    leerTodo<PedidoVenta>((d, h) => supabase.from("pedidos").select("dodo_id, sucursal_id, fecha, hora, total, total_sin_descuento, promocion")
      .eq("total", 0).gt("total_sin_descuento", 0).gte("fecha", desde).lte("fecha", hasta).order("dodo_id").range(d, h).returns<PedidoVenta[]>()),
    cargarUberMontos(supabase,null,desde,hasta),
    // Solo afinan el aviso de duplicados: si no se pueden leer, el P&L carga igual y el aviso sale como antes.
    leerTodo<{ factura_creada_id: string }>((d, h) => supabase.from("banca_conciliaciones").select("factura_creada_id")
      .eq("tipo", "comision_bancaria").is("anulada_en", null).order("id").range(d, h).returns<{ factura_creada_id: string }[]>())
      .catch((e: unknown): { factura_creada_id: string }[] => { console.error("P&L: no se pudieron leer las comisiones de Banca.", e); return []; }),
  ]);
  const comisionesBanca = new Set(comisiones.map((c) => c.factura_creada_id));
  // Pedidos regalados (cobrados en $0 con precio de lista): no son venta; el costo de sus piezas va a Marketing.
  const piezasEnCero: PiezaPedido[] = [];
  for (let i = 0; i < pedidosEnCero.length; i += 200) {
    const ids = pedidosEnCero.slice(i, i + 200).map((p) => p.dodo_id);
    piezasEnCero.push(...await leerTodo<PiezaPedido>((d, h) => supabase.from("pedido_productos").select("pedido_id, dodo_id, nombre, precio, precio_sin_descuento")
      .in("pedido_id", ids).order("pedido_id").order("renglon").range(d, h).returns<PiezaPedido[]>()));
  }
  const { ventas, regalados } = separarRegalados(ventasLeidas, pedidosEnCero, piezasEnCero);
  const [conciliaciones,datosMerma,financieros] = await Promise.all([leerConciliaciones(supabase,desde,hasta),datosMermas(supabase,desde,hasta),leerFinancierosRappi(supabase)]);
  const mermasValoradas = valorarMermas(datosMerma.filas,datosMerma.costos);
  const diasConciliados = aplicarConciliaciones(dias,conciliaciones.filas);
  // cargarRappi ya marca sumar=false en los días con venta de agregador en Dodo IS, así que rappi solo trae los demás días.
  const rappi=ventasRappi(datosRappi.ordenes,datosRappi.catalogo),cubiertosDodo=diasConAgregador(datosRappi.agregador);
  const avisosFin=new Map<string,string[]>();
  const finAplicables=financieros.filter(f=>{
    const cubre=(fecha:string)=>fecha>=f.desde&&fecha<=f.hasta&&fecha>=desde&&fecha<=hasta;
    // Órdenes excluidas a mano en días que Dodo IS no cubre: no se sabe de dónde sale su venta, así que el reporte espera.
    const conflicto=datosRappi.ordenes.some(o=>o.sucursal_id===f.sucursal_id&&cubre(o.fecha)&&!o.sumar&&!o.enDodo&&o.estado==='Finalizado');
    const cfdiInvalido= facturasLeidas.some(x=>f.reporte.facturasComision?.some(c=>c.uuid===x.uuid?.toLowerCase()&&(x.rfc_receptor!==f.rfc||x.sucursal_id!==f.sucursal_id||x.tipo!=='ingreso'||x.estado==='cancelada'||Math.abs(Number(x.total)-c.total)>.01)));
    const cfdiSinVinculo=facturasLeidas.some(x=>x.sucursal_id===f.sucursal_id&&x.rfc_receptor===f.rfc&&x.estado!=='cancelada'&&/rappi/i.test(x.nombre_emisor??'')&&x.cubre_desde<=f.hasta&&x.cubre_hasta>=f.desde&&!f.reporte.uuidsComision.includes(x.uuid?.toLowerCase()??''));
    if(conflicto||cfdiInvalido||cfdiSinVinculo){avisosFin.set(f.sucursal_id,[...(avisosFin.get(f.sucursal_id)??[]),`Reporte financiero ${f.archivo} pendiente: ${conflicto?'hay órdenes Rappi excluidas a mano en días sin venta de agregador en Dodo IS; revisa su fuente antes de aplicarlo':cfdiSinVinculo?'hay un documento de Rappi en Compras sin UUID vinculado en este reporte; revisa su relación para no duplicar gastos':'el CFDI de comisión no coincide en empresa, sucursal, estado o importe'}. Se conserva el cálculo anterior para ese reporte.`]);return false;}
    return true;
  });
  const cfdisFin=new Set(finAplicables.flatMap(f=>f.reporte.uuidsComision));

  // Cada factura entra por los días de su periodo que caen en el rango, repartida entre sus conceptos (con su cuenta, o la de la factura).
  const facturas = facturasLeidas
    .filter(x=>!x.uuid||!cfdisFin.has(x.uuid.toLowerCase()))
    .map((x) => ({ ...x, conceptos: x.factura_conceptos, parte: fraccionCubre({ desde: x.cubre_desde, hasta: x.cubre_hasta }, rango) }))
    .filter((x) => x.parte.dias > 0);
  const fraccionDe = (x: (typeof facturas)[number]) => x.parte.fraccion;
  /** "2 recibos llegaron después del cierre del mes: $3,950.00." (capturados con el mes del rango ya terminado; sin insumos ni inversiones). */
  const avisoTardias = (lista: typeof facturas) => {
    const t = capturasTardias(lista.map((x) => ({
      capturada: fechaMX(x.creado_en), monto: enResultado(partesFactura(x, x.parte.fraccion)),
    })), hasta);
    return t.n ? [`${t.n} ${t.n === 1 ? "recibo llegó" : "recibos llegaron"} después del cierre del mes: ${pesos(t.monto)}.`] : [];
  };
  /** "Posible duplicado en Renta: …" — varios documentos vigentes del mismo proveedor y cuenta cubren el periodo. */
  const avisoDuplicados = (lista: typeof facturas) => documentosDuplicados(lista.map((x) => ({
    id: x.id, proveedorId: x.proveedor_id, proveedor: x.nombre_emisor, estado: x.estado, tipo: x.tipo, cuentas: partesFactura(x).map((p) => p.cuenta),
    // Convertida con XML ya es el CFDI del banco: sí debe avisar junto a las demás.
    comisionBanca: x.origen === "manual" && comisionesBanca.has(x.id),
    documento: `${x.origen === "manual" ? "gasto sin CFDI " : ""}${x.serie ? `${x.serie}-` : ""}${x.folio ?? x.uuid ?? x.uuid_manual ?? x.id.slice(0, 8)}`,
  }))).map((g) => `Posible duplicado en ${NOMBRE_CUENTA[g.cuenta as CuentaPl] ?? g.cuenta}: ${g.proveedor} tiene ${g.documentos.length} documentos vigentes que cubren este periodo (${g.documentos.join(", ")}). Revisa si una prefactura ya tiene su CFDI (sustitúyela) o si alguno corresponde a otro periodo.`);
  const vigente: Vigente = (clave, f) => valorVigente(params, clave, f);
  const agregadorDe = new Map(desglose.map((x) => [x.ventas_dia_id, x]));
  const detalle = new Map<string, Detalle>();
  const anotar = (suc: string, renglon: string, texto: string, monto: number, extra: Omit<Detalle[number], 'texto'|'monto'> = {}) => {
    if (!monto) return;
    const k = `${suc}|${renglon}`;
    detalle.set(k, [...(detalle.get(k) ?? []), { texto, monto: centavos(monto), ...extra }]);
  };
  const diasRango = diasEntre(desde, hasta);

  const porSucursal: SucursalPL[] = sucursales.map((s) => {
    const diasSuc = diasConciliados.filter((d) => d.sucursal_id === s.id);
    const diasVenta: DiaVenta[] = [...diasSuc.map((d) => {
      const ag = agregadorDe.get(d.id);
      return {
        fecha: d.fecha, total: Number(d.total), iva: Number(d.iva), tarjeta: Number(d.tarjeta), en_linea: Number(d.en_linea),
        agregador: { total: Number(ag?.total ?? 0), tarjeta: Number(ag?.tarjeta ?? 0), en_linea: Number(ag?.en_linea ?? 0) },
      };
    }),...rappi.dias.filter(d=>d.sucursal_id===s.id).map(d=>({...d,agregador:{total:d.total,tarjeta:0,en_linea:d.total}}))];
    // Uber Eats: venta del portal (subtotal con IVA). Sin tarjeta ni en línea (no pasa por dLocal ni NetPay) y sin agregador
    // (de ahí sale la comisión de Rappi); su comisión va aparte, del portal.
    const uberSuc=ordenesUber.filter(o=>o.sucursal_id===s.id),diasUberSuc=diasUber(uberSuc);
    const diasVentaUber:DiaVenta[]=diasUberSuc.map(d=>({fecha:d.fecha,total:d.total,iva:d.iva,tarjeta:0,en_linea:0,agregador:{total:0,tarjeta:0,en_linea:0}}));
    diasVenta.push(...diasVentaUber);
    const fin=finAplicables.filter(f=>f.sucursal_id===s.id),efecto=efectoPLRappi(fin.map(f=>f.reporte),desde,hasta);
    // Días en que Dodo IS ya trae la venta de agregador: la venta sale de Dodo IS y del reporte financiero solo se usan
    // comisión, excedente DAR, ingresos fuera de base y ajustes. En los demás días la base del reporte sustituye al portal.
    const enDodo=(fecha:string)=>cubiertosDodo.has(claveDia(s.id,fecha));
    const movsFin=fin.flatMap(f=>f.reporte.movimientos).filter(m=>m.fecha>=desde&&m.fecha<=hasta),movsFinVenta=movsFin.filter(m=>!enDodo(m.fecha));
    const baseFin=centavos(movsFinVenta.reduce((t,m)=>t-m.retencionIva/.08,0));
    const historicoCubierto=rappi.dias.filter(d=>d.sucursal_id===s.id&&fin.some(f=>d.fecha>=f.desde&&d.fecha<=f.hasta));
    const ventaNeta = centavos(diasVenta.reduce((t, d) => t + d.total - d.iva, 0)-historicoCubierto.reduce((t,d)=>t+d.total-d.iva,0)+baseFin);
    const ventaRappi = centavos(diasVenta.reduce((t, d) => t + d.agregador.total, 0));

    const productosDodo = ventas.filter(v => v.sucursal_id === s.id);
    const productosRappi = rappi.productos.filter(v => v.sucursal_id === s.id);
    const diasRappi = rappi.dias.filter(d => d.sucursal_id === s.id);
    const renglonesDodo = costearProductos(productosDodo, diasSuc, catalogo, costos);
    const renglonesRappi = costearProductos(productosRappi, diasRappi, catalogo, costos);
    const canales = {
      dodo: resumenCanalPL(diasSuc, productosDodo, costeo(renglonesDodo).total.costo),
      rappi: resumenCanalPL(diasRappi, productosRappi, costeo(renglonesRappi).total.costo),
      // La venta es el subtotal (precio de menú, sin descuento): bruta = neta. Sin costeo hasta ligar sus productos.
      ...(uberSuc.length ? { uber: { ...resumenCanalPL(diasUberSuc, [], 0), bruta: centavos(diasUberSuc.reduce((t, d) => t + d.total, 0)), brutaSinIva: centavos(diasUberSuc.reduce((t, d) => t + d.total - d.iva, 0)), pedidos: resumenUber(uberSuc).pedidos } } : {}),
    };
    canales.rappi.neta=centavos(canales.rappi.neta-historicoCubierto.reduce((t,d)=>t+d.total-d.iva,0)+baseFin);
    // Pedidos para el ticket promedio: los del día en Dodo IS y las órdenes Rappi finalizadas que suman como canal propio.
    canales.dodo.pedidos = diasSuc.reduce((t, d) => t + Number(d.pedidos ?? 0), 0);
    canales.rappi.pedidos = datosRappi.ordenes.filter((o) => o.sucursal_id === s.id && o.sumar && o.estado === "Finalizado" && o.fecha >= desde && o.fecha <= hasta).length;
    // Con reporte financiero la neta ya no sale de los días: la bruta sin IVA no se puede prorratear por día (Pendiente)…
    if(fin.length||historicoCubierto.length||baseFin!==0)canales.rappi.brutaSinIva=null;
    // …salvo que se tome del reporte: su Venta Bruta y el importe de productos de los días sin reporte llevan IVA del 16 %.
    if(fin.length){const diasFuera=datosRappi.ordenes.filter(o=>o.sucursal_id===s.id&&o.sumar&&o.estado==='Finalizado'&&!fin.some(f=>o.fecha>=f.desde&&o.fecha<=f.hasta));canales.rappi.bruta=centavos(diasFuera.reduce((t,o)=>t+Number(o.bruto),0)+movsFinVenta.reduce((t,m)=>t+m.bruta,0));canales.rappi.brutaSinIva=centavos(canales.rappi.bruta/1.16);}
    const renglones = [...renglonesDodo, ...renglonesRappi];
    const c = costeo(renglones);
    anotar(s.id, "alimento", `Costo teórico de ${renglones.reduce((t, r) => t + r.cantidad, 0)} piezas vendidas (receta + periférico)`, c.total.costo);
    const regalos = regalados.filter((p) => p.sucursal_id === s.id).map((p) => ({ p, c: costeo(costearProductos(p.renglones, diasSuc, catalogo, costos)) }));
    for (const { p, c } of regalos)
      anotar(s.id, "marketing", `Pedido regalado en Dodo IS · ${p.piezas} ${p.piezas === 1 ? "pieza" : "piezas"} · ${p.promocion ?? "sin promoción"}`, c.total.costo,
        { nota: `${fechaTexto(p.fecha)} ${p.hora} · precio de lista ${pesos(p.precioLista)} · costo teórico (receta + periférico)` });
    const marketingRegalos = centavos(regalos.reduce((t, x) => t + x.c.total.costo, 0));
    const regalosSinCosto = regalos.reduce((t, x) => t + x.c.sinCosto.reduce((u, y) => u + y.piezas, 0), 0);

    for (const [canal, nombre] of [["dodo", "Dodo IS / POS"], ["rappi", "Rappi"], ["uber", "Uber Eats"]] as const) {
      const c = canales[canal];
      if (!c) continue;
      anotar(s.id, `venta_neta_${canal}`, canal==='rappi'&&fin.length?`${nombre} · base del reporte financiero + días sin reporte, sin IVA`:`${nombre} · después de descuentos, sin IVA`, c.neta,canal==='rappi'&&fin.length?{href:'/banca?vista=rappi'}:{});
      anotar(s.id, `alimento_${canal}`, `${nombre} · costo teórico de las piezas vendidas`, c.alimento);
    }
    const merma = mermaParaPL(mermasValoradas.filter(r=>r.sucursal_id===s.id),datosMerma.dias.filter(d=>d.sucursal_id===s.id),desde,hasta);
    for (const r of [...merma.productos,...merma.insumosFilas].filter(r=>r.costo_pl!==null)) {
      const origen = datosMerma.dias.find(d=>d.sucursal_id===s.id&&d.fecha===r.fecha);
      const detalle={href:`/finanzas/mermas?mes=${r.fecha.slice(0,7)}&sucursal=${s.id}`,nota:`${r.fecha} · ${r.cantidad} ${r.unidad} · ${r.fuente_costo} · ${origen?.archivo??"Reporte importado"}`};
      anotar(s.id,"merma",r.nombre,Number(r.costo_pl),detalle);
      anotar(s.id,r.tipo==="producto"?"merma_productos":"merma_insumos",r.nombre,Number(r.costo_pl),detalle);
    }
    // Bajas con razón Marketing en Dodo IS (producto regalado): gasto de Marketing, no merma.
    for (const r of merma.marketingFilas.filter(r=>r.costo_pl!==null))
      anotar(s.id,"marketing",`Producto regalado (baja Marketing en Dodo IS) · ${r.nombre}`,Number(r.costo_pl),{href:`/finanzas/mermas?mes=${r.fecha.slice(0,7)}&sucursal=${s.id}`,nota:`${r.fecha} · ${r.cantidad} ${r.unidad} · ${r.fuente_costo}`});
    const facturasSuc = de(facturas, s.id);
    const f = facturasAGastos(facturasSuc, fraccionDe);
    for (const x of facturasSuc) {
      const conceptos=x.conceptos.filter(c=>Number(c.importe)>0);
      partesFactura(x,x.parte.fraccion).forEach((p,i)=>anotar(s.id,renglonDe(p.cuenta),
        `${x.tipo==='egreso'?'Nota de crédito':x.origen==='manual'?'Gasto sin CFDI':'Factura'} ${x.serie??''}${x.folio??''} · ${p.concepto??x.nombre_emisor}`,p.monto,
        {href:`/compras/facturas/${x.id}`,clave:conceptos[i]?`concepto:${conceptos[i].id}`:`factura:${x.id}`,fecha:x.fecha_emision,proveedor:x.nombre_emisor,uuid:x.uuid??x.uuid_manual,rfc:x.rfc_receptor,
         nota:`Cubre ${textoCubre({desde:x.cubre_desde,hasta:x.cubre_hasta})} · ${x.parte.dias}/${x.parte.total} días · base sin IVA distribuida desde subtotal menos descuento`}));
    }
    const cc = de(cajaChica, s.id);
    const caja = facturasAGastos(cc.map((g) => ({ tipo: "ingreso" as const, estado: "pagada", subtotal: Number(g.monto), descuento: 0, cuenta_pl: g.cuenta_pl })));
    for (const g of cc) anotar(s.id, renglonDe(g.cuenta_pl), `Gasto${g.informativo?" informativo · ya pagado":""} · ${g.concepto} · ${g.fecha}${g.cuenta_pl ? "" : " · sin cuenta"}`, Number(g.monto),{clave:`gasto:${g.id}`,fecha:g.fecha,proveedor:g.proveedor??undefined,uuid:g.uuid_cfdi,href:"/caja-chica",nota:g.informativo?"Informativo: ya cuadrado en corte; no vuelve a descontar efectivo":undefined});

    const nomina = nominaPeriodo(puestos, ajustes, s.id, meses, reales);
    const nominaDesglose: DesgloseNomina = { cocina: {}, gerencia: {} };
    for (const m of meses) {
      const real = realDelMes(reales, s.id, m.mes);
      if (real) {
        for (const e of real.empleados) for (const [clave, nombre] of Object.entries(conceptosNomina)) {
          const monto = Number(e[clave as keyof typeof conceptosNomina] ?? 0);
          if (!monto) continue;
          const extra = { href: `/finanzas/nomina?mes=${m.mes}`, nota: `${real.fuente}${e.nota ? ` · ${e.nota}` : ""}` };
          const texto = `${e.nombre} · ${e.puesto} · ${nombre}${proporcion(m.mes, monto)}`;
          anotar(s.id, `nomina_${e.renglon}`, texto, monto * m.fraccion, extra);
          // El ajuste del reporte no tiene concepto propio: cae en «Ajustes y plantilla estimada».
          const concepto: ConceptoNominaPL = clave === "ajuste" ? "otros" : clave as ConceptoNominaPL;
          anotar(s.id, `nomina_${e.renglon}_${concepto}`, texto, monto * m.fraccion, extra);
          if (concepto !== "otros") nominaDesglose[e.renglon][concepto] = (nominaDesglose[e.renglon][concepto] ?? 0) + monto * m.fraccion;
        }
        // Aguinaldo y prima vacacional se provisionan cada mes sobre el sueldo del reporte (ver PROVISION_NOMINA).
        for (const e of real.empleados) {
          const monto = provisionEmpleado(e);
          if (!monto) continue;
          const texto = `${e.nombre} · ${e.puesto} · Provisión aguinaldo y prima vacacional (${(PCT_PROVISION * 100).toFixed(2)} % del sueldo)${proporcion(m.mes, monto)}`;
          const extra = { href: `/finanzas/nomina?mes=${m.mes}`, nota: `${PROVISION_NOMINA.aguinaldoDias} días de aguinaldo + ${PROVISION_NOMINA.primaVacacional * 100} % de prima sobre ${PROVISION_NOMINA.vacacionesDias} días de vacaciones, entre 365 días` };
          anotar(s.id, `nomina_${e.renglon}`, texto, monto * m.fraccion, extra);
          anotar(s.id, `nomina_${e.renglon}_provision`, texto, monto * m.fraccion, extra);
          nominaDesglose[e.renglon].provision = (nominaDesglose[e.renglon].provision ?? 0) + monto * m.fraccion;
        }
      }
      for (const p of real ? [] : plantillaVigente(puestos, s.id, m.fin)) {
        const texto = `${p.puesto} · ${p.personas} × (${pesos(Number(p.sueldo))} + ${(Number(p.pct_cargas) * 100).toFixed(2)} % de cargas${Number(p.bono) ? ` + bono ${pesos(Number(p.bono))}` : ""})${proporcion(m.mes, costoPuesto(p))}`;
        anotar(s.id, `nomina_${p.renglon}`, texto, costoPuesto(p) * m.fraccion);
        anotar(s.id, `nomina_${p.renglon}_otros`, `Plantilla estimada · ${texto}`, costoPuesto(p) * m.fraccion);
      }
      for (const a of de(ajustes, s.id).filter((a) => a.mes.slice(0, 7) === m.mes)) {
        anotar(s.id, `nomina_${a.renglon}`, `Ajuste · ${a.concepto}${proporcion(m.mes, Number(a.monto))}`, Number(a.monto) * m.fraccion);
        anotar(s.id, `nomina_${a.renglon}_otros`, `Ajuste · ${a.concepto}${proporcion(m.mes, Number(a.monto))}`, Number(a.monto) * m.fraccion);
      }
    }
    for (const r of ["cocina", "gerencia"] as const) for (const c of Object.keys(nominaDesglose[r]) as ConceptoNominaPL[]) nominaDesglose[r][c] = centavos(nominaDesglose[r][c] ?? 0);

    const uberPL = gastosUberPL(uberSuc), promoUber = centavos(uberPL.promo / 1.16);
    const comisionRappiSuc = centavos(comisionRappi(diasVenta.filter(d=>!fin.some(f=>d.fecha>=f.desde&&d.fecha<=f.hasta)), vigente)+efecto.comision);
    const agregadores = centavos(comisionRappiSuc + uberPL.comision);
    anotar(s.id, "agregadores", 'Comisión Rappi: reportes financieros por lote + estimación de días sin reporte', comisionRappiSuc);
    anotar(s.id, "agregadores", "Comisión Uber Eats del portal: 15 % + cargo por oferta − ajuste de marketing", uberPL.comision, { href: `/ventas/delivery?agregador=uber&desde=${desde}&hasta=${hasta}&sucursal=${s.id}` });
    anotar(s.id, "marketing_agregadores", "Promociones de Uber Eats pagadas por el restaurante, sin IVA", promoUber, { href: `/ventas/delivery?agregador=uber&desde=${desde}&hasta=${hasta}&sucursal=${s.id}` });
    anotar(s.id, "otros", "Uber Eats · otros conceptos del portal", uberPL.otros, { href: `/ventas/delivery?agregador=uber&desde=${desde}&hasta=${hasta}&sucursal=${s.id}` });
    anotar(s.id,'rappi_fuera_base','Reporte Rappi: ingresos fuera de base de retención',efecto.fueraBase);
    anotar(s.id,'rappi_excedente','Excedente DAR del lote completo, sin IVA',efecto.excedente);
    anotar(s.id,'rappi_ajustes','Compensaciones y costo de canceladas del reporte',efecto.ajustes);
    const basesFin=new Map<string,number>();for(const m of movsFinVenta)basesFin.set(m.fecha,(basesFin.get(m.fecha)??0)-m.retencionIva/.08);
    // Días con venta neta para regalías y Shared Services (con reporte financiero de Rappi, su base sustituye esos días).
    const diasRegalias = [...diasVenta.filter((d,i)=>i<diasSuc.length||i>=diasVenta.length-diasVentaUber.length||!fin.some(f=>d.fecha>=f.desde&&d.fecha<=f.hasta)),...[...basesFin].map(([fecha,base])=>({fecha,total:base,iva:0,tarjeta:0,en_linea:0,agregador:{total:0,tarjeta:0,en_linea:0}}))];
    const regaliasPeriodo = regalias(diasRegalias, vigente);
    anotar(s.id, "regalias", `Venta neta ${pesos(ventaNeta)} × regalías vigentes`, regaliasPeriodo);
    // Shared Services (Master Sitru): mismos días y misma base que las regalías, con su propio % (desde noviembre 2026).
    const sharedPeriodo = sharedServices(diasRegalias, vigente);
    anotar(s.id, "shared_services", `Venta neta ${pesos(ventaNeta)} × Shared Services vigente (Master Sitru)`, sharedPeriodo);
    const cobro = comisionesCobro(diasVenta, vigente);
    anotar(s.id, "otros", TEXTO_COBRO.dlocal, cobro.dlocal);
    anotar(s.id, "otros", TEXTO_COBRO.netpay, cobro.netpay);
    // Neto: un sobrante compensa un faltante del mismo periodo.
    const arqueosSuc = arqueos.filter((a) => a.turnos.sucursal_id === s.id);
    const brutos = faltantesDe([
      ...arqueosSuc.map((a) => Number(a.diferencia)),
      ...de(cierres, s.id).map((x) => Number(x.boveda_diferencia ?? 0)),
    ]);
    anotar(s.id, "otros", "Faltantes de efectivo, neto (arqueos de cierre y bóveda)", brutos);
    // Lo que la conciliación de Dodo IS pasó de efectivo a tarjeta o en línea no es faltante: se resta, topado al faltante de cada día.
    const importados = new Map(dias.map((d) => [d.id, Number(d.efectivo)]));
    const reclasificados = cobrosReclasificados(
      arqueosSuc.map((a) => ({ fecha: a.turnos.fecha, diferencia: Number(a.diferencia) })),
      diasSuc.map((d) => ({ fecha: d.fecha, importado: importados.get(d.id) ?? Number(d.efectivo), conciliado: Number(d.efectivo) })),
    );
    anotar(s.id, "otros", "Cobros con tarjeta registrados como efectivo (conciliación Dodo IS)", -reclasificados.total, {
      href: "/ventas/conciliacion", nota: reclasificados.porDia.map((x) => `${fechaTexto(x.fecha)}: ${pesos(x.monto)}`).join(" · "),
    });
    const faltantes = centavos(brutos - reclasificados.total);
    const presentes=new Set(datosRappi.ordenes.filter(o=>o.sucursal_id===s.id&&o.estado==='Finalizado').map(o=>o.rappi_id));
    const sinDetalleFin=movsFinVenta.filter(m=>esPedidoRappi(m)&&!['canceled','canceled_with_charge'].includes(m.estado)&&!presentes.has(m.orden)).length;
    const historicoSinFin=rappi.dias.some(d=>d.sucursal_id===s.id&&!fin.some(f=>d.fecha>=f.desde&&d.fecha<=f.hasta));

    const entrada: EntradaPL = {
      ...entradaVacia(), canales,
      rappiFueraBase:efecto.fueraBase,rappiExcedente:efecto.excedente,rappiAjustes:efecto.ajustes,
      rappiPendiente:efecto.provisional||sinDetalleFin>0||historicoSinFin||avisosFin.has(s.id),
      ventaNeta, descuentos: centavos(renglones.reduce((t, r) => t + r.importe_sin_descuento - r.importe, 0)-datosRappi.ordenes.filter(o=>o.sucursal_id===s.id&&o.sumar&&o.estado==='Finalizado'&&fin.some(f=>o.fecha>=f.desde&&o.fecha<=f.hasta)).reduce((t,o)=>t+Number(o.bruto)-Number(o.subtotal_restaurante),0)-movsFinVenta.reduce((t,m)=>t+m.aliado+m.dar,0)),
      alimento: c.total.costo, merma: merma.monto===null&&merma.insumosMonto===null?null:centavos((merma.monto??0)+(merma.insumosMonto??0)), mermaPendiente: merma.parcial||merma.insumosParcial,
      mermaProductos:merma.monto,mermaInsumos:merma.insumosMonto,mermaProductosPendiente:merma.parcial,mermaInsumosPendiente:merma.insumosParcial,
      nomina: { cocina: nomina.cocina, gerencia: nomina.gerencia }, nominaDesglose,
      gastos: sumarGastos(f.gastos, caja.gastos, merma.marketing ? { marketing: merma.marketing } : {}, marketingRegalos ? { marketing: marketingRegalos } : {}, promoUber ? { marketing_agregadores: promoUber } : {}, uberPL.otros ? { otros: uberPL.otros } : {}), sinCuenta: centavos(f.sinCuenta + caja.sinCuenta),
      agregadores, uberComision: uberPL.comision, uberPromo: promoUber, comisionesCobro: cobro.total, faltantes, regalias: regaliasPeriodo, sharedServices: sharedPeriodo, memos: sumarMemos(f.memos, caja.memos),
    };

    const avisos: string[] = [];
    avisos.push(...avisosFin.get(s.id)??[]);
    if(fin.length){avisos.push('Rappi: reporte financiero aplicado. La venta usa la base de retención; fuera de base, excedente DAR y ajustes se muestran separados. Retenciones e IVA de comisiones no son gasto. La comisión del lote se reparte por la comisión bruta de cada día; los UUID de comisión identificados se excluyen del gasto general para no duplicarlos.');if(efecto.provisional)avisos.push('Rappi: hay movimientos sin paidlot; comisión y excedente son provisionales hasta su asignación.');if(sinDetalleFin)avisos.push(`Rappi: ${sinDetalleFin} órdenes financieras sin productos en el historial; su costo queda pendiente y el resultado es provisional.`);
      const diasDodoFin=new Set(movsFin.filter(m=>enDodo(m.fecha)).map(m=>m.fecha)).size;
      if(diasDodoFin)avisos.push(`Rappi: en ${diasDodoFin} ${diasDodoFin===1?'día':'días'} del reporte la venta de agregador ya viene en Dodo IS; ahí la venta sale de Dodo IS y del reporte solo entran comisión, excedente DAR, ingresos fuera de base y ajustes.`);}
    for (const m of meses) if (!realDelMes(reales, s.id, m.mes) && plantillaVigente(puestos, s.id, m.fin).length) avisos.push(`Nómina ${m.mes}: se usa plantilla estimada; falta capturar el desglose real del mes.`);
    // El aguinaldo y la prima ya se provisionan cada mes: cuando se pagan, el reporte los trae en «bonos» y se contarían dos veces.
    for (const m of meses) if (m.mes.endsWith("-12") && realDelMes(reales, s.id, m.mes)) avisos.push(`Nómina ${m.mes}: el aguinaldo ya se provisionó mes a mes; si el reporte lo trae en bonos, descuéntalo con un ajuste de nómina para no contarlo dos veces.`);
    if(merma.sinImportar)avisos.push(`Mermas: faltan ${merma.sinImportar} días por importar; el resultado es provisional.`);
    if(merma.sinCobertura)avisos.push(`Mermas: ${merma.sinCobertura} días sin cobertura confirmada de productos terminados. Reimporta el reporte completo; el resultado es provisional.`);
    if(merma.sinCosto)avisos.push(`Mermas: ${merma.sinCosto} renglones de productos sin costo confirmado quedan pendientes y fuera del monto conocido; el resultado es provisional.`);
    if(merma.sinCostoInsumos)avisos.push(`Mermas: ${merma.sinCostoInsumos} renglones de insumos sin costo quedan pendientes y fuera del monto conocido; el resultado es provisional.`);
    if(merma.marketingSinCosto)avisos.push(`Marketing: ${merma.marketingSinCosto} productos regalados (baja Marketing en Dodo IS) sin costo conocido quedan fuera del renglón.`);
    for (const c of conciliaciones.filas.filter(c=>c.sucursal_id===s.id)) {
      avisos.push(`Conciliación manual ${c.fecha}: ${c.motivo}${c.conciliar_productos?" · diferencia de productos justificada":""}.`);
    }
    if(historicoSinFin)avisos.push("Días Rappi sin reporte financiero: se conserva el subtotal restaurante y la comisión estimada; resultado provisional.");
    if(diasVenta.some(d=>d.agregador.total>0)&&rappi.dias.some(r=>r.sucursal_id===s.id&&diasSuc.some(d=>d.fecha===r.fecha&&Number(agregadorDe.get(d.id)?.total??0)>0)))avisos.push("Hay ventas de agregador en Dodo IS y órdenes Rappi importadas para los mismos días. Revisa su fuente en Ventas → Rappi para evitar duplicados.");
    if (diasSuc.length < diasRango) avisos.push(`Faltan ${diasRango - diasSuc.length} días de ventas por importar; los % son sobre lo importado.`);
    if (uberSuc.length) avisos.push(`Uber Eats: ${resumenUber(uberSuc).pedidos} pedidos suman a la venta con el subtotal del portal. Su alimento aún no se costea (falta ligar sus productos al catálogo), así que el margen de esos pedidos sale alto. La comisión se toma como la reporta el portal; si capturas en Compras la factura de comisiones de Uber Eats, no la cargues a «Comisión de agregadores» para no duplicarla.`);
    if (c.sinCosto.length) avisos.push(`${c.sinCosto.length} productos vendidos sin costo quedan fuera del alimento.`);
    if (regalosSinCosto) avisos.push(`Marketing: ${regalosSinCosto} ${regalosSinCosto === 1 ? "pieza regalada" : "piezas regaladas"} (pedidos en $0 de Dodo IS) sin costo conocido quedan fuera del renglón.`);
    const sinCuenta = facturasSuc.filter((x) => partesFactura(x).some((p) => !p.cuenta)).length;
    if (sinCuenta) avisos.push(`${sinCuenta} facturas sin cuenta del P&L (van a Otros).`);
    avisos.push(...avisoTardias(facturasSuc));
    avisos.push(...avisoDuplicados(facturasSuc));
    if (fraccionTotal > 0 && !nomina.plantilla.cocina && !nomina.plantilla.gerencia) avisos.push("Sin plantilla de nómina para este periodo.");
    return {
      id: s.id, nombre: s.nombre, entrada, ctx: { ventaNeta, ventaRappi, plantilla: nomina.plantilla },
      metas: escalarMetas(metas.filter((m) => m.sucursal_id === s.id), fraccionTotal), avisos,
      ajustes: ajustesPL.filter((a) => a.sucursalId === s.id),
    };
  });

  // Oficina central: facturas sin sucursal (sin memos), gastos del mes y nómina de oficina, por fracción; se reparte por venta neta.
  const facturasOf = de(facturas, null);
  const fOf = facturasAGastos(facturasOf, fraccionDe);
  const sinCuentaOf = facturasOf.filter((x) => partesFactura(x).some((p) => !p.cuenta)).length;
  const avisosOficina = [
    ...(sinCuentaOf ? [`Oficina central: ${sinCuentaOf} facturas sin sucursal ni cuenta del P&L (se reparten como gasto de oficina).`] : []),
    ...avisoTardias(facturasOf).map((a) => `Oficina central: ${a}`),
    ...avisoDuplicados(facturasOf).map((a) => `Oficina central: ${a}`),
  ];
  const nOf = nominaPeriodo(puestos, ajustes, null, meses, reales);
  const oficina = centavos(Object.values(fOf.gastos).reduce((t, v) => t + v, 0) + fOf.sinCuenta + nOf.cocina + nOf.gerencia);
  const reparto = prorratear(oficina, new Map(porSucursal.map((s) => [s.id, s.entrada.ventaNeta])));
  for (const s of porSucursal) {
    s.entrada.oficina = reparto.get(s.id) ?? 0;
    const proporcionOficina=oficina?s.entrada.oficina/oficina:0;
    for(const x of facturasOf){
      const conceptos=x.conceptos.filter(c=>Number(c.importe)>0);
      partesFactura(x,x.parte.fraccion).forEach((p,i)=>{
        if(esCuentaMemo(p.cuenta))return;
        anotar(s.id,'oficina',`Oficina · ${x.serie??''}${x.folio??''} · ${p.concepto??x.nombre_emisor}`,p.monto*proporcionOficina,
          {clave:conceptos[i]?`concepto:${conceptos[i].id}`:`factura:${x.id}`,fecha:x.fecha_emision,proveedor:x.nombre_emisor,uuid:x.uuid??x.uuid_manual,rfc:x.rfc_receptor,
           href:`/compras/facturas/${x.id}`,nota:`Devengado por cobertura y reparto de oficina según venta neta: ${(proporcionOficina*100).toFixed(4)} %`});
      });
    }
    anotar(s.id,'oficina','Nómina de oficina prorrateada',(nOf.cocina+nOf.gerencia)*proporcionOficina,{href:'/finanzas/nomina'});
  }

  const entrada = { ...sumarEntradas(porSucursal.map((s) => s.entrada)), oficina };
  entrada.memos = sumarMemos(entrada.memos, fOf.memos);
  const ctx: ContextoMeta = {
    ventaNeta: entrada.ventaNeta,
    ventaRappi: centavos(porSucursal.reduce((t, s) => t + s.ctx.ventaRappi, 0)),
    plantilla: {
      cocina: centavos(porSucursal.reduce((t, s) => t + s.ctx.plantilla.cocina, 0)),
      gerencia: centavos(porSucursal.reduce((t, s) => t + s.ctx.plantilla.gerencia, 0)),
    },
  };
  return { rango, porSucursal, oficina, avisosOficina, consolidado: { entrada, ctx }, detalle };
}

/** Ajustes de una sucursal en el periodo: los deltas sobre su entrada y la lista con el nombre de la sucursal. */
function ajustesDe(d: DatosPeriodo, s: SucursalPL) {
  const r = aplicarAjustes(calcularPL(s.entrada, s.metas, s.ctx), s.entrada, s.ajustes, mesesDelRango(d.rango.desde, d.rango.hasta));
  return { deltas: r.deltas, lista: r.lista.map((a): AjustePL => ({ ...a, sucursal: s.nombre })) };
}

/** P&L de una sucursal (o consolidado si no hay o no existe) en un periodo ya cargado; `ajustado` solo si hay ajustes en el periodo. */
export function vistaPL(d: DatosPeriodo, sucursalId: string | undefined) {
  const suc = d.porSucursal.find((s) => s.id === sucursalId) ?? null;
  if (suc) {
    const filas = calcularPL(suc.entrada, suc.metas, suc.ctx);
    const a = ajustesDe(d, suc);
    const entradaAj = conDeltas(suc.entrada, a.deltas);
    return {
      suc, titulo: suc.nombre, entrada: suc.entrada, filas, avisos: [...avisosSinCapturar(filas), ...suc.avisos],
      ajustado: a.lista.length ? { entrada: entradaAj, filas: calcularPL(entradaAj, suc.metas, suc.ctx), lista: a.lista } : null,
    };
  }
  // En el consolidado, los costos fijos sin capturar se avisan por sucursal (ahí es donde falta capturarlos).
  const porSucursal = d.porSucursal.flatMap((s) =>
    [...avisosSinCapturar(calcularPL(s.entrada, s.metas, s.ctx)), ...s.avisos].map((a) => `${s.nombre}: ${a}`));
  const metas = sumarMetas(d.porSucursal);
  const ajs = d.porSucursal.map((s) => ajustesDe(d, s));
  const lista = ajs.flatMap((a) => a.lista);
  const entradaAj = conDeltas(d.consolidado.entrada, sumarDeltas(ajs.map((a) => a.deltas)));
  return {
    suc: null, titulo: "Consolidado", entrada: d.consolidado.entrada,
    filas: calcularPL(d.consolidado.entrada, metas, d.consolidado.ctx),
    avisos: [...d.avisosOficina, ...porSucursal],
    ajustado: lista.length ? { entrada: entradaAj, filas: calcularPL(entradaAj, metas, d.consolidado.ctx), lista } : null,
  };
}

/**
 * El periodo con sus dos comparaciones (% de venta): mes → mes anterior y acumulado del año;
 * semana → semana anterior y acumulado del mes. El acumulado se carga mes por mes en paralelo y se suma.
 */
export async function plConHistoria(supabase: SupabaseClient, p: Periodo, sucursalId: string | undefined) {
  const ant = anteriorDe(p, hoyMX(), INICIO_FECHA);
  const [d, previo, ...meses] = await Promise.all([
    datosPL(supabase, p),
    ant.vacio || ant.finNominal < INICIO_FECHA ? Promise.resolve(null) : datosPL(supabase, ant),
    ...rangosPorMes(acumuladoDe(p, INICIO_FECHA)).map((r) => datosPL(supabase, r)),
  ]);
  const vista = vistaPL(d, sucursalId);
  const pctDe = (filas: FilaPL[]) => new Map(filas.map((f) => [f.clave, f.pct]));
  const sinMetas = (e: EntradaPL) => calcularPL(e, [], { ventaNeta: e.ventaNeta, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } });
  const vPrevio = previo ? vistaPL(previo, sucursalId) : null;
  const vMeses = meses.map((m) => vistaPL(m!, sucursalId));
  const acum = sumarEntradas(vMeses.map((v) => v.entrada));
  const acumAj = sumarEntradas(vMeses.map((v) => v.ajustado?.entrada ?? v.entrada));
  return {
    datos: d, ...vista,
    anterior: vPrevio ? pctDe(vPrevio.filas) : null,
    acumulado: pctDe(sinMetas(acum)),
    /** Para el PDF "ajustado": las mismas comparaciones con los ajustes de cada periodo. */
    anteriorAjustado: vPrevio ? pctDe(vPrevio.ajustado?.filas ?? vPrevio.filas) : null,
    acumuladoAjustado: pctDe(sinMetas(acumAj)),
    columnas: COLUMNAS[p.tipo],
    detalleDe: (renglon: string) => (vista.suc ? d.detalle.get(`${vista.suc.id}|${renglon}`) ?? [] : []),
    memoDetalle: (cuenta: CuentaMemo) => (vista.suc ? d.detalle.get(`${vista.suc.id}|memo_${cuenta}`) ?? [] : []),
  };
}

/** Pestaña "Formato asesores": el mismo P&L del periodo con la estructura de la plantilla; sin metas ni comparaciones. */
export async function plAsesores(supabase: SupabaseClient, p: Periodo, sucursalId: string | undefined) {
  const d = await datosPL(supabase, p);
  const vista = vistaPL(d, sucursalId);
  let formato: FormatoAsesores | null = null, formatoAjustado: FormatoAsesores | null = null, error: string | null = null;
  try {
    formato = formatoAsesores(vista.entrada, vista.filas);
    if (vista.ajustado) formatoAjustado = formatoAsesores(vista.ajustado.entrada, vista.ajustado.filas);
  } catch (e) { console.error(e); error = e instanceof Error ? e.message : String(e); }
  const de = (clave: string) => (vista.suc ? d.detalle.get(`${vista.suc.id}|${clave}`) ?? [] : []);
  /** "comisiones_cobro" son las comisiones anotadas en "otros"; "otros" aquí ya no las incluye. */
  const detalleDe = (origen: readonly string[]): Detalle => origen.flatMap((clave) =>
    clave === "comisiones_cobro" ? de("otros").filter((x) => esComisionCobro(x.texto))
      : clave === "otros" ? de("otros").filter((x) => !esComisionCobro(x.texto))
      : de(clave));
  return { datos: d, ...vista, formato, formatoAjustado, error, detalleDe };
}

/** Vista comparativa: cada columna es un periodo (mes o semana) cargado en paralelo; el total es su suma. Sin metas. */
export async function comparativoPL(supabase: SupabaseClient, p: Periodo, sucursalId: string | undefined) {
  const { columnas, total, titulo } = columnasComparativo(p, hoyMX(), INICIO_FECHA);
  const [res, cargas] = await Promise.all([
    supabase.from("sucursales").select("id, nombre").order("nombre").returns<{ id: string; nombre: string }[]>(),
    Promise.all(columnas.map((c) => datosPL(supabase, c.rango))),
  ]);
  if (res.error) throw new Error(`No se pudieron cargar las sucursales: ${res.error.message}`);
  const sucursales = res.data ?? [];
  const suc = sucursales.find((s) => s.id === sucursalId) ?? null;
  const filasDe = (e: EntradaPL) => calcularPL(e, [], { ventaNeta: e.ventaNeta, ventaRappi: 0, plantilla: { cocina: 0, gerencia: 0 } });
  const entradas = cargas.map((d) => vistaPL(d, suc?.id).entrada);
  const suma = sumarEntradas(entradas);
  const cols: ColumnaPL[] = columnas.map((c, i) => ({ etiqueta: c.etiqueta, filas: filasDe(entradas[i]), entrada: entradas[i] }));
  return { titulo: suc?.nombre ?? "Consolidado", suc, sucursales, periodoTitulo: titulo, columnas: cols, total: { etiqueta: total, filas: filasDe(suma), entrada: suma } };
}
