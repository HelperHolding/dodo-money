import type {Canal} from "./canales.ts";
import type {Cobro} from "./cobros.ts";
// @ts-expect-error Node strip-types requiere extensión explícita.
import {claveMenu,type PrecioMenu} from "./vigente.ts";
export type Propuesta={articulo_id:string;sucursal_id:string;canal:Canal;precio:number;fuente:"cobrado"|"lista_rappi";fecha:string};
/** Último precio cobrado por combinación (el llamador filtra los 60 días). Lo que ya tiene precio vigente no se propone. Sin cobro → sin propuesta (nunca $0). */
export function proponerPrecios(cobros:readonly Cobro[],existentes:ReadonlyMap<string,PrecioMenu>):Propuesta[]{
 const m=new Map<string,Propuesta&{hora:string}>();
 for(const c of cobros){
  if(!c.articulo_id||!(c.precio>0))continue;
  const k=claveMenu(c.articulo_id,c.sucursal_id,c.canal);
  if(existentes.has(k))continue;
  const a=m.get(k);
  if(!a||c.fecha>a.fecha||(c.fecha===a.fecha&&c.hora>a.hora))m.set(k,{articulo_id:c.articulo_id,sucursal_id:c.sucursal_id,canal:c.canal,precio:c.precio,fuente:"cobrado",fecha:c.fecha,hora:c.hora});
 }
 return [...m.values()].map(({hora:_h,...p})=>p);
}
