import { ConInfo } from "@/components/ConInfo";
import {CANALES_DELIVERY,deliveryConsolidado,participacionCanales} from "@/lib/ventas/reporte";
import { pesos,pesosRedondos,porcentaje,fechaTexto } from "@/lib/formato";
import { Cambio } from "@/components/Indicadores";
import { cambioRelativo,type Indicador } from "@/lib/ventas/tablero";
import type { CanalReporte,ResumenReporte } from "@/lib/ventas/reporte";

export function VentasPorCanal({canales,detalle=false}:{canales:CanalReporte[];detalle?:boolean}){
 const participaciones=participacionCanales(canales.map(c=>c.actual.total));
 return <><section className="seccion"><h2>Ventas por canal</h2>
 <p className="saldo-nota">Separación por fuente: POS / Dodo IS sin la venta de agregador, Rappi y Rappi Turbo. Rappi usa el subtotal del restaurante del portal y, en los días capturados en Dodo IS, lo capturado (lo que paga el cliente); en esos días Turbo se estima con la proporción del portal. No es el depósito recibido ni la liquidación después de comisiones.</p>
 <div className="tabla-contenedor"><table className="tabla tabla-tarjetas">
 <thead><tr><th>Canal</th><th>Venta total con IVA</th><th>% de la venta</th><th>Venta neta sin IVA</th><th>Pedidos</th><th>Ticket promedio</th><th>Costo teórico</th></tr></thead>
 <tbody>{canales.map((c,i)=><tr key={c.clave}><td data-label="Canal"><strong>{c.nombre}</strong></td><td data-label="Venta total con IVA" className="monto">{pesos(c.actual.total)}</td><td data-label="% de la venta" className="monto"><strong>{participaciones[i]===null?"—":porcentaje(participaciones[i]!)}</strong></td><td data-label="Venta neta sin IVA" className="monto">{pesos(c.actual.neta)}</td><td data-label="Pedidos" className="monto">{c.actual.pedidos}</td><td data-label="Ticket promedio" className="monto">{c.actual.ticket===null?"—":pesos(c.actual.ticket)}</td><td data-label="Costo teórico" className="monto">{c.actual.costoPct===null?"—":porcentaje(c.actual.costoPct)}</td></tr>)}</tbody>
 </table></div>
 </section>
 {detalle&&canales.map(c=><section className="seccion" key={c.clave}><h2>Venta por día · {c.nombre}</h2>
 {!c.dias.length?<p className="vacio">Sin ventas importadas para este canal en el periodo.</p>:<div className="tabla-contenedor"><table className="tabla tabla-tarjetas"><thead><tr><th>Fecha</th><th>Pedidos</th><th>Venta con IVA</th><th>IVA</th><th>Ticket</th></tr></thead><tbody>{c.dias.map(d=><tr key={d.fecha}><td data-label="Fecha">{fechaTexto(d.fecha)}</td><td data-label="Pedidos" className="monto">{d.pedidos}</td><td data-label="Venta con IVA" className="monto">{pesos(d.total)}</td><td data-label="IVA" className="monto">{pesos(d.iva)}</td><td data-label="Ticket" className="monto">{d.ticket===null?"—":pesos(d.ticket)}</td></tr>)}</tbody></table></div>}</section>)}</>;
}

/** Una tarjeta de canal: venta, % de la venta, cambio contra el periodo anterior, pedidos, ticket, neta y costo. */
function TarjetaCanal({nombre,actual,anterior,parte,consolidado,deDelivery}:{nombre:string;actual:ResumenReporte;anterior:ResumenReporte|null;parte:number|null;consolidado?:{suma:string;clase?:string};deDelivery?:number|null}){
 const cambio=cambioRelativo(actual.total,anterior?.total??null);
 const indicador:Indicador={clave:"venta",etiqueta:nombre,valor:actual.total,cambio,unidad:"fraccion",favorable:cambio===null||cambio===0?null:cambio>0};
 return <div className={consolidado?`indicador indicador-consolidado${consolidado.clase?` ${consolidado.clase}`:""}`:"indicador"}>
  <span className="indicador-etiqueta">{nombre} · {parte===null?"—":porcentaje(parte)} de la venta</span>
  <strong className="indicador-valor">{pesosRedondos(actual.total)}</strong>
  <span className="indicador-cambio" data-favorable={indicador.favorable===null?undefined:indicador.favorable?"si":"no"} title="Contra el periodo anterior del mismo largo"><Cambio i={indicador}/></span>
  <span className="indicador-detalle">{actual.pedidos.toLocaleString("es-MX")} pedidos · ticket {actual.ticket===null?"—":pesos(actual.ticket)}{deDelivery!==undefined&&<> · {deDelivery===null?"—":porcentaje(deDelivery)} del delivery</>}</span>
  <span className="indicador-detalle">{consolidado?`${consolidado.suma} · neta ${pesosRedondos(actual.neta)}`:<>Neta {pesosRedondos(actual.neta)} · costo {actual.costoPct===null?"—":porcentaje(actual.costoPct)}</>}</span>
 </div>;
}

/** Tarjetas de arriba del tablero: POS / Dodo IS y Delivery (Rappi + Rappi Turbo + Uber Eats, su % es la suma de los
 * tres: todo lo que no es POS) con su cambio contra el periodo anterior; justo debajo, una tarjeta más chica por agregador
 * con su % de la venta y su parte del delivery. */
export function TarjetasCanales({canales}:{canales:CanalReporte[]}){
 const participaciones=participacionCanales(canales.map(c=>c.actual.total));
 const delivery=deliveryConsolidado(canales);
 const parteDelivery=canales.reduce<number|null>((s,c,i)=>!CANALES_DELIVERY.includes(c.clave)||participaciones[i]===null?s:(s??0)+participaciones[i]!,null);
 const principales=canales.map((c,i)=>({c,parte:participaciones[i]})).filter(x=>!CANALES_DELIVERY.includes(x.c.clave));
 const agregadores=canales.map((c,i)=>({c,parte:participaciones[i]})).filter(x=>CANALES_DELIVERY.includes(x.c.clave));
 return <section className="canales-resumen indicadores-marco" aria-labelledby="t-canales"><h2 id="t-canales">Por canal</h2>
 <div className="canales-filas">
  <div className="indicadores" data-columnas={principales.length+(delivery?1:0)}>
   {principales.map(({c,parte})=><TarjetaCanal key={c.clave} nombre={c.nombre} actual={c.actual} anterior={c.anterior} parte={parte}/>)}
   {delivery&&<TarjetaCanal nombre="Delivery" actual={delivery.actual} anterior={delivery.anterior} parte={parteDelivery} consolidado={{suma:agregadores.map(x=>x.c.nombre).join(" + "),clase:"indicador-delivery"}}/>}
  </div>
  {agregadores.length>0&&<div className="indicadores indicadores-agregadores" data-columnas={agregadores.length} aria-label="Delivery por agregador">
   {agregadores.map(({c,parte})=><TarjetaCanal key={c.clave} nombre={c.nombre} actual={c.actual} anterior={c.anterior} parte={parte} deDelivery={delivery&&delivery.actual.total>0?c.actual.total/delivery.actual.total:null}/>)}
  </div>}
 </div>
 <ConInfo titulo="Por canal" etiqueta="Cómo leer esto">POS / Dodo IS no incluye la venta de agregador: es Rappi capturado en Dodo IS y va en Rappi. Delivery es Rappi, Rappi Turbo y Uber Eats: todo lo que no es POS, y su % es la suma de los tres; compara contra el periodo anterior solo cuando todos sus canales tienen datos en ese periodo. Debajo va cada agregador con su % de la venta y su parte del delivery. Rappi usa el subtotal del restaurante del portal y, en los días capturados en Dodo IS, lo capturado (lo que paga el cliente). Dodo IS no distingue Turbo: en esos días Turbo se estima con la proporción del portal. Uber Eats es el subtotal de los pedidos del portal (antes de la promoción del restaurante); lo capturado en Dodo IS por call center no se suma. No es el depósito recibido ni la liquidación después de comisiones.</ConInfo>
 </section>;
}
