import type {Canal} from "./canales.ts";
// @ts-expect-error Node strip-types requiere extensión explícita.
import {ORIGENES_CLIENTE} from "../costeo/preciosPOS.ts";
export type Cobro={articulo_id:string|null;nombre:string;sucursal_id:string;canal:Canal;fecha:string;hora:string;precio:number;dodo_id:number|null};
export type LineaDodo={pedido_id:string;dodo_id:number;nombre:string;precio_sin_descuento:number;combo:string|null;
 pedidos:{sucursal_id:string;fecha:string;hora:string;tipo:string;estado:string;agregador:string|null;origen?:string}};
export type LineaRappi={rappi_id:string;producto_id:number;nombre:string;cantidad:number;importe:number;
 rappi_ordenes:{sucursal_id:string;fecha:string;hora:string;estado:string;tienda_id:string}};
export type LineaUber={uber_id:string;producto_id:number;nombre:string;cantidad:number;importe:number;
 uber_ordenes:{sucursal_id:string;fecha:string;hora:string;estado:string}};
export const normalizarNombre=(s:string)=>s.trim().toLowerCase().replace(/\s+/g," ").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
const centavos=(n:number)=>Math.round(n*100)/100;
/** Dodo IS: tienda/entrega por tipo de pedido, sin agregador, personal ni cancelados. Un combo = la suma de sus renglones;
 * cuando el mismo combo viene repetido en un pedido, cada instancia se cierra al completar sus renglones (`piezasPorCombo`: articulo_id del combo → total de renglones);
 * si no se conoce, se abre otra instancia al repetirse una pieza. Los renglones deben llegar ordenados por pedido y renglón (el llamador los ordena).
 * Precio no finito o ≤ 0 en un producto suelto se omite; una pieza de combo en 0 suma (puede ser regalo) y un combo que termina ≤ 0 no se emite. */
export function cobrosDodo(lineas:readonly LineaDodo[],articuloPorDodo:ReadonlyMap<number,string>,comboPorNombre:ReadonlyMap<string,string>,piezasPorCombo:ReadonlyMap<string,number>=new Map()):Cobro[]{
 const out:Cobro[]=[];
 const combos=new Map<string,{cobro:Cobro;piezas:Set<number>;lineas:number}[]>();
 for(const l of lineas){
  const p=l.pedidos;
  if(p.agregador||p.estado!=="entregado"||!ORIGENES_CLIENTE.has(p.origen??"")||(p.tipo!=="en_tienda"&&p.tipo!=="entrega"))continue;
  const canal:Canal=p.tipo==="entrega"?"entrega":"tienda",precio=l.precio_sin_descuento===null||l.precio_sin_descuento===undefined?NaN:Number(l.precio_sin_descuento);
  if(!l.combo){if(!Number.isFinite(precio)||precio<=0)continue;out.push({articulo_id:articuloPorDodo.get(l.dodo_id)??null,nombre:l.nombre,sucursal_id:p.sucursal_id,canal,fecha:p.fecha,hora:p.hora,precio:centavos(precio),dodo_id:l.dodo_id});continue;}
  const k=`${l.pedido_id}|${normalizarNombre(l.combo)}`,lista=combos.get(k)??[];
  let actual=lista.at(-1);
  const articuloCombo=comboPorNombre.get(normalizarNombre(l.combo))??null,tamano=articuloCombo?piezasPorCombo.get(articuloCombo):undefined;
  if(!actual||(tamano!==undefined?actual.lineas>=tamano:actual.piezas.has(l.dodo_id))){
   actual={lineas:0,cobro:{articulo_id:articuloCombo,nombre:l.combo,sucursal_id:p.sucursal_id,canal,fecha:p.fecha,hora:p.hora,precio:0,dodo_id:null},piezas:new Set()};
   lista.push(actual);combos.set(k,lista);
  }
  actual.piezas.add(l.dodo_id);actual.lineas++;if(Number.isFinite(precio))actual.cobro.precio=centavos(actual.cobro.precio+precio);
 }
 for(const lista of combos.values())for(const c of lista)if(c.cobro.precio>0)out.push(c.cobro);
 return out;
}
/** Rappi: órdenes Finalizado, precio unitario = importe ÷ cantidad; canal por tienda; artículo por combo ligado o por producto. */
export function cobrosRappi(lineas:readonly LineaRappi[],canalPorTienda:ReadonlyMap<string,Canal>,productos:ReadonlyMap<number,{dodo_id:number|null;menu_articulo_id:string|null}>,articuloPorDodo:ReadonlyMap<number,string>):Cobro[]{
 const out:Cobro[]=[];
 for(const l of lineas){
  const o=l.rappi_ordenes,canal=canalPorTienda.get(o.tienda_id);
  if(o.estado!=="Finalizado"||!canal||!(Number(l.cantidad)>0)||!(Number(l.importe)>0))continue;
  const pr=productos.get(Number(l.producto_id)),articulo=pr?.menu_articulo_id??(pr?.dodo_id!=null?articuloPorDodo.get(pr.dodo_id)??null:null);
  out.push({articulo_id:articulo,nombre:l.nombre,sucursal_id:o.sucursal_id,canal,fecha:o.fecha,hora:o.hora,precio:centavos(Number(l.importe)/Number(l.cantidad)),dodo_id:pr?.dodo_id??null});
 }
 return out;
}
/** Uber Eats: pedidos Finalizado, precio unitario = importe ÷ cantidad (con IVA, antes de la promoción del restaurante); artículo = el que se ligó al producto en «Ligar Uber». */
export function cobrosUber(lineas:readonly LineaUber[],productos:ReadonlyMap<number,{menu_articulo_id:string|null}>):Cobro[]{
 const out:Cobro[]=[];
 for(const l of lineas){
  const o=l.uber_ordenes;
  if(o.estado!=="Finalizado"||!(Number(l.cantidad)>0)||!(Number(l.importe)>0))continue;
  out.push({articulo_id:productos.get(Number(l.producto_id))?.menu_articulo_id??null,nombre:l.nombre,sucursal_id:o.sucursal_id,canal:"uber",fecha:o.fecha,hora:o.hora,precio:centavos(Number(l.importe)/Number(l.cantidad)),dodo_id:null});
 }
 return out;
}
