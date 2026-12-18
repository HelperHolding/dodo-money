export type CambioLote={modo:"fijar"|"sumar";monto:number};
const aCentavos=(n:number)=>Math.round(n*100)/100;
/** Calcula el lote completo o lo rechaza entero: ningún precio puede quedar ≤ 0 ni ≥ 100000, y no se suma a algo sin precio. */
export function aplicarLote(actuales:readonly {articulo_id:string;precio:number|null}[],cambio:CambioLote){
 if(!actuales.length)return {ok:false as const,error:"Elige al menos un artículo."};
 if(!Number.isFinite(cambio.monto)||aCentavos(cambio.monto)!==cambio.monto)return {ok:false as const,error:"El monto lleva máximo dos decimales."};
 const nuevos:{articulo_id:string;precio:number}[]=[];
 for(const a of actuales){
  if(cambio.modo==="sumar"&&a.precio===null)return {ok:false as const,error:"Hay artículos sin precio: usa «fijar» para ellos."};
  const precio=aCentavos(cambio.modo==="fijar"?cambio.monto:Number(a.precio)+cambio.monto);
  if(!(precio>0&&precio<100000))return {ok:false as const,error:`Un precio quedaría en $${precio}. No se guardó nada.`};
  nuevos.push({articulo_id:a.articulo_id,precio});
 }
 return {ok:true as const,nuevos};
}
