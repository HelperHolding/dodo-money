// @ts-expect-error Node strip-types requiere extensión explícita.
import {desdeRappi,desdeUber,type PedidoAgregador} from "./agregador.ts";
import type {DiaTienda,RappiGuardada} from "./rappi";
import type {UberGuardada} from "./uber";

/**
 * Ventas → Delivery: Rappi, Rappi Turbo y Uber Eats juntos, con filtro de agregador. Cada pedido lleva su agregador; la
 * venta por día separa Rappi normal y Turbo como el tablero de Ventas (en días capturados en Dodo IS, Turbo se estima
 * con la proporción del portal de ese día).
 */
export type ClaveAgregador="rappi"|"turbo"|"uber";
export type FiltroAgregador="todos"|ClaveAgregador;
export const AGREGADORES:readonly {clave:ClaveAgregador;nombre:string;serie:1|2|3}[]=[
  {clave:"rappi",nombre:"Rappi",serie:1},{clave:"turbo",nombre:"Rappi Turbo",serie:2},{clave:"uber",nombre:"Uber Eats",serie:3},
];
export const nombreAgregador=(f:FiltroAgregador)=>f==="todos"?"Delivery":AGREGADORES.find(a=>a.clave===f)!.nombre;
export const filtroAgregador=(v:string|undefined):FiltroAgregador=>v==="rappi"||v==="turbo"||v==="uber"?v:"todos";

export type PedidoDelivery=PedidoAgregador&{agregador:ClaveAgregador};
/** Orden de Rappi (del portal o capturada en Dodo IS): Turbo si vino de la tienda Turbo del portal. */
export const deRappi=(o:RappiGuardada):PedidoDelivery=>{const p=desdeRappi(o);return {...p,agregador:p.tienda==="Turbo"?"turbo":"rappi"};};
export const deUber=(o:UberGuardada):PedidoDelivery=>({...desdeUber(o),agregador:"uber"});
export const filtrarAgregador=<T extends {agregador:ClaveAgregador}>(pedidos:readonly T[],f:FiltroAgregador):T[]=>f==="todos"?[...pedidos]:pedidos.filter(p=>p.agregador===f);

const c=(n:number)=>Math.round(n*100)/100;
export type Partes={rappi:number;turbo:number;uber:number};
export type DiaDelivery={fecha:string;venta:Partes;pedidos:Partes};
const ceros=():Partes=>({rappi:0,turbo:0,uber:0});

/**
 * Venta y pedidos por día y agregador, solo de los pedidos que suman. Rappi y Turbo salen del total de Rappi del día
 * (portal y Dodo IS); si hay `turbo` (rappiPorTienda), Turbo es ese reparto y Rappi el resto, como en el tablero.
 */
export function diasDelivery(pedidos:readonly PedidoDelivery[],turbo?:readonly DiaTienda[]):DiaDelivery[]{
  const dias=new Map<string,DiaDelivery>();
  const de=(f:string)=>{const d=dias.get(f)??{fecha:f,venta:ceros(),pedidos:ceros()};dias.set(f,d);return d;};
  for(const p of pedidos)if(p.suma){const d=de(p.fecha);d.venta[p.agregador]=c(d.venta[p.agregador]+p.venta);d.pedidos[p.agregador]++;}
  if(turbo){
    const t=new Map<string,{total:number;pedidos:number}>();
    for(const x of turbo){const y=t.get(x.fecha)??{total:0,pedidos:0};y.total=c(y.total+x.total);y.pedidos+=x.pedidos;t.set(x.fecha,y);}
    for(const d of dias.values()){
      const total=c(d.venta.rappi+d.venta.turbo),n=d.pedidos.rappi+d.pedidos.turbo,x=t.get(d.fecha)??{total:0,pedidos:0};
      const venta=Math.min(total,x.total),cuantos=Math.min(n,x.pedidos);
      d.venta={...d.venta,turbo:venta,rappi:c(total-venta)};d.pedidos={...d.pedidos,turbo:cuantos,rappi:n-cuantos};
    }
  }
  return [...dias.values()].sort((a,b)=>a.fecha.localeCompare(b.fecha));
}

/** Venta y pedidos por hora y agregador (un solo día), de los pedidos que suman. */
export function horasDelivery(pedidos:readonly PedidoDelivery[]):Map<number,{venta:Partes;pedidos:Partes}>{
  const m=new Map<number,{venta:Partes;pedidos:Partes}>();
  for(const p of pedidos)if(p.suma){const h=Number(p.hora.slice(0,2)),x=m.get(h)??{venta:ceros(),pedidos:ceros()};x.venta[p.agregador]=c(x.venta[p.agregador]+p.venta);x.pedidos[p.agregador]++;m.set(h,x);}
  return m;
}

/** Mezcla del periodo: venta y pedidos de cada agregador sumando los días. */
export function mezclaDelivery(dias:readonly DiaDelivery[]):{venta:Partes;pedidos:Partes}{
  const venta=ceros(),pedidos=ceros();
  for(const d of dias)for(const a of AGREGADORES){venta[a.clave]=c(venta[a.clave]+d.venta[a.clave]);pedidos[a.clave]+=d.pedidos[a.clave];}
  return {venta,pedidos};
}

/** Suma de venta y pedidos por día de varios agregadores (calendario y comparación con el periodo anterior). */
export type Diario={venta:Record<string,number>;ordenes:Record<string,number>};
export function unirDiario(...lista:readonly Diario[]):Diario{
  const venta:Record<string,number>={},ordenes:Record<string,number>={};
  for(const d of lista){
    for(const [f,v] of Object.entries(d.venta))venta[f]=c((venta[f]??0)+v);
    for(const [f,n] of Object.entries(d.ordenes))ordenes[f]=(ordenes[f]??0)+n;
  }
  return {venta,ordenes};
}
