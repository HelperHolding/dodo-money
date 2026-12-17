import type { Hoja } from "./xlsx";
import type { VentaDia, VentaProducto } from "./calculos";
import type { Pedido, LineaPedido } from "./pedidos";
import type {TipoDesglose} from "./extraer";
import {createHash} from "node:crypto";
import type {PiezaRappi} from "./rappiPiezas";
export type OrdenRappi = { rappi_id:string;tienda_id:string;fecha:string;hora:string;estado:"Finalizado"|"Cancelado"|"Con reclamo";pago:string;bruto:number;descuento_restaurante:number;subtotal_restaurante:number;descuento_rappi:number;facturar:number };
export type ProductoRappi = {rappi_id:string;linea:number;nombre:string;opciones:string;cantidad:number;importe:number;clave:string};
export type RappiGuardada = OrdenRappi & {sucursal_id:string;sumar:boolean;archivo:string;registrado_en:string;rappi_lineas:(Omit<ProductoRappi,"clave"> & {producto_id:number})[]};
/** piezas: lo que lleva una unidad (a mano, vínculo simple o armadas del nombre, ver resolverPiezasRappi); automatico si salen del nombre. */
export type CatalogoRappi = {id:number;clave:string;nombre:string;dodo_id:number|null;piezas?:readonly PiezaRappi[];automatico?:boolean};
/** Las órdenes que manda el extractor del portal (en vivo cada 15 min y el cierre diario) se guardan con este archivo; las del Excel, con su nombre. */
export const PREFIJO_EN_VIVO="portal-rappi-";
export const archivoEnVivo=(desde:string,hasta:string)=>`${PREFIJO_EN_VIVO}${desde}_${hasta}.json`;
export const esEnVivo=(archivo:string)=>archivo.startsWith(PREFIJO_EN_VIVO);
const centavos=(n:number)=>Math.round(n*100)/100;
export const claveDia=(sucursal:string,fecha:string)=>`${sucursal}|${fecha}`;
/** Venta de agregador que Dodo IS ya trae por día (desglose «agregador» de ventas_dia), con IVA. */
export type AgregadorDodo={sucursal_id:string;fecha:string;pedidos:number;total:number};
/**
 * Días (sucursal|fecha) en que Dodo IS ya trae venta de agregador. Desde que operación captura Rappi en Dodo IS, Dodo IS
 * es la fuente de esos días y las órdenes del portal solo sirven para cotejo; los días previos siguen sumando Rappi.
 */
export const diasConAgregador=(dias:readonly AgregadorDodo[])=>new Set(dias.filter(d=>Number(d.total)>0).map(d=>claveDia(d.sucursal_id,d.fecha)));
/** Las órdenes del portal de un día que Dodo IS ya cubre dejan de sumar (enDodo); las demás conservan su elección manual. */
export function aplicarFuenteDodo<T extends {sucursal_id:string;fecha:string;sumar:boolean}>(ordenes:readonly T[],cubiertos:ReadonlySet<string>):(T&{enDodo:boolean})[]{
 return ordenes.map(o=>cubiertos.has(claveDia(o.sucursal_id,o.fecha))?{...o,sumar:false,enDodo:true}:{...o,enDodo:false});
}
/** Pedido de agregador capturado en Dodo IS (tablas pedidos y pedido_productos). */
export type PedidoAgregadorDodo={dodo_id:string;sucursal_id:string;fecha:string;hora:string;total:number|string;total_sin_descuento:number|string;agregador:string|null;
 pedido_productos:{renglon:number;nombre:string;precio:number|string;precio_sin_descuento:number|string;dodo_id:number}[]};
/**
 * Pedidos de agregador de Dodo IS con la forma de una orden del portal (archivo «dodo-is», rappi_id «dodo:…»), para que la
 * página de Rappi muestre la venta de los días en que Dodo IS es la fuente. El importe es lo que capturó operación: lo que
 * paga el cliente, con el descuento del restaurante y el de Rappi ya aplicados en el menú de agregador.
 */
export function ordenesDesdeDodo(pedidos:readonly PedidoAgregadorDodo[]):RappiGuardada[]{
 return pedidos.map(p=>{
  const id=`dodo:${p.dodo_id}`,total=centavos(Number(p.total)),bruto=centavos(Math.max(Number(p.total_sin_descuento),total));
  return {rappi_id:id,tienda_id:"",fecha:p.fecha,hora:p.hora.slice(0,5),estado:"Finalizado",pago:`Dodo IS · ${p.agregador??"agregador"}`,bruto,descuento_restaurante:centavos(bruto-total),subtotal_restaurante:total,descuento_rappi:0,facturar:total,
   sucursal_id:p.sucursal_id,sumar:true,archivo:"dodo-is",registrado_en:"",
   rappi_lineas:[...p.pedido_productos].sort((a,b)=>a.renglon-b.renglon).map((x,i)=>({rappi_id:id,linea:i+1,nombre:x.nombre,opciones:"",cantidad:1,importe:centavos(Number(x.precio)),producto_id:-Number(x.dodo_id)}))};
 });
}
export const esDeDodo=(o:{archivo:string})=>o.archivo==="dodo-is";

/** Rappi Turbo: tienda propia del portal con la misma cocina que La Calma. Dodo IS la registra igual que la normal («Rappi»). */
export const TIENDA_TURBO="MX1930494033";
export const esTurbo=(o:{tienda_id:string})=>o.tienda_id===TIENDA_TURBO;
/**
 * Parte de Turbo por sucursal y día según el portal: subtotal de órdenes finalizadas de Turbo entre el de todas. Sirve
 * para repartir la venta de agregador de Dodo IS, que no distingue tiendas. Sin órdenes del portal ese día no hay entrada.
 */
export function fraccionTurbo(ordenes:readonly {sucursal_id:string;fecha:string;estado:string;tienda_id:string;subtotal_restaurante:number|string;archivo?:string}[]):Map<string,{fraccion:number;turbo:number;todas:number}>{
 const dias=new Map<string,{t:number;s:number;turbo:number;todas:number}>();
 for(const o of ordenes){if(o.estado!=="Finalizado"||o.archivo==="dodo-is")continue;const k=claveDia(o.sucursal_id,o.fecha),d=dias.get(k)??{t:0,s:0,turbo:0,todas:0};const m=Number(o.subtotal_restaurante);d.s+=m;d.todas++;if(esTurbo(o)){d.t+=m;d.turbo++;}dias.set(k,d);}
 return new Map([...dias].map(([k,d])=>[k,{fraccion:d.s>0?d.t/d.s:0,turbo:d.turbo,todas:d.todas}]));
}
export type DiaTienda={sucursal_id:string;fecha:string;pedidos:number;total:number;estimado:boolean};
/**
 * Venta Rappi por día separada en tienda normal y Turbo: las órdenes del portal que suman van por su tienda; la venta de
 * agregador de Dodo IS de un día se reparte con la proporción del portal de ese día (estimado). Los pedidos de Turbo de un
 * día de Dodo IS son los que el portal registró en Turbo, sin pasar del total de Dodo IS.
 */
export function rappiPorTienda(ordenes:readonly RappiGuardada[],agregador:readonly AgregadorDodo[]):{normal:DiaTienda[];turbo:DiaTienda[]}{
 const normal=new Map<string,DiaTienda>(),turbo=new Map<string,DiaTienda>();
 const sumar=(m:Map<string,DiaTienda>,s:string,f:string,pedidos:number,total:number,estimado:boolean)=>{const k=claveDia(s,f),d=m.get(k)??{sucursal_id:s,fecha:f,pedidos:0,total:0,estimado:false};d.pedidos+=pedidos;d.total=centavos(d.total+total);d.estimado||=estimado;m.set(k,d);};
 for(const o of ordenes)if(o.estado==="Finalizado"&&o.sumar&&!esDeDodo(o))sumar(esTurbo(o)?turbo:normal,o.sucursal_id,o.fecha,1,Number(o.subtotal_restaurante),false);
 const reparto=fraccionTurbo(ordenes);
 for(const a of agregador){const total=Number(a.total);if(!(total>0))continue;const r=reparto.get(claveDia(a.sucursal_id,a.fecha)),parte=centavos(total*(r?.fraccion??0)),pedidosTurbo=Math.min(Number(a.pedidos),r?.turbo??0);
  if(parte>0||pedidosTurbo>0)sumar(turbo,a.sucursal_id,a.fecha,pedidosTurbo,parte,true);
  sumar(normal,a.sucursal_id,a.fecha,Number(a.pedidos)-pedidosTurbo,centavos(total-parte),!!r&&r.fraccion>0);}
 const orden=(m:Map<string,DiaTienda>)=>[...m.values()].sort((a,b)=>a.fecha.localeCompare(b.fecha)||a.sucursal_id.localeCompare(b.sucursal_id));
 return {normal:orden(normal),turbo:orden(turbo)};
}
/** Días de una tienda Rappi como días de venta (todo en línea, IVA del 16 % incluido). */
export const diasDeTienda=(dias:readonly DiaTienda[]):VentaDia[]=>dias.map(d=>({sucursal_id:d.sucursal_id,fecha:d.fecha,pedidos:d.pedidos,total:d.total,efectivo:0,tarjeta:0,en_linea:d.total,iva:centavos(d.total*16/116),venta_m2:null}));
/**
 * Días de Dodo IS sin su venta de agregador: esa venta es de Rappi (operación captura Rappi en Dodo IS) y en el tablero
 * va en el canal Rappi. El cobro de agregador no cae en efectivo, tarjeta ni en línea, así que esos importes no cambian.
 */
export function quitarAgregador(dias:readonly (VentaDia & {ventas_dia_desglose?:readonly {tipo:string;pedidos:number|string;total:number|string}[]})[]):VentaDia[]{
 return dias.map(d=>{const a=d.ventas_dia_desglose?.find(x=>x.tipo==="agregador"),total=Number(a?.total??0);
  const dia:VentaDia={sucursal_id:d.sucursal_id,fecha:d.fecha,pedidos:d.pedidos,total:d.total,efectivo:d.efectivo,tarjeta:d.tarjeta,en_linea:d.en_linea,iva:d.iva,venta_m2:d.venta_m2};
  if(!(total>0))return dia;
  const antes=Number(d.total),despues=centavos(antes-total);
  return {...dia,pedidos:Math.max(0,Number(d.pedidos)-Number(a!.pedidos)),total:despues,iva:centavos(Number(d.iva)-total*16/116),venta_m2:d.venta_m2!==null&&antes>0?centavos(Number(d.venta_m2)*despues/antes):null};
 });
}
export type CotejoDia={sucursal_id:string;fecha:string;dodoPedidos:number;dodoTotal:number;rappiOrdenes:number;rappiTotal:number;diferencia:number};
/**
 * Cotejo por día: venta de agregador en Dodo IS contra órdenes finalizadas del portal, con IVA. Operación captura en Dodo IS
 * lo que paga el cliente (precios del menú de agregador con el descuento del restaurante y el de Rappi), así que se compara
 * contra «A facturar» del portal, no contra el subtotal restaurante.
 */
export function cotejoRappiDodo(ordenes:readonly {sucursal_id:string;fecha:string;estado:string;facturar:number|string}[],dodo:readonly AgregadorDodo[]):CotejoDia[]{
 const dias=new Map<string,CotejoDia>();
 const dia=(s:string,f:string)=>{const k=claveDia(s,f);let d=dias.get(k);if(!d){d={sucursal_id:s,fecha:f,dodoPedidos:0,dodoTotal:0,rappiOrdenes:0,rappiTotal:0,diferencia:0};dias.set(k,d);}return d;};
 for(const x of dodo){const d=dia(x.sucursal_id,x.fecha);d.dodoPedidos+=Number(x.pedidos);d.dodoTotal=centavos(d.dodoTotal+Number(x.total));}
 for(const o of ordenes)if(o.estado==="Finalizado"){const d=dia(o.sucursal_id,o.fecha);d.rappiOrdenes++;d.rappiTotal=centavos(d.rappiTotal+Number(o.facturar));}
 return [...dias.values()].map(d=>({...d,diferencia:centavos(d.dodoTotal-d.rappiTotal)})).sort((a,b)=>b.fecha.localeCompare(a.fecha)||a.sucursal_id.localeCompare(b.sucursal_id));
}
export function resumenPanelRappi(ordenes:readonly RappiGuardada[]) {
 const sumadas=ordenes.filter(o=>o.estado==='Finalizado'&&o.sumar);
 const total=centavos(sumadas.reduce((s,o)=>s+Number(o.subtotal_restaurante),0));
 const bruto=centavos(sumadas.reduce((s,o)=>s+Number(o.bruto),0));
 const dias=new Map<string,{fecha:string;total:number;ordenes:number}>();
 const productos=new Map<string,{nombre:string;cantidad:number;importe:number}>();
 for(const o of sumadas){const d=dias.get(o.fecha)??{fecha:o.fecha,total:0,ordenes:0};d.total=centavos(d.total+Number(o.subtotal_restaurante));d.ordenes++;dias.set(o.fecha,d);
  for(const p of o.rappi_lineas){const key=JSON.stringify([p.nombre,p.opciones]),r=productos.get(key)??{nombre:p.nombre+(p.opciones?` · ${p.opciones}`:''),cantidad:0,importe:0};r.cantidad+=Number(p.cantidad);r.importe=centavos(r.importe+Number(p.importe));productos.set(key,r);}
 }
 return {cantidad:sumadas.length,bruto,total,ticket:sumadas.length?centavos(total/sumadas.length):null,descuentoRestaurante:centavos(sumadas.reduce((s,o)=>s+Number(o.descuento_restaurante),0)),descuentoRappi:centavos(sumadas.reduce((s,o)=>s+Number(o.descuento_rappi),0)),dias:[...dias.values()].sort((a,b)=>a.fecha.localeCompare(b.fecha)),productos:[...productos.values()].sort((a,b)=>b.cantidad-a.cantidad||a.nombre.localeCompare(b.nombre)).slice(0,5),estados:(['Finalizado','Cancelado','Con reclamo'] as const).map(estado=>({estado,cantidad:ordenes.filter(o=>o.estado===estado).length})),enDodo:ordenes.filter(o=>o.estado==='Finalizado'&&!o.sumar).length};
}
const normal=(s:string)=>s.trim().normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ");
function tabla(hojas:readonly Hoja[],nombre:string,campos:readonly string[]) {
  const candidatas=hojas.filter(h=>h.nombre===nombre);
  if(candidatas.length!==1)throw Error(`Falta la hoja ${nombre} del Excel construido desde el historial.`);
  const filas=new Map<number,Map<string,string|number>>();
  for(const [ref,v] of candidatas[0].celdas){const m=/^([A-Z]+)(\d+)$/.exec(ref);if(!m)continue;const n=Number(m[2]);if(!filas.has(n))filas.set(n,new Map());filas.get(n)!.set(m[1],v);}
  const columnas=new Map([...(filas.get(1)??[])].map(([c,v])=>[String(v),c]));
  if(campos.some(c=>!columnas.has(c)))throw Error(`Revisa los encabezados de ${nombre}.`);
  return [...filas].filter(([n,r])=>n>1&&[...r.values()].some(v=>String(v).trim())).sort((a,b)=>a[0]-b[0]).map(([n,r])=>({n,valor:(c:string)=>String(r.get(columnas.get(c)!)??"").trim()}));
}
const importe=(s:string)=>{if(!/^\d+(\.\d{1,2})?$/.test(s)||Number(s)>=1e12)throw Error("Monto inválido: usa pesos, sin signos, con hasta dos decimales.");return Number(s);};
export function leerHistorialRappi(hojas:readonly Hoja[],hoy:string) {
  const ordenes:OrdenRappi[]=[],productos:ProductoRappi[]=[],ids=new Set<string>(),lineas=new Set<string>();
  for(const {n,valor:v} of tabla(hojas,"Ordenes",["ID orden","ID tienda","Fecha","Hora","Estado","Pago","Importe productos","Descuento restaurante","Subtotal restaurante","Descuento Rappi","Total a facturar"])){
    const id=v("ID orden"),fecha=v("Fecha"),hora=v("Hora"),estado=v("Estado"),tienda=v("ID tienda");
    if(!/^\d{5,20}$/.test(id)||ids.has(id)||!/^MX\d+$/.test(tienda)||!/^\d{4}-\d{2}-\d{2}$/.test(fecha)||!Number.isFinite(Date.parse(fecha))||new Date(fecha).toISOString().slice(0,10)!==fecha||fecha>hoy||!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)||!["Finalizado","Cancelado","Con reclamo"].includes(estado)||!v("Pago")||v("Pago").length>120)throw Error(`Revisa ID, fecha, hora y estado en Ordenes, fila ${n}.`);
    ids.add(id);const bruto=importe(v("Importe productos")),descuento_restaurante=importe(v("Descuento restaurante")),subtotal_restaurante=importe(v("Subtotal restaurante")),descuento_rappi=importe(v("Descuento Rappi")),facturar=importe(v("Total a facturar"));
    if(centavos(bruto-descuento_restaurante)!==subtotal_restaurante||centavos(subtotal_restaurante-descuento_rappi)!==facturar)throw Error(`Los descuentos no cuadran en la orden ${id}.`);
    ordenes.push({rappi_id:id,tienda_id:tienda,fecha,hora,estado:estado as OrdenRappi["estado"],pago:v("Pago"),bruto,descuento_restaurante,subtotal_restaurante,descuento_rappi,facturar});
  }
  if(!ordenes.length||ordenes.length>5000||new Set(ordenes.map(o=>o.tienda_id)).size!==1)throw Error("Importa de 1 a 5000 órdenes de una sola tienda de Rappi.");
  for(const {n,valor:v} of tabla(hojas,"Productos",["ID orden","Renglon","Producto","Opciones","Cantidad","Importe renglon"])){
    const rappi_id=v("ID orden"),linea=Number(v("Renglon")),cantidad=Number(v("Cantidad")),nombre=v("Producto"),opciones=v("Opciones"),k=`${rappi_id}|${linea}`;
    if(!ids.has(rappi_id)||!Number.isSafeInteger(linea)||linea<1||lineas.has(k)||!Number.isSafeInteger(cantidad)||cantidad<1||cantidad>10000||!nombre||nombre.length>500||opciones.length>1000)throw Error(`Revisa Productos, fila ${n}.`);
    lineas.add(k);productos.push({rappi_id,linea,nombre,opciones,cantidad,importe:importe(v("Importe renglon")),clave:createHash("sha256").update(JSON.stringify([normal(nombre),normal(opciones)])).digest("hex")});
  }
  if(productos.length>50000||productos.reduce((n,p)=>n+p.cantidad,0)>100000)throw Error("Exporta un periodo más corto.");
  for(const o of ordenes){const filas=productos.filter(p=>p.rappi_id===o.rappi_id);if(!filas.length||filas.length>200||centavos(filas.reduce((n,p)=>n+p.importe,0))!==o.bruto)throw Error(`Los productos no cuadran con la orden ${o.rappi_id}, o exceden 200 renglones.`);}
  return {ordenes,productos};
}
const CAMPOS_ORDEN=[["ID orden","rappi_id"],["ID tienda","tienda_id"],["Fecha","fecha"],["Hora","hora"],["Estado","estado"],["Pago","pago"],["Importe productos","bruto"],["Descuento restaurante","descuento_restaurante"],["Subtotal restaurante","subtotal_restaurante"],["Descuento Rappi","descuento_rappi"],["Total a facturar","facturar"]] as const;
const CAMPOS_PRODUCTO=[["ID orden","rappi_id"],["Renglon","linea"],["Producto","nombre"],["Opciones","opciones"],["Cantidad","cantidad"],["Importe renglon","importe"]] as const;
function hojaDesde(nombre:string,campos:readonly (readonly [string,string])[],filas:unknown):Hoja{
  if(!Array.isArray(filas)||filas.length>50000)throw Error(`${nombre} debe ser una lista.`);
  const celdas=new Map<string,string|number>();
  campos.forEach(([titulo],j)=>celdas.set(`${String.fromCharCode(65+j)}1`,titulo));
  filas.forEach((f,i)=>{if(!f||typeof f!=="object")throw Error(`${nombre}: renglón ${i+1} inválido.`);campos.forEach(([,clave],j)=>{const v=(f as Record<string,unknown>)[clave];if(typeof v==="string"||typeof v==="number")celdas.set(`${String.fromCharCode(65+j)}${i+2}`,v);});});
  return {nombre,celdas};
}
/** Misma validación que el Excel, para órdenes enviadas como JSON por el extractor del portal. */
export function leerJsonRappi(datos:{ordenes?:unknown;productos?:unknown},hoy:string){
  return leerHistorialRappi([hojaDesde("Ordenes",CAMPOS_ORDEN,datos.ordenes),hojaDesde("Productos",CAMPOS_PRODUCTO,datos.productos)],hoy);
}
/** Subtotal restaurante es la base seleccionada; el descuento financiado por Rappi se conserva por separado. */
export function ventasRappi(ordenes:readonly RappiGuardada[],catalogo:readonly CatalogoRappi[]) {
  const dias=new Map<string,VentaDia>(),productos:VentaProducto[]=[],pedidos:(Pedido & {sucursal_id:string})[]=[],lineas:LineaPedido[]=[];
  const sku=new Map(catalogo.map(c=>[Number(c.id),c]));
  for(const o of ordenes.filter(o=>o.sumar&&o.estado==="Finalizado")){
    const total=Number(o.subtotal_restaurante),iva=centavos(total*16/116),k=`${o.sucursal_id}|${o.fecha}`;
    const d=dias.get(k)??{sucursal_id:o.sucursal_id,fecha:o.fecha,pedidos:0,total:0,efectivo:0,tarjeta:0,en_linea:0,iva:0,venta_m2:null};
    d.pedidos++;d.total=centavos(d.total+total);d.en_linea=d.total;d.iva=centavos(d.iva+iva);dias.set(k,d);
    const id=`rappi:${o.rappi_id}`;
    pedidos.push({dodo_id:id,sucursal_id:o.sucursal_id,fecha:o.fecha,hora:o.hora.slice(0,5),pago:"en_linea",tipo:"entrega",origen:"otro",para_llevar:false,estado:"entregado",total,total_sin_descuento:Number(o.bruto),agregador:"Rappi",inicio_coccion:null,listo:null,entregado:null});
    let asignado=0;
    o.rappi_lineas.forEach((p,i)=>{const importe=i===o.rappi_lineas.length-1?centavos(total-asignado):Math.min(centavos(total-asignado),centavos(Number(o.bruto)?total*Number(p.importe)/Number(o.bruto):0));asignado=centavos(asignado+importe);
      const c=sku.get(Number(p.producto_id)),nombre=`${p.nombre}${p.opciones?` · ${p.opciones}`:""}`;
      const piezas=c?.piezas??(c?.dodo_id!=null?[{dodo_id:c.dodo_id,cantidad:1,nombre}]:[]);
      // Una sola pieza: el renglón toma ese producto. Varias (pizza + extras o combo): cada pieza suma su costo y el
      // importe queda en la primera, para que la venta del canal no cambie.
      if(piezas.length===1&&piezas[0].cantidad===1)productos.push({sucursal_id:o.sucursal_id,fecha:o.fecha,dodo_id:piezas[0].dodo_id,nombre,cantidad:Number(p.cantidad),importe,importe_sin_descuento:Number(p.importe)});
      else if(piezas.length)piezas.forEach((x,k)=>productos.push({sucursal_id:o.sucursal_id,fecha:o.fecha,dodo_id:x.dodo_id,nombre:x.nombre,cantidad:Number(p.cantidad)*x.cantidad,importe:k?0:importe,importe_sin_descuento:k?0:Number(p.importe)}));
      else productos.push({sucursal_id:o.sucursal_id,fecha:o.fecha,dodo_id:-Number(p.producto_id),nombre,cantidad:Number(p.cantidad),importe,importe_sin_descuento:Number(p.importe)});
      let piezasAsignadas=0;
      for(let j=0;j<Number(p.cantidad);j++){const precio=j===Number(p.cantidad)-1?centavos(importe-piezasAsignadas):Math.min(centavos(importe-piezasAsignadas),centavos(importe/Number(p.cantidad)));piezasAsignadas=centavos(piezasAsignadas+precio);lineas.push({pedido_id:id,nombre,precio,combo:null});}
    });
  }
  return {dias:[...dias.values()],productos,pedidos,lineas};
}
type DiaDesglose=VentaDia & {ventas_dia_desglose:{tipo:TipoDesglose;pedidos:number;total:number}[]};
export function combinarDiasRappi(dodo:readonly DiaDesglose[],rappi:readonly VentaDia[]):DiaDesglose[]{
  const dias=new Map(dodo.map(d=>[`${d.sucursal_id}|${d.fecha}`,{...d,ventas_dia_desglose:d.ventas_dia_desglose.map(x=>({...x}))}]));
  for(const r of rappi){const k=`${r.sucursal_id}|${r.fecha}`,d=dias.get(k);if(!d){dias.set(k,{...r,ventas_dia_desglose:[{tipo:"entrega",pedidos:r.pedidos,total:r.total},{tipo:"agregador",pedidos:r.pedidos,total:r.total}]});continue;}
    const total=Number(d.total);d.total=centavos(total+r.total);d.pedidos+=r.pedidos;d.en_linea=centavos(Number(d.en_linea)+r.en_linea);d.iva=centavos(Number(d.iva)+r.iva);d.venta_m2=d.venta_m2!==null&&total>0?centavos(d.venta_m2*d.total/total):null;
    for(const tipo of ["entrega","agregador"] as const){const x=d.ventas_dia_desglose.find(x=>x.tipo===tipo);if(x){x.pedidos+=r.pedidos;x.total=centavos(Number(x.total)+r.total);}else d.ventas_dia_desglose.push({tipo,pedidos:r.pedidos,total:r.total});}
  }
  return [...dias.values()];
}
