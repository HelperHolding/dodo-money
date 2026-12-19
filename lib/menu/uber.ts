// @ts-expect-error Node strip-types requiere extensión explícita.
import {normalizarNombre} from "./cobros.ts";
export type ArticuloSugerible={id:string;nombre:string;nombre_dodo:string|null;tipo:"producto"|"combo"};
const SEPARADOR=" · ";
/** Artículo del menú que corresponde a un producto de Uber (`nombre · opciones`). Compara sin acentos, mayúsculas ni espacios de más,
 * con « · » como espacio: primero el nombre completo y luego el nombre sin opciones. Un combo se reconoce por su nombre en Dodo IS
 * (o por su nombre si no lo tiene). Devuelve null si nada coincide o si coincide más de un artículo. */
export function sugerirArticulo(nombreUber:string,articulos:readonly ArticuloSugerible[]):string|null{
 const clave=(a:ArticuloSugerible)=>normalizarNombre(a.tipo==="combo"?a.nombre_dodo??a.nombre:a.nombre);
 const buscar=(texto:string)=>{
  const k=normalizarNombre(texto);
  if(!k)return undefined;
  const ids=articulos.filter(a=>clave(a)===k).map(a=>a.id);
  return ids.length===1?{id:ids[0]}:ids.length>1?{id:null}:undefined;
 };
 const completo=buscar(nombreUber.split(SEPARADOR).join(" "));
 if(completo!==undefined)return completo.id;
 const sinOpciones=buscar(nombreUber.split(SEPARADOR)[0]);
 return sinOpciones?.id??null;
}
