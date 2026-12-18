import type {Canal} from "./canales.ts";
import type {Cobro} from "./cobros.ts";
// @ts-expect-error Node strip-types requiere extensión explícita.
import {precioVigente,type PrecioMenu} from "./vigente.ts";
export type Diferencia={tipo:"precio"|"apagado"|"sin_precio"|"sin_articulo";articulo_id:string|null;nombre:string;sucursal_id:string;canal:Canal;lista:number|null;cobrado:number;fecha:string;pedidos:number};
const ORDEN={precio:0,apagado:1,sin_precio:2,sin_articulo:3};
/** Compara cada cobro con el precio que regía ese día. Agrupa por artículo/sucursal/canal/tipo y reporta el cobro más reciente. */
export function diferencias(cobros:readonly Cobro[],precios:readonly PrecioMenu[]):Diferencia[]{
 const grupos=new Map<string,Diferencia&{hora:string}>();
 for(const c of cobros){
  let tipo:Diferencia["tipo"]|null=null,lista:number|null=null;
  if(!c.articulo_id)tipo="sin_articulo";
  else{
   const v=precioVigente(precios,c.articulo_id,c.sucursal_id,c.canal,c.fecha);
   if(!v||v.precio===null&&v.se_vende)tipo="sin_precio";
   else if(!v.se_vende){tipo="apagado";lista=v.precio;}
   else if(Math.abs(Math.round(c.precio*100)-Math.round(Number(v.precio)*100))>1){tipo="precio";lista=Number(v.precio);}
  }
  if(!tipo)continue;
  const k=`${c.articulo_id??"?"+c.nombre}|${c.sucursal_id}|${c.canal}|${tipo}`,g=grupos.get(k);
  if(!g)grupos.set(k,{tipo,articulo_id:c.articulo_id,nombre:c.nombre,sucursal_id:c.sucursal_id,canal:c.canal,lista,cobrado:c.precio,fecha:c.fecha,hora:c.hora,pedidos:1});
  else{g.pedidos++;if(c.fecha>g.fecha||(c.fecha===g.fecha&&c.hora>g.hora)){g.fecha=c.fecha;g.hora=c.hora;g.cobrado=c.precio;g.lista=lista;}}
 }
 return [...grupos.values()].map(({hora:_h,...d})=>d).sort((a,b)=>ORDEN[a.tipo]-ORDEN[b.tipo]||b.fecha.localeCompare(a.fecha)||a.nombre.localeCompare(b.nombre));
}
