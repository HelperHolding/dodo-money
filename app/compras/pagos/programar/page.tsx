import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import Link from "next/link";
import { FORMAS_PAGO,NOMBRE_FORMA_PAGO,type FormaPago } from "@/lib/compras/proveedores";
import { Aviso } from "@/components/Aviso";
import { BotonEnviar } from "@/components/BotonEnviar";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaTexto, hoyCalendarioMX, pesos } from "@/lib/formato";
import { nombreFactura, type EstadoFactura } from "@/lib/compras/facturas";
import { diaDePagoSugerido, motivoReprogramar, NOMBRE_DIA, proximoDiaDePago, textoDia } from "@/lib/compras/diasPago";
import { textoMonedaOriginal } from "@/lib/compras/cfdi";
import { agruparPorDiaDePago } from "@/lib/compras/pagos";
import { leerRazonesSociales } from "@/lib/compras/razonesSociales";
import { subtotalesPorRazon } from "@/lib/compras/subtotalRazon";
import { SubtotalesRazon } from "../SubtotalesRazon";
import { puedeEditarCompras } from "@/lib/roles";
import { leerTodo } from "@/lib/ventas/paginar";
import { diasDePago } from "../../servidor";
import { programarPagos } from "../acciones";
import { MarcarTodas } from "./MarcarTodas";

type Factura = {
  id: string; rfc_receptor: string; uuid: string | null; serie: string | null; folio: string | null; saldo: number; moneda: string; tipo_cambio: number; total_moneda: number | null; vence_el: string; pago_programado_el: string | null;
  pago_programado_forma:FormaPago|null; estado: EstadoFactura; proveedor_id: string; proveedores: { razon_social: string; nombre_comercial: string | null } | null;
};

/** Facturas por pagar agrupadas por día de pago sugerido: se marcan y se programan juntas. */
export default async function ProgramarPagos({ searchParams }: { searchParams: Promise<{ proveedor?: string; ok?: string; error?: string }> }) {
  const { proveedor = "", ok, error } = await searchParams;
  const { supabase, perfil } = await obtenerPerfil();
  const hoy = hoyCalendarioMX();
  const [dias, facturas, { data: proveedores }, razones] = await Promise.all([
    diasDePago(supabase),
    leerTodo<Factura>((d, h) => supabase.from("facturas_saldo")
      .select("id, rfc_receptor, uuid, serie, folio, saldo, moneda, tipo_cambio, total_moneda, vence_el, pago_programado_el,pago_programado_forma, estado, proveedor_id, proveedores(razon_social, nombre_comercial)")
      .eq("tipo", "ingreso").in("estado", ["por_pagar", "parcial"]).order("vence_el").order("id").range(d, h).returns<Factura[]>()),
    supabase.from("proveedores").select("id, razon_social, nombre_comercial").order("razon_social").returns<{ id: string; razon_social: string; nombre_comercial: string | null }[]>(),
    leerRazonesSociales(supabase),
  ]);
  const empresas = new Map(razones.map((e) => [e.rfc, e.razon_social]));
  const edita = puedeEditarCompras(perfil.rol);
  const visibles = facturas
    .filter((f) => Number(f.saldo) > 0 && (!proveedor || f.proveedor_id === proveedor))
    .map((f) => ({ ...f, pago_sugerido_el: diaDePagoSugerido(f.vence_el, hoy, dias) }));
  // Programadas en una fecha que ya pasó (sin pagarse) o en feriado bancario: van aparte, arriba, para reprogramarlas.
  const porRevisar = visibles.flatMap((f) => { const motivo = motivoReprogramar(f, hoy); return motivo ? [{ ...f, motivo }] : []; });
  const idsRevisar = new Set(porRevisar.map((f) => f.id));
  const proximo = proximoDiaDePago(hoy, dias);
  const grupos = agruparPorDiaDePago(visibles.filter((f) => !idsRevisar.has(f.id)), hoy, proximo);
  const volver = proveedor ? `?proveedor=${proveedor}` : "";
  const nombreProveedor = (f: Factura) => f.proveedores?.nombre_comercial ?? f.proveedores?.razon_social ?? "";

  return (
    <>
      <EncabezadoPagina titulo="Programar pagos" descripcion={<>Días de pago recomendados: {dias.map((d) => NOMBRE_DIA[d].toLowerCase()).join(", ")} (se cambian en Facturas → Datos de la empresa). Puedes programar para cualquier día desde hoy.
          Cada factura sin programar aparece en el último día de pago antes de su vencimiento; si ese día ya pasó, en el próximo, marcada
          porque se pagaría después de vencer.{edita && " Marca las que se pagan y prográmalas."}</>} />
      <Aviso ok={ok} error={error} />
      <form className="acciones" role="search">
        <label htmlFor="proveedor" className="etiqueta">Proveedor</label>
        <select id="proveedor" name="proveedor" defaultValue={proveedor}>
          <option value="">Todos</option>
          {(proveedores ?? []).map((p) => <option key={p.id} value={p.id}>{p.nombre_comercial ?? p.razon_social}</option>)}
        </select>
        <button className="boton boton-secundario" type="submit">Filtrar</button>
      </form>

      {porRevisar.length > 0 && (
        <section id="revisar" className="seccion" data-alerta="si" aria-labelledby="revisar-titulo">
          <h2 id="revisar-titulo">Revisar programación · {porRevisar.length} {porRevisar.length === 1 ? "factura" : "facturas"} · {pesos(porRevisar.reduce((s, f) => s + Math.round(Number(f.saldo) * 100), 0) / 100)}</h2>
          <p className="saldo-nota">Programadas en una fecha que ya pasó sin registrar el pago, o en un día en que los bancos no abren. Si ya se pagaron, registra el pago; si no, márcalas y elige el nuevo día.</p>
          <form action={programarPagos} className="formulario">
            <input type="hidden" name="volver" value={volver} />
            <ul className="lista-filas" style={{ "--columnas": 3 } as React.CSSProperties}>
              {porRevisar.map((f) => (
                <li key={f.id} className="fila" data-alerta="si">
                  <div className="fila-nombre">
                    {edita
                      ? <label><input type="checkbox" name="factura" value={f.id} data-grupo="revisar" aria-label={`${nombreProveedor(f)} ${nombreFactura(f)} ${pesos(f.saldo)}`} /> <strong>{nombreProveedor(f)}</strong></label>
                      : <strong>{nombreProveedor(f)}</strong>}
                    <small><Link href={`/compras/facturas/${f.id}`}>{nombreFactura(f)}</Link></small>
                  </div>
                  <div className="fila-datos">
                    <span className="insignia" data-tono={f.motivo.tipo === "atrasada" ? "peligro" : "aviso"}>{f.motivo.texto}</span>
                    <span>Vence {fechaTexto(f.vence_el)}</span>
                    <span>Forma prevista: {f.pago_programado_forma ? NOMBRE_FORMA_PAGO[f.pago_programado_forma] : "Por definir"}</span>
                    <span>{pesos(f.saldo)}{textoMonedaOriginal(f) ? ` · ${textoMonedaOriginal(f)}` : ""}</span>
                  </div>
                </li>
              ))}
            </ul>
            {edita && (
              <div className="acciones">
                <MarcarTodas grupo="revisar" />
                <label htmlFor="dia-revisar" className="etiqueta">Reprogramar las marcadas para</label>
                <input id="dia-revisar" name="dia" type="date" min={hoy} defaultValue={proximo} required />
                <label htmlFor="forma-revisar" className="etiqueta">Forma de pago prevista</label>
                <select id="forma-revisar" name="forma_programada" defaultValue="">
                  <option value="">Conservar la de cada una</option>
                  {FORMAS_PAGO.map((forma) => <option key={forma} value={forma}>{NOMBRE_FORMA_PAGO[forma]}</option>)}
                </select>
                <BotonEnviar className="boton">Reprogramar</BotonEnviar>
              </div>
            )}
          </form>
        </section>
      )}

      {!grupos.length && !porRevisar.length && <p className="vacio">No hay facturas por pagar.</p>}
      {grupos.map((g) => (
        <section key={g.dia} className="seccion">
          <h2>{textoDia(g.dia)} · {g.facturas.length} {g.facturas.length === 1 ? "factura" : "facturas"} · {pesos(g.total)}</h2>
          <SubtotalesRazon grupos={subtotalesPorRazon(g.facturas.map((f) => ({ monto: Number(f.saldo), rfc: f.rfc_receptor, empresa: empresas.get(f.rfc_receptor) })))} />
          <form action={programarPagos} className="formulario">
            <input type="hidden" name="volver" value={volver} />
            <ul className="lista-filas" style={{ "--columnas": 3 } as React.CSSProperties}>
              {g.facturas.map((f) => (
                <li key={f.id} className="fila" data-alerta={f.atrasada || f.tarde ? "si" : undefined}>
                  <div className="fila-nombre">
                    {edita
                      ? <label><input type="checkbox" name="factura" value={f.id} data-grupo={g.dia} aria-label={`${nombreProveedor(f)} ${nombreFactura(f)} ${pesos(f.saldo)}`} /> <strong>{nombreProveedor(f)}</strong></label>
                      : <strong>{nombreProveedor(f)}</strong>}
                    <small><Link href={`/compras/facturas/${f.id}`}>{nombreFactura(f)}</Link></small>
                  </div>
                  <div className="fila-datos">
                    <span>Vence {fechaTexto(f.vence_el)}</span>
                    <span>Forma prevista: {f.pago_programado_forma?NOMBRE_FORMA_PAGO[f.pago_programado_forma]:"Por definir"}</span>
                    <span>{f.atrasada ? "Vencida" : f.tarde ? "Se pagaría después de vencer" : f.programada ? "Programada" : "Sugerida"}{f.programada && (f.atrasada || f.tarde) ? " · programada" : ""}</span>
                    <span>{pesos(f.saldo)}{textoMonedaOriginal(f) ? ` · ${textoMonedaOriginal(f)}` : ""}</span>
                  </div>
                </li>
              ))}
            </ul>
            {edita && (
              <div className="acciones">
                <MarcarTodas grupo={g.dia} />
                <label htmlFor={`dia-${g.dia}`} className="etiqueta">Programar las marcadas para</label>
                <input id={`dia-${g.dia}`} name="dia" type="date" min={hoy} defaultValue={g.dia < hoy ? hoy : g.dia} required />
                <label htmlFor={`forma-${g.dia}`} className="etiqueta">Forma de pago prevista</label>
                <select id={`forma-${g.dia}`} name="forma_programada" required defaultValue="">
                  <option value="" disabled>Elige…</option>
                  {FORMAS_PAGO.map(forma=><option key={forma} value={forma}>{NOMBRE_FORMA_PAGO[forma]}</option>)}
                </select>
                <BotonEnviar className="boton boton-secundario">Programar</BotonEnviar>
              </div>
            )}
          </form>
        </section>
      ))}
    </>
  );
}
