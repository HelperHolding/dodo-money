import type {RappiGuardada} from "./rappi";
import type {UberGuardada} from "./uber";
import type {Pedido} from "./pedidos";

/**
 * Lo común de los agregadores leídos de su portal (Rappi y Uber Eats), para mostrarlos con el mismo tablero: un pedido
 * con su venta (lo que suma a Ventas), su detalle y sus importes como los enseña cada portal. Copiado de la pestaña Rappi
 * del portal de The Coffee (vistas «Hoy en vivo», «Semanas» y «Portal»), con las cifras de Dodo MX.
 */
export type EstadoAgregador="Finalizado"|"Cancelado"|"Con reclamo";
export type LineaAgregador={linea:number;cantidad:number;nombre:string;opciones:string;importe:number};
export type ImporteAgregador={etiqueta:string;valor:number;signo?:"-"|"+";total?:boolean};
export type PedidoAgregador={
  id:string;folio:string;sucursal_id:string;fecha:string;hora:string;estado:EstadoAgregador;
  /** Finalizado y con fuente del portal: suma a la venta. */
  suma:boolean;
  /** Finalizado pero excluido porque ya está en Dodo IS. */
  enDodo:boolean;
  /** Tienda del agregador (Rappi normal o Turbo); null cuando el agregador tiene una sola. */
  tienda:string|null;
  pago:string|null;
  /** Lo que suma a Ventas: Rappi = subtotal restaurante; Uber Eats = subtotal. */
  venta:number;
  /** Precio de los productos antes de descuentos. */
  bruto:number;
  lineas:LineaAgregador[];
  importes:ImporteAgregador[];
  registrado_en:string;
  /** Archivo o lectura de la que vino (el extractor guarda «portal-…-desde_hasta.json»). */
  archivo:string;
  /** Pedido capturado en Dodo IS (agregador), no leído del portal. */
  deDodo:boolean;
};

const c=(n:number)=>Math.round(n*100)/100;
export const TIENDA_RAPPI_TURBO="MX1930494033";

export function desdeRappi(o:RappiGuardada):PedidoAgregador{
  const deDodo=o.archivo==="dodo-is";
  return {id:o.rappi_id,folio:deDodo?"Dodo IS":o.rappi_id,sucursal_id:o.sucursal_id,fecha:o.fecha,hora:o.hora.slice(0,5),estado:o.estado,
    suma:o.estado==="Finalizado"&&o.sumar,enDodo:o.estado==="Finalizado"&&!o.sumar,tienda:deDodo?null:o.tienda_id===TIENDA_RAPPI_TURBO?"Turbo":"Normal",
    pago:o.pago||null,venta:Number(o.subtotal_restaurante),bruto:Number(o.bruto),deDodo,registrado_en:o.registrado_en,archivo:o.archivo,
    lineas:o.rappi_lineas.map(p=>({linea:p.linea,cantidad:Number(p.cantidad),nombre:p.nombre,opciones:p.opciones,importe:Number(p.importe)})),
    importes:[
      {etiqueta:"Productos",valor:Number(o.bruto)},
      {etiqueta:"Descuento restaurante",valor:Number(o.descuento_restaurante),signo:"-"},
      {etiqueta:"Subtotal restaurante",valor:Number(o.subtotal_restaurante),total:true},
      {etiqueta:"Descuento Rappi",valor:Number(o.descuento_rappi),signo:"-"},
      {etiqueta:"A facturar",valor:Number(o.facturar)},
    ]};
}

export function desdeUber(o:UberGuardada):PedidoAgregador{
  const comisiones=c(Number(o.comision)+Number(o.cargo_oferta)-Number(o.ajuste_marketing)),retenciones=c(Number(o.retencion_iva)+Number(o.retencion_isr));
  return {id:o.uber_id,folio:o.pedido,sucursal_id:o.sucursal_id,fecha:o.fecha,hora:o.hora.slice(0,5),estado:o.estado,
    suma:o.estado==="Finalizado"&&o.sumar,enDodo:o.estado==="Finalizado"&&!o.sumar,tienda:null,pago:null,
    venta:Number(o.subtotal),bruto:Number(o.subtotal),deDodo:false,registrado_en:o.registrado_en,archivo:o.archivo,
    lineas:o.uber_lineas.map(p=>({linea:p.linea,cantidad:Number(p.cantidad),nombre:p.nombre,opciones:p.opciones,importe:Number(p.importe)})),
    importes:[
      {etiqueta:"Subtotal",valor:Number(o.subtotal),total:true},
      {etiqueta:"Promoción restaurante",valor:Number(o.promo_restaurante),signo:"-"},
      {etiqueta:"Comisiones netas",valor:comisiones,signo:"-"},
      {etiqueta:"Retenciones",valor:retenciones,signo:"-"},
      ...(Number(o.otros)!==0?[{etiqueta:"Otros",valor:Number(o.otros)}]:[]),
      {etiqueta:"Neto",valor:Number(o.neto),total:true},
    ]};
}

/** Pedido en la forma de Ventas, para el mapa de calor por día y hora. */
export const comoPedido=(p:PedidoAgregador):Pedido=>({dodo_id:p.id,fecha:p.fecha,hora:p.hora,pago:"en_linea",tipo:"entrega",origen:"otro",para_llevar:false,
  estado:"entregado",total:p.venta,total_sin_descuento:p.bruto,agregador:"agregador",inicio_coccion:null,listo:null,entregado:null});

export type ResumenAgregador={pedidos:number;venta:number;bruto:number;ticket:number|null;cancelados:number;canceladosVenta:number;reclamos:number;reclamosVenta:number;enDodo:number;
  dias:{fecha:string;total:number;ordenes:number}[];horas:Map<number,{total:number;ordenes:number}>;ultimo:{fecha:string;hora:string}|null};

/** Cifras del periodo: solo los pedidos que suman; cancelados, con reclamo y los que ya están en Dodo IS solo se cuentan. */
export function resumenAgregador(pedidos:readonly PedidoAgregador[]):ResumenAgregador{
  const s=pedidos.filter(p=>p.suma),venta=c(s.reduce((n,p)=>n+p.venta,0));
  const dias=new Map<string,{fecha:string;total:number;ordenes:number}>(),horas=new Map<number,{total:number;ordenes:number}>();
  for(const p of s){
    const d=dias.get(p.fecha)??{fecha:p.fecha,total:0,ordenes:0};d.total=c(d.total+p.venta);d.ordenes++;dias.set(p.fecha,d);
    const h=Number(p.hora.slice(0,2)),x=horas.get(h)??{total:0,ordenes:0};x.total=c(x.total+p.venta);x.ordenes++;horas.set(h,x);
  }
  const de=(e:EstadoAgregador)=>pedidos.filter(p=>p.estado===e);
  const ultimo=s.reduce<{fecha:string;hora:string}|null>((u,p)=>!u||`${p.fecha} ${p.hora}`>`${u.fecha} ${u.hora}`?{fecha:p.fecha,hora:p.hora}:u,null);
  return {pedidos:s.length,venta,bruto:c(s.reduce((n,p)=>n+p.bruto,0)),ticket:s.length?c(venta/s.length):null,
    cancelados:de("Cancelado").length,canceladosVenta:c(de("Cancelado").reduce((n,p)=>n+p.venta,0)),
    reclamos:de("Con reclamo").length,reclamosVenta:c(de("Con reclamo").reduce((n,p)=>n+p.venta,0)),
    enDodo:pedidos.filter(p=>p.enDodo).length,dias:[...dias.values()].sort((a,b)=>a.fecha.localeCompare(b.fecha)),horas,ultimo};
}

const normal=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/\s+/g," ");
/** Opciones de un renglón tal como las guarda el extractor: «Grande · Orilla rellena». */
export const opcionesDe=(s:string)=>s.split(" · ").map(x=>x.trim()).filter(Boolean);

export type ProductoAgregador={clave:string;nombre:string;unidades:number;venta:number;pedidos:number;porTienda:Record<string,number>;opciones:{nombre:string;veces:number}[]};
/**
 * Productos de los pedidos que suman, agrupados por nombre (sin acentos ni mayúsculas), con las opciones que eligieron
 * los clientes y cuántas veces (cantidad del renglón por cada opción), como «Productos» en el portal de The Coffee.
 */
export function productosAgregador(pedidos:readonly PedidoAgregador[]):ProductoAgregador[]{
  const m=new Map<string,ProductoAgregador&{_p:Set<string>;_o:Map<string,{nombre:string;veces:number}>}>();
  for(const p of pedidos)if(p.suma)for(const l of p.lineas){
    const clave=normal(l.nombre),e=m.get(clave)??{clave,nombre:l.nombre.trim().replace(/\s+/g," "),unidades:0,venta:0,pedidos:0,porTienda:{} as Record<string,number>,opciones:[],_p:new Set<string>(),_o:new Map()};
    e.unidades+=l.cantidad;e.venta=c(e.venta+l.importe);e._p.add(p.id);
    if(p.tienda)e.porTienda[p.tienda]=(e.porTienda[p.tienda]??0)+l.cantidad;
    for(const o of opcionesDe(l.opciones)){const k=normal(o),x=e._o.get(k)??{nombre:o,veces:0};x.veces+=l.cantidad;e._o.set(k,x);}
    m.set(clave,e);
  }
  return [...m.values()].map(({_p,_o,...e})=>({...e,pedidos:_p.size,opciones:[..._o.values()].sort((a,b)=>b.veces-a.veces||a.nombre.localeCompare(b.nombre,"es"))}))
    .sort((a,b)=>b.venta-a.venta||b.unidades-a.unidades||a.nombre.localeCompare(b.nombre,"es"));
}

/** Busca por número de pedido, producto u opción, sin acentos; cada palabra debe aparecer. */
export function filtrarPedidos<T extends Pick<PedidoAgregador,"folio"|"id"|"tienda"|"lineas">>(pedidos:readonly T[],{q="",tienda=""}:{q?:string;tienda?:string}):T[]{
  const palabras=normal(q).split(" ").filter(Boolean);
  return pedidos.filter(p=>(!tienda||p.tienda===tienda)&&(!palabras.length||(()=>{
    const texto=normal([p.folio,p.id,...p.lineas.flatMap(l=>[l.nombre,l.opciones])].join(" "));
    return palabras.every(w=>texto.includes(w));
  })()));
}

const dia=(f:string)=>Date.parse(`${f}T12:00:00Z`);
const iso=(t:number)=>new Date(t).toISOString().slice(0,10);
export type SemanaAgregador={desde:string;hasta:string;venta:number;pedidos:number;ticket:number|null;cambio:number|null};
/**
 * Semanas completas (lunes a domingo) antes de la semana de `hoy`, de la más antigua a la más reciente, con la venta y los
 * pedidos de cada día. Solo se cuentan desde la primera semana que ya tenía pedidos del portal: antes no llegaban.
 */
export function semanasAgregador(diario:{venta:Record<string,number>;ordenes:Record<string,number>},hoy:string,cuantas=12):SemanaAgregador[]{
  const lunesHoy=dia(hoy)-((new Date(dia(hoy)).getUTCDay()+6)%7)*86400000;
  const primero=Object.keys(diario.venta).filter(f=>diario.venta[f]>0).sort()[0];
  const lista:SemanaAgregador[]=[];
  for(let k=cuantas;k>=1;k--){
    const desde=iso(lunesHoy-k*7*86400000),hasta=iso(lunesHoy-k*7*86400000+6*86400000);
    if(!primero||hasta<primero)continue;
    let venta=0,pedidos=0;
    for(let t=dia(desde);t<=dia(hasta);t+=86400000){const f=iso(t);venta=c(venta+(diario.venta[f]??0));pedidos+=diario.ordenes[f]??0;}
    const antes=lista.at(-1);
    lista.push({desde,hasta,venta,pedidos,ticket:pedidos?c(venta/pedidos):null,cambio:antes&&antes.venta>0?(venta-antes.venta)/antes.venta:null});
  }
  return lista;
}

/** Hora de la última lectura del portal: el registro más reciente de un pedido leído del portal (no de Dodo IS). */
export const ultimaLectura=(pedidos:readonly Pick<PedidoAgregador,"registrado_en"|"deDodo">[])=>
  pedidos.reduce<string|null>((u,p)=>!p.deDodo&&p.registrado_en&&(!u||p.registrado_en>u)?p.registrado_en:u,null);

/** «hace 12 min», «hace 3 h», «hace 2 días». */
export function hace(segundos:number){
  if(segundos<90)return "hace un momento";
  const m=Math.round(segundos/60);if(m<60)return `hace ${m} min`;
  const h=Math.round(m/60);if(h<48)return `hace ${h} h`;
  return `hace ${Math.round(h/24)} días`;
}
