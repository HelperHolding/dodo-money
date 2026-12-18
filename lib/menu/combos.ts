export type PiezaCombo={grupo:number;dodo_id:number;cantidad:number};
/** Costo de un combo: por grupo, la opción más cara × su cantidad. Un costo faltante deja el combo pendiente; nunca se toma cero. */
export function costoCombo(piezas:readonly PiezaCombo[],costos:ReadonlyMap<number,number|null>){
 const elegidas=new Map<number,number>(),sinCosto:number[]=[];
 const validas=piezas.length>0&&piezas.every(p=>Number.isInteger(p.cantidad)&&p.cantidad>0);
 const grupos=new Map<number,PiezaCombo[]>();
 for(const p of piezas)grupos.set(p.grupo,[...(grupos.get(p.grupo)??[]),p]);
 let total=0;
 for(const [grupo,opciones] of grupos){
  let mejor:{dodo_id:number;importe:number}|null=null;
  for(const o of opciones){
   const c=costos.get(o.dodo_id);
   if(c===null||c===undefined||!Number.isFinite(c)||c<0){sinCosto.push(o.dodo_id);continue;}
   const importe=c*o.cantidad;if(!mejor||importe>mejor.importe)mejor={dodo_id:o.dodo_id,importe};
  }
  if(mejor){elegidas.set(grupo,mejor.dodo_id);total+=mejor.importe;}
 }
 const costo=validas&&sinCosto.length===0?Math.round(total*10000)/10000:null;
 return {costo,elegidas,sinCosto};
}
