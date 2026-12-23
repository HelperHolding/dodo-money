import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import Link from "next/link";
import { nombreFactura } from "@/lib/compras/facturas";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { Aviso } from "@/components/Aviso";
import { BotonEnviar } from "@/components/BotonEnviar";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaTexto, fechaMX, hoyCalendarioMX, pesos } from "@/lib/formato";
import { leerTodo } from "@/lib/ventas/paginar";
import { NOMBRE_FORMA_PAGO, type FormaPago } from "@/lib/compras/proveedores";
import { puedeEditarCompras } from "@/lib/roles";
import { anularPago } from "../acciones";
import { AplicarSaldo } from "../../saldos/AplicarSaldo";
import { AplicacionesSaldo, AvisoAnulacion } from "../../saldos/AplicacionesSaldo";
import { leerAplicaciones, leerSaldos, type AplicacionHecha } from "../../saldos/datos";

type Pago = {
  id: string; fecha: string; monto: number; forma: FormaPago; cuenta_origen: string | null; referencia: string | null; comprobante_ruta: string | null;
  rfc_pagador: string | null; anulado_en: string | null; motivo_anulacion: string | null; motivo_fuera_de_dia: string | null; proveedores: { razon_social: string; nombre_comercial: string | null } | null;
  origen_historico:string|null;nota_regularizacion:string|null;creado_en:string;nota_boveda:string|null;origen_fondos:string|null;reserva_boveda_id:string|null;
  nota_otro_pago: string | null;
  a_favor: number; orden_id: string | null; motivo_anticipo: string | null; proveedor_id: string; ordenes_compra: { folio: string } | null;
};
type Vinculo = { banca_conciliaciones: { cuenta_id: string; pago_creado_id: string | null; banca_conciliacion_movimientos: { movimiento_id: string }[] } };
type Aplicacion = { id: number; monto: number; facturas: { id: string; serie: string | null; folio: string | null; uuid: string | null } | null };
type Pendiente = { id: string; serie: string | null; folio: string | null; uuid: string | null; saldo: number; vence_el: string };

export default async function DetallePago({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const [{ id }, { ok, error }] = await Promise.all([params, searchParams]);
  const { supabase, perfil } = await obtenerPerfil();
  const { data: p } = await supabase.from("pagos")
    .select("id, fecha, monto, forma, cuenta_origen, referencia, comprobante_ruta, rfc_pagador, anulado_en, motivo_anulacion, motivo_fuera_de_dia, origen_historico,nota_regularizacion,creado_en,nota_boveda,origen_fondos,reserva_boveda_id,nota_otro_pago:solicitud_datos->>nota_otro_pago,a_favor,orden_id,motivo_anticipo,proveedor_id,ordenes_compra(folio),proveedores(razon_social, nombre_comercial)")
    .eq("id", id).maybeSingle<Pago>();
  if (!p) notFound();
  const [{ data: aplicaciones, error: errorAplicaciones }, banca] = await Promise.all([
    supabase.from("pago_aplicaciones").select("id, monto, facturas(id, serie, folio, uuid)").eq("pago_id", id).order("id").returns<Aplicacion[]>(),
    supabase.from("banca_conciliacion_documentos").select("banca_conciliaciones!inner(cuenta_id,pago_creado_id,banca_conciliacion_movimientos(movimiento_id))")
      .eq("pago_id", id).eq("activa", true).maybeSingle<Vinculo>(),
  ]);
  if (errorAplicaciones) console.error("Pago: facturas", errorAplicaciones);
  const enBanca = banca.data?.banca_conciliaciones, movimiento = enBanca?.banca_conciliacion_movimientos[0]?.movimiento_id;
  const ligaBanca = enBanca && `/banca/cuentas/${enBanca.cuenta_id}?pestana=todos${movimiento ? `&mov=${movimiento}` : ""}`;
  const url = p.comprobante_ruta ? (await supabase.storage.from("facturas").createSignedUrl(p.comprobante_ruta, 3600)).data?.signedUrl : null;
  const edita = puedeEditarCompras(perfil.rol) && !p.anulado_en;
  // Solo un pago que dejó dinero a favor tiene saldo que consultar.
  const conFavor = Number(p.a_favor) > 0;
  const [saldos, deSaldo] = conFavor ? await Promise.all([
    leerSaldos(supabase, { proveedor: p.proveedor_id, rfc: p.rfc_pagador! }),
    leerAplicaciones(supabase, { pago: id }),
  ]) : [null, [] as AplicacionHecha[]];
  const propio = saldos?.find((s) => s.origen === "pago" && s.id === id);
  const disponible = propio?.disponible ?? 0;
  let pendientes: Pendiente[] | null = [];
  if (edita && disponible > 0) {
    try {
      pendientes = await leerTodo<Pendiente>((d, h) => supabase.from("facturas_saldo").select("id,serie,folio,uuid,saldo,vence_el").eq("proveedor_id", p.proveedor_id).eq("rfc_receptor", p.rfc_pagador!)
        .eq("tipo", "ingreso").neq("estado", "cancelada").gt("saldo", 0).order("vence_el").order("id").range(d, h).returns<Pendiente[]>());
    } catch (e) {
      console.error("Saldo a favor: facturas pendientes", e);
      pendientes = null;
    }
  }
  const directas = errorAplicaciones ? null : (aplicaciones ?? []).flatMap((a) => (a.facturas ? [a.facturas] : []));

  return (
    <>
      <EncabezadoPagina titulo={<>Pago de {pesos(p.monto)} · {p.proveedores?.nombre_comercial ?? p.proveedores?.razon_social}</>} descripcion={<>{fechaTexto(p.fecha)} · {NOMBRE_FORMA_PAGO[p.forma]}{p.anulado_en ? ` · anulado: ${p.motivo_anulacion}` : ""}</>} />
      <Aviso ok={ok} error={error} />
      <section className="seccion">
        <dl className="tarjeta-datos">
          <dt>Pagó</dt><dd>{p.rfc_pagador ?? "Sin identificar · registro anterior"}</dd>
          <dt>Origen del dinero</dt><dd>{p.origen_fondos==="historico"?`Histórico · ${p.origen_historico==="boveda"?"Bóveda":p.origen_historico==="ventas"?"Caja de ventas":p.origen_historico==="tarjeta"?"Tarjeta":"Transferencia"} · ya descontado`:p.origen_fondos==="tarjeta"?"Tarjeta":p.origen_fondos==="ventas"?"Efectivo de ventas · caja del turno":p.origen_fondos==="boveda"?<Link href="/compras/pagos/reservas">{p.nota_boveda?"Bóveda · efectivo acumulado":"Bóveda · reserva autorizada"}</Link>:p.origen_fondos==="transferencia"?"Transferencia bancaria":"Sin identificar · registro anterior"}</dd>
          {p.origen_fondos==="historico"&&<><dt>Regularización</dt><dd>{p.nota_regularizacion}<p>Capturado {fechaTexto(fechaMX(p.creado_en))}. No genera salida ni devolución de efectivo al anular.</p></dd></>}
          {p.nota_boveda && <><dt>Anotación importante</dt><dd>{p.nota_boveda}</dd></>}
          {p.cuenta_origen && <><dt>Cuenta</dt><dd>{p.cuenta_origen}</dd></>}
          {p.referencia && <><dt>Referencia</dt><dd>{p.referencia}</dd></>}
          {p.nota_otro_pago && <><dt>Es otro pago</dt><dd>{p.nota_otro_pago}</dd></>}
          {ligaBanca && <><dt>Banco</dt><dd><Link href={ligaBanca}>{enBanca.pago_creado_id ? "Registrado desde Banca" : "Emparejado en Banca"} · ver movimiento</Link></dd></>}
          {p.motivo_fuera_de_dia && <><dt>Fuera de día de pago</dt><dd>{p.motivo_fuera_de_dia}</dd></>}
          {p.motivo_anticipo && <><dt>Motivo del anticipo</dt><dd>{p.motivo_anticipo}</dd></>}
          {p.orden_id && <><dt>Orden del anticipo</dt><dd><Link href={`/compras/ordenes/${p.orden_id}`}>{p.ordenes_compra?.folio ?? "Ver orden"}</Link></dd></>}
          {conFavor && <><dt>Quedó a favor</dt><dd>{pesos(p.a_favor)}</dd></>}
          {propio && <><dt>Disponible</dt><dd>{pesos(disponible)}</dd></>}
          {(aplicaciones ?? []).map((a) => (
            <Fragment key={a.id}><dt>{a.facturas ? <Link href={`/compras/facturas/${a.facturas.id}`}>{nombreFactura(a.facturas)}</Link> : "Factura"}</dt><dd>{pesos(a.monto)}</dd></Fragment>
          ))}
        </dl>
        {errorAplicaciones && <p className="aviso aviso-error" role="alert">No se pudieron leer las facturas de este pago. Recarga la página.</p>}
        {url && <a className="boton boton-secundario" href={url} target="_blank" rel="noreferrer">Ver comprobante</a>}
      </section>
      {conFavor && (!p.anulado_en || deSaldo?.length !== 0) && <section className="seccion" aria-labelledby="t-saldo">
        <h2 id="t-saldo">Saldo a favor</h2>
        {!p.anulado_en && !propio && <p className="aviso aviso-error" role="alert">No se pudo consultar el saldo a favor. Recarga la página.</p>}
        <AplicacionesSaldo filas={deSaldo} edita={edita} volver={`/compras/pagos/${p.id}`} mira="origen" />
        {edita && disponible > 0 && (!pendientes ? <p className="aviso aviso-error" role="alert">No se pudieron consultar las facturas pendientes. Recarga la página.</p>
          : !pendientes.length ? <p className="vacio">No hay facturas pendientes de este proveedor y razón social.</p>
          : <AplicarSaldo hoy={hoyCalendarioMX()} volver={`/compras/pagos/${p.id}`} opciones={pendientes.map((f) => ({
            clave: f.id, titulo: nombreFactura(f), detalle: `vence ${fechaTexto(f.vence_el)} · debe ${pesos(f.saldo)}`,
            origen: "pago" as const, saldoId: p.id, facturaId: f.id, disponible, debe: Number(f.saldo), desde: propio!.fecha,
          }))} />)}
      </section>}
      {banca.error && <p className="aviso aviso-error" role="alert">No se pudo consultar si este pago está ligado a un movimiento de Banca.{edita && " Recarga la página para poder anularlo."}</p>}
      {edita && ligaBanca && <p className="aviso aviso-info">{enBanca.pago_creado_id
        ? "Este pago se registró desde Banca. Para anularlo, abre su movimiento y usa Deshacer: también se anula el pago."
        : "Este pago está emparejado con un movimiento de Banca. Para anularlo, abre el movimiento, usa Deshacer y vuelve aquí."}</p>}
      {edita && ligaBanca && <AvisoAnulacion directas={directas} saldo={deSaldo} />}
      {edita && !ligaBanca && !banca.error && (
        <details className="seccion">
          <summary>Anular el pago</summary>
          <form action={anularPago} className="formulario">
            <input type="hidden" name="id" value={p.id} />
            <AvisoAnulacion directas={directas} saldo={deSaldo} />
            <div className="campo"><label htmlFor="motivo">Motivo</label><input id="motivo" name="motivo" required minLength={10} placeholder="Ej. se registró dos veces el mismo SPEI" /></div>
            {["boveda","ventas"].includes(p.origen_fondos??"")&&<p className="aviso">Anular devuelve el efectivo al origen registrado; si el turno de ventas ya cerró, la devolución entra a bóveda en el día actual. Confirma que el efectivo está nuevamente en bóveda o que nunca salió.</p>}
            <BotonEnviar className="boton boton-alerta" confirmar={`¿Anular el pago de ${pesos(p.monto)} a ${p.proveedores?.nombre_comercial ?? p.proveedores?.razon_social ?? "este proveedor"}? Las facturas recuperan su saldo y no se puede deshacer.`}>Anular pago</BotonEnviar>
          </form>
        </details>
      )}
    </>
  );
}
