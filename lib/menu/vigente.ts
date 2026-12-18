import type {Canal} from "./canales.ts";
export type PrecioMenu={articulo_id:string;sucursal_id:string;canal:Canal;precio:number|null;se_vende:boolean;vigente_desde:string;nota:string|null};
export const claveMenu=(articulo:string,sucursal:string,canal:Canal)=>`${articulo}|${sucursal}|${canal}`;
/** El renglón con mayor vigente_desde que ya empezó en esa fecha; null si ninguno. */
export function precioVigente(precios:readonly PrecioMenu[],articulo:string,sucursal:string,canal:Canal,fecha:string){
 let mejor:PrecioMenu|null=null;
 for(const p of precios)if(p.articulo_id===articulo&&p.sucursal_id===sucursal&&p.canal===canal&&p.vigente_desde<=fecha&&(!mejor||p.vigente_desde>mejor.vigente_desde))mejor=p;
 return mejor;
}
/** Vigentes en una fecha para todas las combinaciones, en una sola pasada. */
export function preciosVigentes(precios:readonly PrecioMenu[],fecha:string){
 const m=new Map<string,PrecioMenu>();
 for(const p of precios){if(p.vigente_desde>fecha)continue;const k=claveMenu(p.articulo_id,p.sucursal_id,p.canal),a=m.get(k);if(!a||p.vigente_desde>a.vigente_desde)m.set(k,p);}
 return m;
}
/** Primera fecha posterior a `fecha` en que ese artículo, sucursal y canal ya tiene un precio; null si no hay. Un cambio con fecha anterior no lo desplaza. */
export function primeraFechaPosterior(precios:readonly PrecioMenu[],articulo:string,sucursal:string,canal:Canal,fecha:string){
 let mejor:string|null=null;
 for(const p of precios)if(p.articulo_id===articulo&&p.sucursal_id===sucursal&&p.canal===canal&&p.vigente_desde>fecha&&(mejor===null||p.vigente_desde<mejor))mejor=p.vigente_desde;
 return mejor;
}
