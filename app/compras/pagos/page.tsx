import {leerRazonesSociales} from '@/lib/compras/razonesSociales';
import {TablaFacturasPago} from './TablaFacturasPago';
import {subtotalesPorRazon} from '@/lib/compras/subtotalRazon';
import {agruparPorProveedor} from '@/lib/compras/agruparProveedor';
import {validarFiltroCorrida} from '@/lib/compras/corridaPagos';
import Link from "next/link";
import { redirect } from "next/navigation";
import { queryPagos } from "@/lib/compras/pagosRealizados";
import { BASE, publica } from "@/lib/ruta";
import { Aviso } from "@/components/Aviso";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { EstadoVacio } from "@/components/EstadoVacio";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaTexto, hoyCalendarioMX, pesos } from "@/lib/formato";
import { nombreFactura, vencida, type EstadoFactura } from "@/lib/compras/facturas";
import { aFavorDelFiltro, fechaDePago, pagadoDelMes, pestanaDe, resumenPagos, textoCuenta } from "@/lib/compras/pagos";
import { NOMBRE_FORMA_PAGO, type FormaPago } from "@/lib/compras/proveedores";
import { textoMonedaOriginal } from "@/lib/compras/cfdi";
import { puedeEditarCompras } from "@/lib/roles";
import { leerTodo } from "@/lib/ventas/paginar";
import { CalendarioPagos, type FacturaDelDia } from "./CalendarioPagos";
import { diaDePagoSugerido, motivoReprogramar } from "@/lib/compras/diasPago";
import { avisosCompromisos, filtrarPrevistos, previstosPorDia, tituloCompromiso, ventanaCompromisos } from "@/lib/compras/compromisos";
import { importesDe, leerCompromisos, leerFechas, sucursalDe } from "./compromisos/datos";
import { diasDePago } from "../servidor";
import { FormComplementos } from "./FormComplementos";
import { MenuMas } from "./MenuMas";
import { SelectorRazon } from "./SelectorRazon";
import { TarjetaProveedor, type FilaPago } from "./TarjetaProveedor";

type Factura = {
  rfc_receptor:string; id: string; uuid: string | null; uuid_manual:string|null; pdf_ruta:string|null; xml_ruta:string|null; serie: string | null; folio: string | null; saldo: number; moneda: string; tipo_cambio: number; total_moneda: number | null; vence_el: string; pago_programado_el: string | null;
  pago_programado_forma:FormaPago|null; estado: EstadoFactura; proveedor_id: string; sucursal_id: string | null; falta_complemento: boolean;
  proveedores: { razon_social: string; nombre_comercial: string | null } | null;
};
type Pago = { id: string; fecha: string; a_favor: number; anulado_en: string | null; proveedor_id: string; rfc_pagador: string | null };
type Liga = { factura_id: string; ordenes_compra: { sucursal_id: string | null } | null };
type Aplicacion = { pago_id: string; factura_id: string; monto: number; facturas: { sucursal_id: string | null; rfc_receptor: string | null } | null; pagos: { fecha: string; anulado_en: string | null; proveedor_id: string } };

/** La lista de todos los pagos, ya filtrada. */
const enlaceRealizados = (f: { desde?: string; hasta?: string; proveedor?: string; empresa: string }) => {
  const q = queryPagos({ q: "", desde: "", hasta: "", proveedor: "", forma: "", estado: "", pagina: 1, ...f });
  return `/compras/pagos/realizados${q ? `?${q}` : ""}`;
};

export default async function Pagos({ searchParams }: { searchParams: Promise<{ proveedor?: string; sucursal?: string; empresa?: string; complemento?: string; ok?: string; error?: string;desde?:string;hasta?:string;pestana?:string }> }) {
  const { proveedor = "", sucursal = "", complemento, ok, error,desde,hasta,pestana: pestanaParam } = await searchParams;
  // Las ligas del Excel de Tesorería (también las ya entregadas, sin pestana) abren el calendario con su rango.
  const rangoEnLiga = !!(desde && hasta && !validarFiltroCorrida({ desde, hasta, fecha: hoyCalendarioMX() }));
  const pestana = ["hoy","vencido","proximos","calendario","complementos"].includes(pestanaParam ?? "") ? pestanaParam! : rangoEnLiga ? "calendario" : "hoy";
  const empresaParam = ((await searchParams).empresa ?? "").trim().toUpperCase();
  const hoy = hoyCalendarioMX();
  const delMes = { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy, proveedor };
  // La pestaña «pagado» vive ahora en su propia pantalla (que no filtra por sucursal).
  if (pestanaParam === "pagado") redirect(enlaceRealizados({ ...delMes, empresa: empresaParam }));
  const { supabase, perfil } = await obtenerPerfil();
  const [facturasLeidas, pagos, ligas, { data: proveedores }, { data: sucursales }, { data: conComplemento }, aplicacionesMes] = await Promise.all([
    leerTodo<Factura>((d, h) => supabase.from("facturas_saldo")
      .select("rfc_receptor, id, uuid, uuid_manual, pdf_ruta, xml_ruta, serie, folio, saldo, moneda, tipo_cambio, total_moneda, vence_el, pago_programado_el,pago_programado_forma, estado, proveedor_id, sucursal_id, falta_complemento, proveedores(razon_social, nombre_comercial)")
      .eq("tipo", "ingreso").in("estado", ["por_pagar", "parcial"]).order("vence_el").order("id").range(d, h).returns<Factura[]>()),
    // Lo que quedó a favor en los pagos del mes: también se pagó, aunque no esté aplicado a una factura.
    leerTodo<Pago>((d, h) => supabase.from("pagos").select("id, fecha, a_favor, anulado_en, proveedor_id, rfc_pagador")
      .gte("fecha", `${hoy.slice(0, 7)}-01`).gt("a_favor", 0).order("id").range(d, h).returns<Pago[]>()),
    leerTodo<Liga>((d, h) => supabase.from("factura_ordenes").select("factura_id, ordenes_compra(sucursal_id)").order("factura_id").range(d, h).returns<Liga[]>()),
    supabase.from("proveedores").select("id, razon_social, nombre_comercial").order("razon_social").returns<{ id: string; razon_social: string; nombre_comercial: string | null }[]>(),
    supabase.from("sucursales").select("id, nombre").order("nombre").returns<{ id: string; nombre: string }[]>(),
    // Falta complemento: cualquier estado (lo normal es una PPD ya pagada completa).
    supabase.from("facturas_saldo")
      .select("rfc_receptor, id, uuid, uuid_manual, pdf_ruta, xml_ruta, serie, folio, saldo, moneda, tipo_cambio, total_moneda, vence_el, pago_programado_el,pago_programado_forma, estado, proveedor_id, sucursal_id, falta_complemento, proveedores(razon_social, nombre_comercial)")
      .eq("falta_complemento", true).order("vence_el").returns<Factura[]>(),
    // Lo aplicado en el mes, para que "Pagado este mes" respete los filtros.
    leerTodo<Aplicacion>((d, h) => supabase.from("pago_aplicaciones")
      .select("pago_id, factura_id, monto, facturas(sucursal_id, rfc_receptor), pagos!inner(fecha, anulado_en, proveedor_id)")
      .gte("pagos.fecha", `${hoy.slice(0, 7)}-01`).order("id").range(d, h).returns<Aplicacion[]>()),
  ]);

  // Sin fecha programada, una factura se paga en su día de pago sugerido (el autorizado anterior a su vencimiento).
  const dias = await diasDePago(supabase);
  // Compromisos fijos: lo que aún no tiene factura sale como previsto. Si la migración no está, Pagos sigue igual.
  const [compromisos, fechasCompromiso] = await Promise.all([leerCompromisos(supabase), leerFechas(supabase, ventanaCompromisos(hoy).desde, ventanaCompromisos(hoy).hasta)])
    .catch(() => [[], []] as [Awaited<ReturnType<typeof leerCompromisos>>, Awaited<ReturnType<typeof leerFechas>>]);
  const compromisosVisibles = filtrarPrevistos(compromisos, { sucursal, proveedor });
  const idsCompromiso = new Set(compromisosVisibles.map((c) => c.id));
  const fechasVisibles = fechasCompromiso.filter((f) => idsCompromiso.has(f.compromiso_id));
  const previstos = previstosPorDia(fechasVisibles, new Map(compromisosVisibles.map((c) => [c.id, { monto: importesDe(c).total, titulo: tituloCompromiso(c, sucursalDe(c)), variable: c.monto_variable }])), hoy, (v) => diaDePagoSugerido(v, hoy, dias));
  const requiereServicio = new Map(compromisosVisibles.map((c) => [c.id, c.requiere_servicio]));
  const avisosFijos = avisosCompromisos(fechasVisibles, (id) => requiereServicio.get(id) ?? false, hoy);
  const facturas = facturasLeidas.map((f) => ({ ...f, pago_sugerido_el: diaDePagoSugerido(f.vence_el, hoy, dias) }));

  // Sucursal de una factura: la de sus órdenes o, sin orden, su destino ("oficina" = sin sucursal).
  const sucursalesDe = new Map<string, Set<string>>();
  for (const l of ligas) {
    const s = l.ordenes_compra?.sucursal_id ?? "oficina";
    sucursalesDe.set(l.factura_id, (sucursalesDe.get(l.factura_id) ?? new Set()).add(s));
  }
  const deSucursalId = (id: string, sucursalId: string | null, s: string) => (sucursalesDe.get(id) ?? new Set([sucursalId ?? "oficina"])).has(s);
  const deSucursal = (f: Factura, s: string) => deSucursalId(f.id, f.sucursal_id, s);
  // La razón social que paga es obligatoria: la elegida o, sin elegir, la principal.
  const razones=await leerRazonesSociales(supabase);
  const activas = razones.filter((e) => e.activa);
  const elegida = activas.some((e) => e.rfc === empresaParam) ? empresaParam : "";
  const empresa = elegida || ((activas.find((e) => e.principal) ?? activas[0])?.rfc ?? "");
  const deEmpresa = (rfc: string | null | undefined) => (rfc ?? "").toUpperCase() === empresa;
  // Sin el filtro de razón social, para que las tarjetas de razón social muestren todas las opciones.
  const sinFiltroRazon = facturas.filter((f) => Number(f.saldo) > 0
    && (!proveedor || f.proveedor_id === proveedor)
    && (!sucursal || deSucursal(f, sucursal))
    && (complemento !== "si" || f.falta_complemento));
  const visibles = sinFiltroRazon.filter((f) => deEmpresa(f.rfc_receptor));
  const sinComplemento = (conComplemento ?? []).filter((f) => (!proveedor || f.proveedor_id === proveedor) && (!sucursal || deSucursal(f, sucursal)) && deEmpresa(f.rfc_receptor));

  const empresas=new Map(razones.map(e=>[e.rfc,e.razon_social]));
  type Comprobante={href:string;nombre:string;formato:string};
  const comprobantesAdjuntos=new Map<string,Comprobante[]>();
  for(let i=0;i<visibles.length;i+=200){const ids=visibles.slice(i,i+200).map(f=>f.id);
   const adjuntos=await leerTodo<{id:string;factura_id:string;nombre:string;mime:string}>((d,h)=>supabase.from('compra_adjuntos').select('id,factura_id,nombre,mime').in('factura_id',ids).in('mime',['application/pdf','image/jpeg','image/png','image/webp']).not('confirmado_en','is',null).is('retirado_en',null).order('id').range(d,h));
   for(const a of adjuntos)comprobantesAdjuntos.set(a.factura_id,[...(comprobantesAdjuntos.get(a.factura_id)??[]),{href:`/compras/adjuntos/${a.id}?ver=si`,nombre:a.nombre,formato:a.mime==='application/pdf'?'PDF':'Foto'}]);
  }
  const comprobantesDe=(f:Factura):Comprobante[]=>[
   ...(/\.(pdf|jpe?g|png|webp)$/i.test(f.pdf_ruta??'')?[{href:`/compras/facturas/${f.id}/archivo?tipo=comprobante`,nombre:'Comprobante original',formato:/\.pdf$/i.test(f.pdf_ruta??'')?'PDF':'Foto'}]:[]),
   ...(comprobantesAdjuntos.get(f.id)??[])
  ];
  const empresaDe=(f:Factura)=>({empresa:empresas.get(f.rfc_receptor)??'Razón social por identificar',rfcReceptor:f.rfc_receptor});
  const r = resumenPagos(visibles, [], hoy);
  const aplicadas = aplicacionesMes.filter((a) => (!proveedor || a.pagos.proveedor_id === proveedor)
    && (!sucursal || deSucursalId(a.factura_id, a.facturas?.sucursal_id ?? null, sucursal))
    && deEmpresa(a.facturas?.rfc_receptor));
  const pagado = pagadoDelMes([...aplicadas.map((a) => ({ pago_id: a.pago_id, fecha: a.pagos.fecha, monto: Number(a.monto), anulado: !!a.pagos.anulado_en })),
    ...aFavorDelFiltro(pagos, { proveedor, empresa, sucursal })], hoy);
  const porRazon = (fs: Factura[]) => subtotalesPorRazon(fs.map((f) => ({ monto: Number(f.saldo), rfc: f.rfc_receptor, empresa: empresas.get(f.rfc_receptor) })));
  const nombre = (f: Factura) => nombreFactura(f);
  const proveedorDe = (f: Factura) => f.proveedores?.nombre_comercial ?? f.proveedores?.razon_social ?? "";
  const porDia: Record<string, FacturaDelDia[]> = {};
  for (const f of visibles) {
    const d = fechaDePago(f);
    (porDia[d] ??= []).push({ id: f.id, nombre: nombre(f), proveedor: proveedorDe(f), saldo: Number(f.saldo), vencida: vencida(f, hoy),proveedorId:f.proveedor_id,uuid:f.uuid??f.uuid_manual,uuidManual:!f.uuid&&!!f.uuid_manual,...empresaDe(f),comprobantes:comprobantesDe(f),xml:!!f.xml_ruta,fechaPago:d,formaPrevista:f.pago_programado_forma?NOMBRE_FORMA_PAGO[f.pago_programado_forma]:undefined });
  }
  const edita = puedeEditarCompras(perfil.rol);
  const rangoValido=!!(desde&&hasta&&!validarFiltroCorrida({desde,hasta,fecha:hoy}));
  const rango=rangoValido?{desde:desde!,hasta:hasta!}:undefined;
  const delRango=rango?visibles.filter(f=>fechaDePago(f)>=rango.desde&&fechaDePago(f)<=rango.hasta):[];
  const suma=(fs:Factura[])=>fs.reduce((n,f)=>n+Math.round(Number(f.saldo)*100),0)/100;
  const nombreSucursal=new Map((sucursales??[]).map(s=>[s.id,s.nombre]));
  const datosTabla=(fs:typeof visibles)=>fs.map(f=>({id:f.id,nombre:nombre(f),proveedor:proveedorDe(f),saldo:Number(f.saldo),uuid:f.uuid??f.uuid_manual,uuidManual:!f.uuid&&!!f.uuid_manual,fechaPago:fechaDePago(f),formaPrevista:f.pago_programado_forma?NOMBRE_FORMA_PAGO[f.pago_programado_forma]:undefined,...empresaDe(f),comprobantes:comprobantesDe(f),xml:!!f.xml_ruta,proveedorId:f.proveedor_id,sucursal:[...(sucursalesDe.get(f.id)??new Set([f.sucursal_id??'oficina']))].map(s=>s==='oficina'?'Oficina':nombreSucursal.get(s)??s).join(', ')}));


  // Los enlaces de razón social, rango y calendario conservan estos filtros.
  const filtroRazon = { query: { proveedor, sucursal, complemento, desde: rango?.desde, hasta: rango?.hasta, empresa }, actual: empresa };
  const saldos = new Map(porRazon(sinFiltroRazon).filter((g) => g.rfc).map((g) => [g.rfc as string, g.total]));

  const porPestana = { hoy: [] as Factura[], vencido: [] as Factura[], proximos: [] as Factura[] };
  for (const f of visibles) porPestana[pestanaDe(f, hoy)].push(f);
  const fila = (f: Factura): FilaPago => ({ id: f.id, nombre: nombre(f), vence_el: f.vence_el, pago_programado_el: f.pago_programado_el,
    formaPrevista: f.pago_programado_forma ? NOMBRE_FORMA_PAGO[f.pago_programado_forma] : undefined, saldo: Number(f.saldo),
    vencida: vencida(f, hoy), abonada: f.estado === "parcial", faltaComplemento: f.falta_complemento, monedaOriginal: textoMonedaOriginal(f) || null,
    sucursal: [...(sucursalesDe.get(f.id) ?? new Set([f.sucursal_id ?? "oficina"]))].map((s) => s === "oficina" ? "Oficina" : nombreSucursal.get(s) ?? s).join(", "),
    documentos: [...comprobantesDe(f).map((c, i, t) => ({ href: publica(c.href), texto: t.length > 1 ? `Comprobante ${i + 1}` : "Comprobante" })),
      { href: `${BASE}/compras/facturas/${f.id}/pdf`, texto: "PDF" }, ...(f.xml_ruta ? [{ href: `${BASE}/compras/facturas/${f.id}/archivo?tipo=xml`, texto: "XML" }] : [])],
    // Ya pagada (lista de complementos): no hay nada que reprogramar.
    revisarProgramacion: Number(f.saldo) > 0 ? motivoReprogramar(f, hoy)?.texto : undefined });
  // Programadas en una fecha que ya pasó sin pagarse o en feriado bancario (con los filtros de arriba).
  const porRevisar = visibles.map((f) => motivoReprogramar(f, hoy)).filter((m) => m !== null);
  const atrasadas = porRevisar.filter((m) => m.tipo === "atrasada").length, enFeriado = porRevisar.length - atrasadas;
  const tarjetas = (fs: Factura[]) => agruparPorProveedor(fs.map((f) => ({ ...fila(f), proveedorId: f.proveedor_id, proveedor: proveedorDe(f), fechaPago: fechaDePago(f) })),
    { clave: (f) => f.proveedorId, nombre: (f) => f.proveedor, monto: (f) => f.saldo, fecha: (f) => f.fechaPago });
  const enlacePestana = (p: string) => `?${new URLSearchParams({ ...(elegida ? { empresa: elegida } : {}), pestana: p, ...(proveedor ? { proveedor } : {}), ...(sucursal ? { sucursal } : {}) })}`;

  return (
    <>
      <EncabezadoPagina titulo="Pagos" descripcion="Lo que hay que pagar a proveedores, por razón social." acciones={<>
        {/* Solo la que eligió la persona: con la predeterminada parecería que faltan los pagos de las demás. */}
        <Link className="boton boton-secundario" href={enlaceRealizados({ empresa: elegida })}>Pagos realizados</Link>
        <MenuMas edita={edita} query={new URLSearchParams(Object.entries({ empresa: elegida, proveedor, sucursal }).filter(([, v]) => v) as [string, string][]).toString()} />
      </>} />
      <Aviso ok={ok} error={error ?? ((desde || hasta) && !rangoValido ? "El rango de fechas no es válido." : undefined)} />
      <SelectorRazon razones={activas.map((e) => ({ rfc: e.rfc, razon_social: e.razon_social, cuenta: textoCuenta(e) }))} actual={empresa} saldos={saldos} query={{ pestana, proveedor, sucursal }} />
      <div className="indicadores-marco"><section className="indicadores" aria-label="Resumen de pagos">
        <a className="indicador indicador-enlazado" href={enlacePestana("vencido")} data-alerta={r.vencido > 0 ? "peligro" : undefined}>
          <span className="indicador-etiqueta">Vencido</span><strong className="indicador-valor">{pesos(r.vencido)}</strong>
          <span className="indicador-detalle">{porPestana.vencido.length} {porPestana.vencido.length === 1 ? "factura" : "facturas"}</span>
        </a>
        <a className="indicador indicador-enlazado" href={enlacePestana("hoy")}>
          <span className="indicador-etiqueta">Esta semana</span><strong className="indicador-valor">{pesos(r.semana)}</strong>
          <span className="indicador-detalle">hasta el domingo</span>
        </a>
        <a className="indicador indicador-enlazado" href={enlacePestana("proximos")}>
          <span className="indicador-etiqueta">Próximos 30 días</span><strong className="indicador-valor">{pesos(r.treinta)}</strong>
          <span className="indicador-detalle">sin contar lo vencido</span>
        </a>
        <Link className="indicador indicador-enlazado" href={enlaceRealizados({ ...delMes, empresa })}>
          <span className="indicador-etiqueta">Pagado este mes</span><strong className="indicador-valor">{pesos(pagado.monto)}</strong>
          <span className="indicador-detalle">{`${pagado.pagos} ${pagado.pagos === 1 ? "pago" : "pagos"}`}</span>
          {sucursal && <span className="indicador-detalle">La lista muestra los pagos completos de todas las sucursales.</span>}
        </Link>
      </section></div>
      {porRevisar.length > 0 && <p className="aviso aviso-error" role="status">
        {[atrasadas ? `${atrasadas} ${atrasadas === 1 ? "factura programada en una fecha que ya pasó" : "facturas programadas en fechas que ya pasaron"} sin registrar el pago` : "",
          enFeriado ? `${enFeriado} ${enFeriado === 1 ? "programada" : "programadas"} en feriado bancario` : ""].filter(Boolean).join(" · ")}.{" "}
        <Link href={`/compras/pagos/programar${proveedor ? `?proveedor=${proveedor}` : ""}#revisar`}>Reprogramar</Link>
      </p>}
      <nav className="segmentos" aria-label="Qué pagar">
        {(["hoy", "vencido", "proximos"] as const).map((p) => (
          <Link key={p} href={enlacePestana(p)} aria-current={pestana === p ? "true" : undefined} scroll={false}>
            {{ hoy: "Hoy", vencido: "Vencido", proximos: "Próximos" }[p]} · {porPestana[p].length}
          </Link>))}
      </nav>
      <form className="barra-filtros pagos-filtros" role="search">
        {elegida && <input type="hidden" name="empresa" value={elegida} />}
        <input type="hidden" name="pestana" value={pestana} />
        {rango&&<><input type="hidden" name="desde" value={rango.desde}/><input type="hidden" name="hasta" value={rango.hasta}/></>}
        <div className="barra-filtros">
          <div className="campo">
            <label htmlFor="proveedor" className="solo-lector">Proveedor</label>
            <select id="proveedor" name="proveedor" defaultValue={proveedor}>
              <option value="">Todos los proveedores</option>
              {(proveedores ?? []).map((p) => <option key={p.id} value={p.id}>{p.nombre_comercial ?? p.razon_social}</option>)}
            </select>
          </div>
          <div className="campo">
            <label htmlFor="sucursal" className="solo-lector">Sucursal</label>
            <select id="sucursal" name="sucursal" defaultValue={sucursal}>
              <option value="">Todas las sucursales</option>
              {(sucursales ?? []).map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
              <option value="oficina">Oficina</option>
            </select>
          </div>
        </div>
        <button className="boton boton-secundario boton-compacto" type="submit">Filtrar</button>
      </form>
      {pestana === "hoy" || pestana === "vencido" || pestana === "proximos"
        ? (porPestana[pestana].length
            ? tarjetas(porPestana[pestana]).map((g) => <TarjetaProveedor key={g.clave} grupo={g} empresa={empresa} hoy={hoy} edita={edita} />)
            : <EstadoVacio icono="ok" titulo="Nada por pagar aquí" descripcion="No hay facturas en esta pestaña con estos filtros." />)
        : null}
      {pestana === "calendario" && <>
      {(avisosFijos.vencidosSinFactura > 0 || avisosFijos.serviciosSinComprobar > 0) && <p className="aviso aviso-error">
        <Link href="/compras/pagos/compromisos">{[avisosFijos.vencidosSinFactura ? `${avisosFijos.vencidosSinFactura} pagos fijos vencidos sin factura` : "", avisosFijos.serviciosSinComprobar ? `${avisosFijos.serviciosSinComprobar} servicios sin comprobar` : ""].filter(Boolean).join(" · ")}</Link></p>}
      <CalendarioPagos key={`${desde??''}:${hasta??''}:${proveedor}:${sucursal}:${empresa}:${complemento??''}`} hoy={hoy} porDia={porDia} previstos={previstos} filtros={{proveedor,sucursal,empresa,complemento}} rangoInicial={rango} filtroRazon={filtroRazon} />
      {rango&&<section className="seccion" aria-labelledby="pagos-rango-titulo"><h2 id="pagos-rango-titulo">Rango de Tesorería: {fechaTexto(rango.desde)} al {fechaTexto(rango.hasta)}</h2><p><strong>{pesos(suma(delRango))}</strong> · {delRango.length} facturas pendientes actualmente. Los saldos pueden haber cambiado desde que se exportó el Excel.</p>{delRango.length?<TablaFacturasPago filas={datosTabla(delRango)} edita={edita} filtroRazon={filtroRazon}/>:<p>Sin saldo pendiente para este rango.</p>}</section>}
      </>}
      {pestana === "complementos" && <section className="seccion">
        {sinComplemento.length
          ? <><p className="saldo-nota">Facturas PPD con pagos que el proveedor aún no ampara con su complemento. Pídeselo y súbelo abajo.</p>
              {tarjetas(sinComplemento).map((g) => <TarjetaProveedor key={g.clave} grupo={g} empresa={empresa} hoy={hoy} edita={edita} conPagar={false} />)}</>
          : <EstadoVacio icono="ok" titulo="Sin complementos pendientes" descripcion="Ninguna factura espera complemento de pago con estos filtros." />}
        {edita && <FormComplementos />}
      </section>}
    </>
  );
}
