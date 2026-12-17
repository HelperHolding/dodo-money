// @ts-expect-error Node strip-types requiere extensión explícita.
import {margenProducto,margenConComision} from "../costeo/margenes.ts";
export const UMBRAL_MARGEN=60;
/** Margen bruto y con la comisión del canal (sobre el precio con IVA). Comisión null = no hay parámetro vigente: queda pendiente. */
export function margenCanal(precio:number|null,costo:number|null,comisionPct:number|null){
 const b=margenProducto(precio,costo);
 if(!b)return {bruto:null,conComision:null,comision:null};
 const c=comisionPct===null?null:margenConComision(precio,costo,comisionPct);
 return {bruto:b.margenPct,conComision:c?.margenPct??null,comision:c?.comision??null};
}
export const estadoMargen=(pct:number|null,umbral=UMBRAL_MARGEN)=>pct===null||!Number.isFinite(pct)?null:pct>=umbral?"bien" as const:"bajo" as const;
