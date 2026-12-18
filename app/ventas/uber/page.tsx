import {ConInfo} from "@/components/ConInfo";
import {CalendarioVentas} from "@/components/CalendarioVentas";
import {Aviso} from "@/components/Aviso";
import {EncabezadoPagina} from "@/components/EncabezadoPagina";
import {BotonEnviar} from "@/components/BotonEnviar";
import {MAX_DIAS,periodoElegido} from "@/lib/ventas/calculos";
import {mesDe,moverMes} from "@/lib/ventas/calendario";
import {obtenerPerfil} from "@/lib/contexto";
import {puedeImportarVentas,veVentasDeTodas} from "@/lib/roles";
import {fechaTexto,hoyCalendarioMX,pesos,pesosRedondos,porcentaje} from "@/lib/formato";
import {productosUber,resumenUber,type UberGuardada} from "@/lib/ventas/uber";
import {cargarUber,ventaDiariaUber} from "./datos";
import {fuenteOrdenUber} from "./acciones";

const TONO:Record<UberGuardada["estado"],string>={Finalizado:"exito",Cancelado:"peligro"};
const pedidosTexto=(n:number)=>`${n.toLocaleString("es-MX")} ${n===1?"pedido":"pedidos"}`;

/**
 * Ventas de Uber Eats leídas del portal Uber Eats Manager (extractor en el servidor de n8n). La venta es el subtotal del
 * pedido (lo que vale la comida en el menú de Uber, con IVA); la promoción que paga el restaurante, las comisiones y las
 * retenciones quedan aparte, y el neto es lo que Uber deposita.
 */
export default async function UberEats({searchParams}:{searchParams:Promise<{mes?:string;desde?:string;hasta?:string;sucursal?:string;ok?:string;error?:string}>}){
  const {supabase,perfil}=await obtenerPerfil(),q=await searchParams,edita=puedeImportarVentas(perfil.rol);
  const hoy=hoyCalendarioMX();
  const mes=/^\d{4}-(0[1-9]|1[0-2])$/.test(q.mes??"")&&q.mes!<=hoy.slice(0,7)?q.mes!:hoy.slice(0,7);
  const finMes=new Date(Date.UTC(Number(mes.slice(0,4)),Number(mes.slice(5,7)),0)).toISOString().slice(0,10);
  const periodo=periodoElegido(q.desde,q.hasta,{desde:`${mes}-01`,hasta:finMes<hoy?finMes:hoy});
  const {desde,hasta}=periodo;
  const inicio=moverMes(mesDe(hoy),-12),inicioCalendario=`${inicio.anio}-${String(inicio.mes).padStart(2,"0")}-01`;

  const {data:sucursales,error}=await supabase.from("sucursales").select("id,nombre").order("nombre");if(error)throw Error(error.message);
  const sucursal=veVentasDeTodas(perfil.rol)?(sucursales??[]).find(s=>s.id===q.sucursal)?.id??null:perfil.sucursal_id;
  const [ordenes,diario]=await Promise.all([
    cargarUber(supabase,sucursal,desde,hasta),
    ventaDiariaUber(supabase,sucursal,desde<inicioCalendario?desde:inicioCalendario,hoy),
  ]);
  const nombres=new Map((sucursales??[]).map(s=>[s.id,s.nombre]));
  const r=resumenUber(ordenes),productos=productosUber(ordenes).slice(0,15);
  const comisiones=Math.round((r.comision+r.cargoOferta-r.ajusteMarketing)*100)/100,retenciones=Math.round((r.retencionIva+r.retencionIsr)*100)/100;
  const parte=(n:number)=>porcentaje(r.subtotal?n/r.subtotal:null);

  return <>
    <EncabezadoPagina titulo="Ventas Uber Eats" descripcion={<>{sucursal?nombres.get(sucursal):"Todas las sucursales"} · {pedidosTexto(r.pedidos)} · <strong>{pesos(r.subtotal)}</strong> de subtotal</>}/>
    <Aviso ok={q.ok} error={q.error}/>
    <CalendarioVentas key={`${desde}|${hasta}|${sucursal??""}`} venta={diario.venta} periodo={periodo} hoy={hoy}
      maxDias={MAX_DIAS} sucursal={sucursal} sucursales={veVentasDeTodas(perfil.rol)?sucursales??[]:null} ruta="/ventas/uber"/>
    <div className="rappi-titulo"><h2>Pedidos del portal</h2>
      <ConInfo titulo="Pedidos del portal" etiqueta="Qué suma de Uber Eats">Pedidos que llegan del portal Uber Eats Manager cada 15 minutos, con un repaso del día anterior a las 6:45. La venta es el subtotal (precio del menú de Uber, con IVA) de los pedidos finalizados. Los pedidos de Uber Eats que operación captura en Dodo IS por el call center no se suman, para no contarlos dos veces.</ConInfo></div>
    <section className="tablero-pantalla rappi-pantalla" aria-label="Resumen del periodo">
      <div className="indicadores-marco"><div className="indicadores">
        <div className="indicador"><span className="indicador-etiqueta">Venta (subtotal)</span><strong className="indicador-valor">{pesosRedondos(r.subtotal)}</strong><span className="indicador-detalle">Precio del menú de Uber · con IVA · antes de la promoción del restaurante.</span></div>
        <div className="indicador"><span className="indicador-etiqueta">Pedidos finalizados</span><strong className="indicador-valor">{r.pedidos.toLocaleString("es-MX")}</strong><span className="indicador-detalle">{r.cancelados} cancelados{r.excluidos?` · ${r.excluidos} marcados como capturados en Dodo IS`:""}.</span></div>
        <div className="indicador"><span className="indicador-etiqueta">Ticket promedio</span><strong className="indicador-valor">{r.ticket===null?"—":pesos(r.ticket)}</strong><span className="indicador-detalle">Subtotal entre pedidos finalizados.</span></div>
        <div className="indicador"><span className="indicador-etiqueta">Neto que deposita Uber</span><strong className="indicador-valor">{pesosRedondos(r.neto)}</strong><span className="indicador-detalle">{parte(r.neto)} del subtotal, después de promoción, comisiones y retenciones.</span></div>
      </div></div>
    </section>
    <section className="seccion" aria-labelledby="u-desglose">
      <h2 id="u-desglose">Del subtotal al depósito</h2>
      <dl className="pedido-totales">
        <div><dt>Subtotal</dt><dd>{pesos(r.subtotal)}</dd></div>
        <div><dt>Promoción pagada por el restaurante</dt><dd>−{pesos(r.promo)} ({parte(r.promo)})</dd></div>
        <div><dt>Comisión de Uber (15 %)</dt><dd>−{pesos(r.comision)}</dd></div>
        <div><dt>Cargo por oferta</dt><dd>−{pesos(r.cargoOferta)}</dd></div>
        <div><dt>Ajuste de marketing (bonificación)</dt><dd>+{pesos(r.ajusteMarketing)}</dd></div>
        <div className="pedido-total"><dt>Comisiones netas</dt><dd>−{pesos(comisiones)} ({parte(comisiones)})</dd></div>
        <div><dt>Retención de IVA</dt><dd>−{pesos(r.retencionIva)}</dd></div>
        <div><dt>Retención de ISR</dt><dd>−{pesos(r.retencionIsr)}</dd></div>
        {r.otros!==0&&<div><dt>Otros conceptos</dt><dd>{r.otros<0?"−":"+"}{pesos(Math.abs(r.otros))}</dd></div>}
        <div className="pedido-total"><dt>Neto</dt><dd>{pesos(r.neto)}</dd></div>
      </dl>
      <ConInfo titulo="Del subtotal al depósito" etiqueta="Cómo leer esto">Las retenciones de IVA ({pesos(retenciones)} en total con ISR) son impuestos que Uber entera a cuenta del restaurante: se acreditan, no son gasto. En el P&L la comisión neta va a «Comisiones de agregadores» y la promoción a «Marketing de agregadores».</ConInfo>
    </section>
    <section className="seccion" aria-labelledby="u-productos">
      <h2 id="u-productos">Más vendidos</h2>
      {!productos.length?<p className="vacio">Sin pedidos finalizados en este periodo.</p>:
      <table className="tabla tabla-tarjetas"><thead><tr><th scope="col">Producto</th><th scope="col">Piezas</th><th scope="col">Importe</th></tr></thead>
        <tbody>{productos.map(p=><tr key={p.nombre}><td data-label="Producto">{p.nombre}</td><td data-label="Piezas" className="monto">{p.cantidad.toLocaleString("es-MX")}</td><td data-label="Importe" className="monto">{pesos(p.importe)}</td></tr>)}</tbody></table>}
    </section>
    <section className="seccion rappi-pedidos" aria-labelledby="u-pedidos">
      <div className="seccion-cabecera detalle-cabecera"><span className="plegable-titulo"><h2 id="u-pedidos">Pedidos ({ordenes.length})</h2></span><span className="plegable-resumen">{r.pedidos} suman · {pesos(r.subtotal)}</span></div>
      {!ordenes.length?<p className="vacio">No llegaron pedidos del portal en este periodo.</p>:(
        <div className="tabla-contenedor"><table className="tabla">
          <caption className="solo-lector">Pedidos de Uber Eats del periodo, del más reciente al más antiguo</caption>
          <thead><tr><th scope="col">Pedido</th><th scope="col">Detalle</th><th scope="col">Importes</th></tr></thead>
          <tbody>{[...ordenes].sort((a,b)=>b.fecha.localeCompare(a.fecha)||b.hora.localeCompare(a.hora)).map(o=><tr key={o.uber_id}>
            <td><div className="pedido-orden">
              <strong>{fechaTexto(o.fecha)} · {o.hora.slice(0,5)}</strong>
              <small>#{o.pedido} · {nombres.get(o.sucursal_id)}</small>
              <span className="pedido-insignias">
                <span className="insignia insignia-punto" data-tono={TONO[o.estado]}>{o.estado}</span>
                {o.estado==="Finalizado"&&<span className="insignia" data-tono={o.sumar?"marca":undefined}>{o.sumar?"Fuente Uber Eats":"Incluido en Dodo IS"}</span>}
              </span>
              {edita&&o.estado==="Finalizado"&&<form action={fuenteOrdenUber}>
                <input type="hidden" name="id" value={o.uber_id}/><input type="hidden" name="sumar" value={o.sumar?"no":"si"}/>
                <BotonEnviar className="boton boton-secundario boton-compacto" confirmar={o.sumar?"¿Marcar este pedido como incluido en Dodo IS? Dejará de sumar en la venta de Uber Eats.":"¿Volver a sumar este pedido desde Uber Eats?"}>{o.sumar?"Marcar como incluido en Dodo IS":"Volver a sumar desde Uber Eats"}</BotonEnviar>
              </form>}
            </div></td>
            <td>{!o.uber_lineas.length?<span className="vacio">Sin detalle de productos</span>:<ul className="pedido-lineas">{o.uber_lineas.map(p=><li key={p.linea}>
              <span><span className="pedido-cantidad">{p.cantidad}×</span> {p.nombre}</span><span className="monto">{pesos(Number(p.importe))}</span>
              {p.opciones&&<span className="pedido-opciones">{p.opciones.split(" · ").map((x,i)=><span key={i} data-serie={(i%4)+1}>{x}</span>)}</span>}
            </li>)}</ul>}</td>
            <td><dl className="pedido-totales">
              <div><dt>Subtotal</dt><dd>{pesos(Number(o.subtotal))}</dd></div>
              <div><dt>Promoción restaurante</dt><dd>−{pesos(Number(o.promo_restaurante))}</dd></div>
              <div><dt>Comisiones netas</dt><dd>−{pesos(Math.round((Number(o.comision)+Number(o.cargo_oferta)-Number(o.ajuste_marketing))*100)/100)}</dd></div>
              <div><dt>Retenciones</dt><dd>−{pesos(Math.round((Number(o.retencion_iva)+Number(o.retencion_isr))*100)/100)}</dd></div>
              {Number(o.otros)!==0&&<div><dt>Otros</dt><dd>{pesos(Number(o.otros))}</dd></div>}
              <div className="pedido-total"><dt>Neto</dt><dd>{pesos(Number(o.neto))}</dd></div>
            </dl></td>
          </tr>)}</tbody>
        </table></div>)}
    </section>
  </>;
}
