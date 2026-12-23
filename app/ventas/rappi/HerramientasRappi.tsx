import {BotonEnviar} from "@/components/BotonEnviar";
import {pesos} from "@/lib/formato";
import {unidadesRappi} from "@/lib/ventas/rappiProductos";
import {cotejoRappiDodo,resumenPanelRappi,type AgregadorDodo,type CatalogoRappi,type RappiGuardada} from "@/lib/ventas/rappi";
import {cambiarFuente,vincularProducto} from "./acciones";
import {FormularioRappi} from "./Formulario";
import {MasVendidosRappi} from "./PanelRappi";
import {PiezasRappi} from "./PiezasRappi";
import {ProductosRappi} from "./ProductosRappi";

type Dodo={dodo_id:number;nombre:string;categoria:string|null};

/**
 * Lo que solo tiene Rappi, abajo de Ventas → Delivery con el filtro Rappi o Rappi Turbo: productos con su costo, la carga
 * del historial en Excel, el cotejo con Dodo IS en días capturados ahí, los pedidos de agregador de Dodo IS, el vínculo de
 * productos con el catálogo y la fuente de ventas por periodo. Antes vivía en Ventas → Rappi.
 */
export function HerramientasRappi({ordenes,delFiltro,pedidosDodo,agregador,catalogo,dodo,piezas,sucursal,sucursales,nombres,desde,hasta,edita}:{
  ordenes:RappiGuardada[];
  /** Órdenes de la tienda filtrada (normal o Turbo) para la lista de productos; el cotejo y la fuente usan todas. */
  delFiltro:RappiGuardada[];pedidosDodo:RappiGuardada[];agregador:AgregadorDodo[];catalogo:CatalogoRappi[];dodo:Dodo[];
  piezas:{rappi_producto_id:number;dodo_id:number;cantidad:number}[];sucursal:string|null;sucursales:{id:string;nombre:string}[];
  nombres:Map<string,string>;desde:string;hasta:string;edita:boolean;
}){
  const ids=new Set(ordenes.flatMap(o=>o.rappi_lineas.map(p=>Number(p.producto_id)))),productos=catalogo.filter(c=>ids.has(Number(c.id)));
  const piezasDe=(id:number)=>piezas.filter(x=>Number(x.rappi_producto_id)===id).map(x=>({dodo_id:x.dodo_id,cantidad:Number(x.cantidad)})),nombreDodo=new Map(dodo.map(d=>[d.dodo_id,d.nombre]));
  const totalDodo=pedidosDodo.reduce((s,o)=>s+Number(o.subtotal_restaurante),0);
  // Cotejo: solo días con venta de agregador en Dodo IS (ahí Dodo IS es la fuente y Rappi sirve para revisar).
  const cotejo=cotejoRappiDodo(ordenes,agregador).filter(d=>d.dodoTotal>0),difCotejo=cotejo.filter(d=>Math.abs(d.diferencia)>=1);
  return <>
    <ProductosRappi resumen={unidadesRappi(delFiltro,catalogo,dodo)}><MasVendidosRappi productos={resumenPanelRappi(delFiltro).productos}/></ProductosRappi>
    {edita&&<FormularioRappi sucursales={sucursales}/>}
    {cotejo.length>0&&<details className="seccion rappi-acordeon" open={difCotejo.length>0}><summary><strong>Cotejo con Dodo IS</strong><span>{cotejo.length} {cotejo.length===1?"día":"días"} con Rappi capturado en Dodo IS · {difCotejo.length?`${difCotejo.length} con diferencia`:"sin diferencias"}</span></summary>
      <p className="saldo-nota">En estos días la venta de Rappi sale de Dodo IS (agregador) y las órdenes del portal no se suman. Operación captura en Dodo IS lo que paga el cliente (con el descuento del restaurante y el de Rappi), así que se compara contra «A facturar» de las órdenes finalizadas del portal, ambos con IVA. Una diferencia suele ser una orden sin capturar, un cupón que Rappi cubrió completo, un combo capturado por piezas o un descuento de Rappi distinto al de la promoción.</p>
      <table className="tabla tabla-tarjetas"><thead><tr><th scope="col">Día</th>{!sucursal&&<th scope="col">Sucursal</th>}<th scope="col">Dodo IS</th><th scope="col">Rappi · a facturar</th><th scope="col">Diferencia</th></tr></thead>
      <tbody>{cotejo.map(d=><tr key={`${d.sucursal_id}|${d.fecha}`}><td data-label="Día">{d.fecha}</td>{!sucursal&&<td data-label="Sucursal">{nombres.get(d.sucursal_id)??d.sucursal_id}</td>}<td data-label="Dodo IS" className="monto">{pesos(d.dodoTotal)} · {d.dodoPedidos}</td><td data-label="Rappi · a facturar" className="monto">{pesos(d.rappiTotal)} · {d.rappiOrdenes}</td><td data-label="Diferencia" className="monto">{Math.abs(d.diferencia)<1?"—":pesos(d.diferencia)}</td></tr>)}</tbody></table></details>}
    {pedidosDodo.length>0&&<details className="seccion rappi-acordeon"><summary><strong>Pedidos de agregador en Dodo IS ({pedidosDodo.length})</strong><span>{pesos(totalDodo)} · lo capturado por operación</span></summary>
      <p className="saldo-nota">Estos pedidos suman a la venta de Rappi en los días en que operación los captura en Dodo IS. El importe es lo que paga el cliente (menú de agregador con los descuentos aplicados) y la hora es la de captura.</p>
      <table className="tabla tabla-tarjetas"><thead><tr><th scope="col">Día y hora</th>{!sucursal&&<th scope="col">Sucursal</th>}<th scope="col">Productos</th><th scope="col">Importe</th></tr></thead>
      <tbody>{[...pedidosDodo].sort((a,b)=>(b.fecha+b.hora).localeCompare(a.fecha+a.hora)).map(o=><tr key={o.rappi_id}><td data-label="Día y hora">{o.fecha} · {o.hora}</td>{!sucursal&&<td data-label="Sucursal">{nombres.get(o.sucursal_id)??o.sucursal_id}</td>}<td data-label="Productos">{o.rappi_lineas.map(l=>`${l.nombre} ${pesos(Number(l.importe))}`).join(" + ")}</td><td data-label="Importe" className="monto">{pesos(Number(o.subtotal_restaurante))}</td></tr>)}</tbody></table></details>}
    {edita&&productos.length>0&&<details className="seccion rappi-acordeon"><summary><strong>Vincular productos para calcular costos</strong><span>{productos.length} productos · {productos.filter(p=>!p.piezas?.length).length} sin vínculo{productos.some(p=>p.automatico)?` · ${productos.filter(p=>p.automatico).length} automáticos`:""}</span></summary><p className="saldo-nota">Liga cada producto de Rappi a un producto del catálogo. Si el renglón trae extras (pizza + dip, refresco o rolls) o es un combo de Rappi, usa "Varias piezas": su costo será la suma de sus piezas. Los que no ligues se arman solos desde el nombre cuando se reconocen todas sus partes (tamaño de pizza, refresco, dip, rolls); un vínculo o piezas a mano mandan sobre lo automático.</p>{productos.map(p=>{const varias=piezasDe(Number(p.id));return <div key={p.id} className="rappi-vinculo"><form action={vincularProducto} className="formulario"><input type="hidden" name="id" value={p.id}/><div className="campo"><label htmlFor={`producto-${p.id}`}>{p.nombre}</label><select id={`producto-${p.id}`} name="dodo" defaultValue={p.dodo_id??""}><option value="">{varias.length?"Ligado a varias piezas":"Sin vínculo / sin costo"}</option>{dodo.map(d=><option key={d.dodo_id} value={d.dodo_id}>{d.nombre}</option>)}</select></div><BotonEnviar>Guardar vínculo</BotonEnviar></form>{p.automatico&&<p className="saldo-nota">Automático: {p.piezas?.map(v=>`${v.cantidad!==1?`${v.cantidad} × `:""}${v.nombre}`).join(" + ")}</p>}{varias.length>0&&<p className="saldo-nota">Piezas: {varias.map(v=>`${v.cantidad!==1?`${v.cantidad} × `:""}${nombreDodo.get(v.dodo_id)??v.dodo_id}`).join(" + ")}</p>}<details><summary>Varias piezas</summary><PiezasRappi id={Number(p.id)} inicial={varias} catalogo={dodo}/></details></div>;})}</details>}
    {edita&&ordenes.length>0&&<section className="seccion"><h2>Fuente de ventas Rappi</h2><p>Es automático: en los días en que Dodo IS ya trae venta de agregador, las órdenes del portal no se suman y quedan solo para cotejo. Usa esto solo para excepciones, por ejemplo un periodo capturado en Dodo IS sin agregador. El historial se conserva y una reimportación conserva esta elección.</p><form action={cambiarFuente} className="formulario"><div className="rejilla"><div className="campo"><label htmlFor="fuente-sucursal">Sucursal</label><select id="fuente-sucursal" name="sucursal" required defaultValue={sucursal??""}><option value="">Selecciona</option>{sucursales.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></div><div className="campo"><label htmlFor="fuente-desde">Desde</label><input id="fuente-desde" name="desde" type="date" defaultValue={desde} required/></div><div className="campo"><label htmlFor="fuente-hasta">Hasta</label><input id="fuente-hasta" name="hasta" type="date" defaultValue={hasta} required/></div><div className="campo"><label htmlFor="fuente">Fuente de ventas</label><select id="fuente" name="sumar"><option value="no">Ya incluidas en Dodo IS</option><option value="si">Sumar desde el historial Rappi</option></select></div></div><BotonEnviar confirmar="¿Cambiar la fuente de ventas del periodo seleccionado?">Actualizar fuente</BotonEnviar></form></section>}
  </>;
}
