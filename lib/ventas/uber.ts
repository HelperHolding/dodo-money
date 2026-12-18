import {createHash} from "node:crypto";
import type {VentaDia} from "./calculos";
import type {TipoDesglose} from "./extraer";

/**
 * Ventas de Uber Eats leídas del portal Uber Eats Manager por el extractor (scripts/uber). La venta es el subtotal del
 * portal (precio de menú con IVA, antes de la promoción que paga el restaurante); promoción, comisión, cargo por oferta,
 * ajuste de marketing, retenciones y neto quedan aparte. Lo capturado en Dodo IS como call center no se sincroniza
 * (lib/dodois/ventas.ts, esCallCenter), así que no hay doble conteo.
 */
export type EstadoUber="Finalizado"|"Cancelado";
export type OrdenUber={uber_id:string;pedido:string;fecha:string;hora:string;estado:EstadoUber;subtotal:number;promo_restaurante:number;comision:number;cargo_oferta:number;
  ajuste_marketing:number;retencion_iva:number;retencion_isr:number;otros:number;neto:number;conceptos:Record<string,number>};
export type ProductoUber={uber_id:string;linea:number;nombre:string;opciones:string;cantidad:number;importe:number;clave:string};
export type TiendaUber={id:string;nombre:string};
export type LineaUber=Omit<ProductoUber,"clave">&{producto_id:number};
export type UberGuardada=OrdenUber&{tienda_id:string;sucursal_id:string;sumar:boolean;archivo:string;registrado_en:string;uber_lineas:LineaUber[]};

/** Los envíos del extractor se guardan con este archivo. */
export const PREFIJO_UBER="portal-uber-";
export const archivoUber=(desde:string,hasta:string)=>`${PREFIJO_UBER}${desde}_${hasta}.json`;
/** Campos de montos de un pedido, en el orden de la fórmula subtotal − … + otros = neto. */
export const MONTOS_UBER=["subtotal","promo_restaurante","comision","cargo_oferta","ajuste_marketing","retencion_iva","retencion_isr","otros","neto"] as const;

const centavos=(n:number)=>Math.round(n*100)/100;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const normal=(s:string)=>s.trim().normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ");
/** Clave del producto: nombre y opciones sin acentos ni mayúsculas (la misma regla que Rappi). */
export const claveProductoUber=(nombre:string,opciones:string)=>createHash("sha256").update(JSON.stringify([normal(nombre),normal(opciones)])).digest("hex");
const neto=(o:Pick<OrdenUber,(typeof MONTOS_UBER)[number]>)=>centavos(o.subtotal-o.promo_restaurante-o.comision-o.cargo_oferta+o.ajuste_marketing-o.retencion_iva-o.retencion_isr+o.otros);
const fechaValida=(f:string)=>/^\d{4}-\d{2}-\d{2}$/.test(f)&&Number.isFinite(Date.parse(f))&&new Date(f).toISOString().slice(0,10)===f;
function monto(v:unknown,campo:string,id:string,{signo=false}={}){
  if(typeof v!=="number"||!Number.isFinite(v)||Math.abs(v)>=1e12||centavos(v)!==v||(!signo&&v<0))throw Error(`Pedido ${id}: ${campo} inválido.`);
  return v;
}

/**
 * Valida lo que manda el extractor: {tienda:{id,nombre}, ordenes, productos}. Un pedido finalizado trae productos que
 * suman su subtotal; uno cancelado puede llegar sin productos. Los montos cuadran con el neto al centavo.
 */
export function leerJsonUber(datos:{tienda?:unknown;ordenes?:unknown;productos?:unknown},hoy:string):{tienda:TiendaUber;ordenes:OrdenUber[];productos:ProductoUber[]}{
  const t=datos.tienda as {id?:unknown;nombre?:unknown}|null|undefined;
  if(!t||typeof t!=="object"||typeof t.id!=="string"||!UUID.test(t.id)||typeof t.nombre!=="string"||!t.nombre.trim()||t.nombre.length>200)throw Error("Falta la tienda de Uber Eats (id y nombre).");
  if(!Array.isArray(datos.ordenes)||!datos.ordenes.length||datos.ordenes.length>5000)throw Error("Envía de 1 a 5000 pedidos.");
  if(!Array.isArray(datos.productos)||datos.productos.length>50000)throw Error("productos debe ser una lista.");
  const ordenes:OrdenUber[]=[],ids=new Set<string>();
  for(const [i,crudo] of datos.ordenes.entries()){
    const o=(crudo??{}) as Record<string,unknown>,id=typeof o.uber_id==="string"?o.uber_id:"";
    if(!UUID.test(id)||ids.has(id))throw Error(`Pedido ${i+1}: uber_id inválido o repetido.`);
    const pedido=String(o.pedido??""),fecha=String(o.fecha??""),hora=String(o.hora??""),estado=o.estado;
    if(!/^[0-9A-Za-z]{3,20}$/.test(pedido)||!fechaValida(fecha)||fecha>hoy||!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)||(estado!=="Finalizado"&&estado!=="Cancelado"))throw Error(`Pedido ${pedido||i+1}: revisa folio, fecha, hora y estado.`);
    const conceptos=o.conceptos;
    if(!conceptos||typeof conceptos!=="object"||Array.isArray(conceptos)||Object.values(conceptos).some(v=>typeof v!=="number"||!Number.isFinite(v)))throw Error(`Pedido ${pedido}: conceptos inválidos.`);
    const m=Object.fromEntries(MONTOS_UBER.map(c=>[c,monto(o[c],c,pedido,{signo:c==="ajuste_marketing"||c==="otros"||c==="neto"})])) as Record<(typeof MONTOS_UBER)[number],number>;
    if(neto(m)!==m.neto)throw Error(`Pedido ${pedido}: los montos no cuadran con el neto.`);
    ids.add(id);ordenes.push({uber_id:id,pedido,fecha,hora,estado,...m,conceptos:conceptos as Record<string,number>});
  }
  const productos:ProductoUber[]=[],lineas=new Set<string>();
  for(const [i,crudo] of datos.productos.entries()){
    const p=(crudo??{}) as Record<string,unknown>,uber_id=String(p.uber_id??""),linea=Number(p.linea),cantidad=Number(p.cantidad),nombre=String(p.nombre??"").trim(),opciones=String(p.opciones??"").trim(),k=`${uber_id}|${linea}`;
    if(!ids.has(uber_id)||!Number.isSafeInteger(linea)||linea<1||lineas.has(k)||!Number.isSafeInteger(cantidad)||cantidad<1||cantidad>10000||!nombre||nombre.length>500||opciones.length>1000)throw Error(`Revisa el producto ${i+1}.`);
    lineas.add(k);productos.push({uber_id,linea,nombre,opciones,cantidad,importe:monto(p.importe,"importe",uber_id),clave:claveProductoUber(nombre,opciones)});
  }
  for(const o of ordenes){
    const filas=productos.filter(p=>p.uber_id===o.uber_id);
    if(filas.length>200)throw Error(`El pedido ${o.pedido} excede 200 renglones.`);
    if((o.estado==="Finalizado"||filas.length)&&centavos(filas.reduce((n,p)=>n+p.importe,0))!==o.subtotal)throw Error(`Los productos no cuadran con el pedido ${o.pedido}.`);
  }
  return {tienda:{id:t.id,nombre:t.nombre.trim()},ordenes,productos};
}

/** Pedidos que cuentan como venta: finalizados y sin excluir a mano. */
export const sumanUber=<T extends {estado:string;sumar:boolean}>(ordenes:readonly T[])=>ordenes.filter(o=>o.estado==="Finalizado"&&o.sumar);

/**
 * Venta de Uber Eats por sucursal y día como días de venta: subtotal con IVA del 16 % incluido, cobrado en línea por Uber.
 * En el P&L el cobro no va a «en línea»: no pasa por dLocal ni NetPay (ver app/finanzas/datos.ts).
 */
export function diasUber(ordenes:readonly {sucursal_id:string;fecha:string;estado:string;sumar:boolean;subtotal:number|string}[]):VentaDia[]{
  const dias=new Map<string,VentaDia>();
  for(const o of sumanUber(ordenes)){
    const k=`${o.sucursal_id}|${o.fecha}`,total=Number(o.subtotal),d=dias.get(k)??{sucursal_id:o.sucursal_id,fecha:o.fecha,pedidos:0,total:0,efectivo:0,tarjeta:0,en_linea:0,iva:0,venta_m2:null};
    d.pedidos++;d.total=centavos(d.total+total);d.en_linea=d.total;d.iva=centavos(d.total*16/116);dias.set(k,d);
  }
  return [...dias.values()].sort((a,b)=>a.fecha.localeCompare(b.fecha)||a.sucursal_id.localeCompare(b.sucursal_id));
}

export type ResumenUber={pedidos:number;cancelados:number;subtotal:number;promo:number;comision:number;cargoOferta:number;ajusteMarketing:number;retencionIva:number;retencionIsr:number;otros:number;neto:number;
  ticket:number|null;excluidos:number};
/** Indicadores de los pedidos que suman (los cancelados y excluidos solo se cuentan). */
export function resumenUber(ordenes:readonly UberGuardada[]):ResumenUber{
  const v=sumanUber(ordenes),s=(c:(typeof MONTOS_UBER)[number])=>centavos(v.reduce((t,o)=>t+Number(o[c]),0));
  const subtotal=s("subtotal");
  return {pedidos:v.length,cancelados:ordenes.filter(o=>o.estado==="Cancelado").length,excluidos:ordenes.filter(o=>o.estado==="Finalizado"&&!o.sumar).length,subtotal,
    promo:s("promo_restaurante"),comision:s("comision"),cargoOferta:s("cargo_oferta"),ajusteMarketing:s("ajuste_marketing"),retencionIva:s("retencion_iva"),retencionIsr:s("retencion_isr"),
    otros:s("otros"),neto:s("neto"),ticket:v.length?centavos(subtotal/v.length):null};
}

type DiaDesglose=VentaDia&{ventas_dia_desglose:{tipo:TipoDesglose;pedidos:number;total:number}[]};
/**
 * Suma los días de Uber Eats a los de Dodo IS (y Rappi) para los totales del tablero y el calendario. Va al desglose
 * «entrega», no a «agregador»: «agregador» es la venta de Rappi capturada en Dodo IS y de ahí sale la comisión de Rappi.
 */
export function combinarDiasUber<D extends DiaDesglose>(dias:readonly D[],uber:readonly VentaDia[]):D[]{
  const m=new Map(dias.map(d=>[`${d.sucursal_id}|${d.fecha}`,{...d,ventas_dia_desglose:d.ventas_dia_desglose.map(x=>({...x}))} as D]));
  for(const u of uber){
    const k=`${u.sucursal_id}|${u.fecha}`,d=m.get(k);
    if(!d){m.set(k,{...u,ventas_dia_desglose:[{tipo:"entrega",pedidos:u.pedidos,total:u.total}]} as unknown as D);continue;}
    const antes=Number(d.total);d.total=centavos(antes+u.total);d.pedidos+=u.pedidos;d.en_linea=centavos(Number(d.en_linea)+u.en_linea);d.iva=centavos(Number(d.iva)+u.iva);
    d.venta_m2=d.venta_m2!==null&&antes>0?centavos(d.venta_m2*d.total/antes):null;
    const x=d.ventas_dia_desglose.find(x=>x.tipo==="entrega");
    if(x){x.pedidos+=u.pedidos;x.total=centavos(Number(x.total)+u.total);}else d.ventas_dia_desglose.push({tipo:"entrega",pedidos:u.pedidos,total:u.total});
  }
  return [...m.values()];
}

/** Productos más vendidos (unidades e importe con IVA) de los pedidos que suman. */
export function productosUber(ordenes:readonly UberGuardada[]){
  const m=new Map<string,{nombre:string;cantidad:number;importe:number}>();
  for(const o of sumanUber(ordenes))for(const p of o.uber_lineas){
    const k=JSON.stringify([normal(p.nombre),normal(p.opciones)]),r=m.get(k)??{nombre:p.nombre+(p.opciones?` · ${p.opciones}`:""),cantidad:0,importe:0};
    r.cantidad+=Number(p.cantidad);r.importe=centavos(r.importe+Number(p.importe));m.set(k,r);
  }
  return [...m.values()].sort((a,b)=>b.cantidad-a.cantidad||b.importe-a.importe||a.nombre.localeCompare(b.nombre));
}

/**
 * Lo que Uber Eats deja en el P&L de una sucursal: comisión (marketplace + cargo por oferta − ajuste de marketing) y la
 * promoción que paga el restaurante. Las retenciones de IVA e ISR son impuestos acreditables, no gasto.
 */
export function gastosUberPL(ordenes:readonly UberGuardada[]){
  const r=resumenUber(ordenes);
  return {comision:centavos(r.comision+r.cargoOferta-r.ajusteMarketing),promo:r.promo,otros:centavos(0-r.otros)||0};
}
