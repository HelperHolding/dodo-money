import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Aviso } from "@/components/Aviso";
import { obtenerPerfil } from "@/lib/contexto";
import { hoyCalendarioMX } from "@/lib/formato";
import { NOMBRE_COTEJO, nombreFactura, type Cotejo, type EstadoFactura } from "@/lib/compras/facturas";
import type { FormaPago } from "@/lib/compras/proveedores";
import { puedeEditarCompras } from "@/lib/roles";
import { leerRazonesSociales } from "@/lib/compras/razonesSociales";
import { textoCuenta } from "@/lib/compras/pagos";
import { leerSaldos } from "../../saldos/datos";
import { FormAnticipo } from "./FormAnticipo";
import { FormPago, type FacturaParaPagar, type ReservaPago } from "./FormPago";
import { diasDePago } from "../../servidor";

type Factura = { id: string; uuid: string | null; serie: string | null; folio: string | null; saldo: number; neto: number; pagado: number; metodo_pago: string | null; vence_el: string; pago_programado_el: string | null; estado: EstadoFactura; revisada: boolean; rfc_receptor: string };

export default async function NuevoPago({ searchParams }: { searchParams: Promise<{ proveedor?: string; factura?: string; reserva?:string; empresa?: string; tipo?: string; error?: string; fecha?: string; monto?: string }> }) {
  const { proveedor = "", factura = null, reserva=null, empresa: empresaParam, tipo, error, fecha, monto } = await searchParams;
  // Propuesta desde un complemento de pago (HD-28); se revisa como cualquier captura.
  const propuesta = factura && /^\d{4}-\d{2}-\d{2}$/.test(fecha ?? "") && fecha! <= hoyCalendarioMX() && Number(monto) > 0 ? { fecha: fecha!, monto: Number(monto) } : null;
  const anticipo = tipo === "anticipo";
  const { supabase, perfil } = await obtenerPerfil();
  if (!puedeEditarCompras(perfil.rol)) redirect("/compras/pagos");
  const { data: proveedores } = await supabase.from("proveedores").select("id, razon_social, nombre_comercial, forma_pago_habitual, activo").order("razon_social")
    .returns<{ id: string; razon_social: string; nombre_comercial: string | null; forma_pago_habitual: FormaPago; activo: boolean }[]>();
  const razones = (await leerRazonesSociales(supabase)).filter((e) => e.activa);
  const elegido = (proveedores ?? []).find((p) => p.id === proveedor);

  let facturas: FacturaParaPagar[] = [];
  let empresa: (typeof razones)[number] | undefined;
  let rfcs: string[] = [];
  let hayAbiertas = false;
  let disponible: number | null = 0;
  let reservas:ReservaPago[]=[];
  let ordenes: { id: string; folio: string }[] = [];
  if (anticipo) {
    // El anticipo no pide facturas. Sin razón social en el enlace se propone la única que tenga cuenta.
    const conCuenta = razones.filter((e) => textoCuenta(e));
    empresa = razones.find((e) => e.rfc === (empresaParam ?? "").toUpperCase()) ?? (conCuenta.length === 1 ? conCuenta[0] : undefined);
    if (elegido?.activo && empresa) {
      const { data, error: e } = await supabase.from("ordenes_compra").select("id, folio").eq("proveedor_id", elegido.id).eq("rfc_receptor", empresa.rfc)
        .in("estado", ["confirmada", "cerrada"]).order("creado_en", { ascending: false }).limit(50).returns<{ id: string; folio: string }[]>();
      if (e) throw new Error(e.message);
      ordenes = data ?? [];
    }
  } else if (elegido) {
    const { data } = await supabase.from("facturas_saldo").select("id, uuid, serie, folio, saldo, neto, pagado, metodo_pago, vence_el, pago_programado_el, estado, revisada, rfc_receptor")
      .eq("proveedor_id", elegido.id).eq("tipo", "ingreso").in("estado", ["por_pagar", "parcial"]).order("vence_el").returns<Factura[]>();
    const abiertas = (data ?? []).filter((f) => Number(f.saldo) > 0);
    hayAbiertas = abiertas.length > 0;
    rfcs = [...new Set(abiertas.map((f) => f.rfc_receptor))];
    // Sin empresa en el enlace: la de la factura preseleccionada (o la de la factura de la reserva); si no, la única que haya.
    let rfcDeEnlace: string | undefined;
    if (!razones.some((e) => e.rfc === (empresaParam ?? "").toUpperCase())) {
      let facturaEnlace: string | null = factura;
      if (!facturaEnlace && reserva) {
        const { data: r } = await supabase.from("reservas_boveda_saldo").select("factura_id").eq("id", reserva).maybeSingle<{ factura_id: string }>();
        facturaEnlace = r?.factura_id ?? null;
      }
      rfcDeEnlace = abiertas.find((f) => f.id === facturaEnlace)?.rfc_receptor;
    }
    empresa = razones.find((e) => e.rfc === (empresaParam ?? "").toUpperCase()) ?? razones.find((e) => e.rfc === rfcDeEnlace) ?? (rfcs.length === 1 ? razones.find((e) => e.rfc === rfcs[0]) : undefined);
    const deLaEmpresa = empresa ? abiertas.filter((f) => f.rfc_receptor === empresa!.rfc) : [];
    const cotejos = await Promise.all(deLaEmpresa.map(async (f) => (await supabase.rpc("cotejo_factura", { p_id: f.id })).data as Cotejo | null));
    facturas = deLaEmpresa.map((f, i) => {
      const c = cotejos[i];
      const bloqueada = c && c !== "cuadra" && c !== "sin_orden" && !f.revisada ? `${NOMBRE_COTEJO[c].texto}. Márcala como revisada en la factura para poder pagarla.` : null;
      return { ...f, saldo: Number(f.saldo), neto: Number(f.neto), pagado: Number(f.pagado), nombre: nombreFactura(f), bloqueada };
    });
    if(facturas.length){
      const {data,error:e}=await supabase.from("reservas_boveda_saldo").select("id,factura_id,pendiente,sucursal_id,sucursales(nombre)").is("anulado_en",null).gt("pendiente",0).in("factura_id",facturas.map(f=>f.id)).returns<ReservaPago[]>();
      if(e)throw new Error(e.message);reservas=data??[];
      const saldos = await leerSaldos(supabase, { proveedor: elegido.id, rfc: empresa!.rfc });
      disponible = saldos && saldos.reduce((t, s) => t + Math.round(s.disponible * 100), 0) / 100;
    }
  }

  const { data: sucursales } = anticipo ? { data: [] } : await supabase.from("sucursales").select("id,nombre").order("nombre");
  const bovedas = await Promise.all((sucursales ?? []).map(async s => {
    const {data,error} = await supabase.rpc("disponibilidad_boveda",{p_sucursal:s.id});
    return {id:s.id,nombre:s.nombre,disponible:error?0:Number(data?.disponible??0)};
  }));

  const {data:turnosVentas,error:errorTurnos}=anticipo?{data:[],error:null}:await supabase.from("turnos").select("id,sucursal_id,tipo,sucursales(nombre)").is("cerrado_en",null).returns<{id:string;sucursal_id:string;tipo:string;sucursales:{nombre:string}|null}[]>();
  if(errorTurnos)throw new Error(errorTurnos.message);
  const ventas=await Promise.all((turnosVentas??[]).map(async t=>{const {data,error}=await supabase.rpc("disponibilidad_ventas",{p_turno:t.id});if(error)throw new Error(error.message);return {id:t.id,nombre:`${t.sucursales?.nombre??"Sucursal"} · ${t.tipo}`,disponible:Number(data?.disponible??0)};}));
  // Las pestañas conservan el proveedor y la razón social elegidos.
  const pestana = (t?: "anticipo") => {
    const q = new URLSearchParams({ ...(t ? { tipo: t } : {}), ...(elegido ? { proveedor: elegido.id } : {}), ...(empresa ? { empresa: empresa.rfc } : {}) }).toString();
    return `/compras/pagos/nuevo${q ? `?${q}` : ""}`;
  };
  const ofrecerAnticipo = <Link href={pestana("anticipo")}>Registrar un anticipo</Link>;
  return (
    <>
      <EncabezadoPagina titulo="Registrar pago" info="Un pago puede cubrir varias facturas del mismo proveedor, completas o en abono." />
      <Aviso error={error} />
      <div><nav className="segmentos" aria-label="Qué vas a registrar">
        <Link href={pestana()} aria-current={anticipo ? undefined : "page"}>Pago de facturas</Link>
        <Link href={pestana("anticipo")} aria-current={anticipo ? "page" : undefined}>Anticipo</Link>
      </nav></div>
      <form className="seccion formulario" role="search">
        {anticipo && <input type="hidden" name="tipo" value="anticipo" />}
        <div className="campo">
          <label htmlFor="proveedor">Proveedor</label>
          <select id="proveedor" name="proveedor" defaultValue={proveedor} required>
            <option value="" disabled>Elige…</option>
            {(proveedores ?? []).map((p) => <option key={p.id} value={p.id}>{p.nombre_comercial ?? p.razon_social}</option>)}
          </select>
        </div>
        <div className="campo"><label htmlFor="empresa">Paga</label>
          <select id="empresa" name="empresa" defaultValue={empresa?.rfc ?? ""} required>
            <option value="" disabled>Elige razón social…</option>
            {razones.map((e) => <option key={e.rfc} value={e.rfc}>{e.razon_social}</option>)}
          </select></div>
        {factura && <input type="hidden" name="factura" value={factura} />}
        {reserva && <input type="hidden" name="reserva" value={reserva} />}
        {propuesta && <><input type="hidden" name="fecha" value={propuesta.fecha} /><input type="hidden" name="monto" value={propuesta.monto} /></>}
        <button className="boton boton-secundario" type="submit">{anticipo ? "Continuar" : "Ver sus facturas"}</button>
      </form>
      {elegido && (anticipo
        ? !elegido.activo
          ? <p className="vacio">Este proveedor está dado de baja: no se le registran anticipos.</p>
          : !empresa
            ? <p className="aviso">Elige la razón social desde la que pagas.</p>
            : <FormAnticipo key={`${elegido.id} ${empresa.rfc}`} proveedorId={elegido.id} proveedorNombre={elegido.nombre_comercial ?? elegido.razon_social}
                empresa={{ rfc: empresa.rfc, nombre: empresa.razon_social, cuenta: textoCuenta(empresa) }}
                hoy={hoyCalendarioMX()} dias={await diasDePago(supabase)} ordenes={ordenes} solicitud={crypto.randomUUID()} />
        : !hayAbiertas
        ? <p className="vacio">Este proveedor no tiene facturas por pagar. {ofrecerAnticipo}</p>
        : !empresa
          ? <p className="aviso">{rfcs.length > 1 ? `Este proveedor tiene facturas de ${rfcs.length} razones sociales. Elige desde cuál pagas.` : "Elige la razón social desde la que pagas."}</p>
          : !facturas.length
            ? <p className="vacio">Este proveedor no tiene facturas por pagar a nombre de {empresa.razon_social}. {ofrecerAnticipo}</p>
            : <FormPago proveedorId={elegido.id} proveedorNombre={elegido.nombre_comercial ?? elegido.razon_social}
                empresa={{ rfc: empresa.rfc, nombre: empresa.razon_social, cuenta: textoCuenta(empresa) }} facturas={facturas}
                forma={elegido.forma_pago_habitual} hoy={hoyCalendarioMX()} preseleccion={factura} propuesta={propuesta} dias={await diasDePago(supabase)}
                reservas={reservas} reservaInicial={reserva} disponible={disponible} bovedas={bovedas} ventas={ventas} solicitud={crypto.randomUUID()} />)}
    </>
  );
}
