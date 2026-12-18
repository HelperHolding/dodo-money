import {redirect} from "next/navigation";
import {Aviso} from "@/components/Aviso";
import {BotonEnviar} from "@/components/BotonEnviar";
import {pesos,fechaTexto} from "@/lib/formato";
import {esCanal,nombreCanal,type Canal} from "@/lib/menu/canales";
import {precioVigente,primeraFechaPosterior} from "@/lib/menu/vigente";
import {aplicarLote} from "@/lib/menu/lote";
import {contextoMenu,leerCatalogoMenu} from "../datos";
import {guardarLote} from "../acciones";
import s from "../menu.module.css";
type P={sucursal?:string;canal?:string;modo?:string;monto?:string;vigente_desde?:string;articulo?:string|string[];previa?:string;error?:string};
export default async function PaginaLote({searchParams}:{searchParams:Promise<P>}){
 const p=await searchParams;
 const ctx=await contextoMenu(p.sucursal);
 if(!ctx.edita)redirect("/menu");
 const canal:Canal=esCanal(p.canal)?p.canal:"tienda",elegidos=new Set([p.articulo??[]].flat()),desde=p.vigente_desde??ctx.hoy;
 const {articulos,precios}=await leerCatalogoMenu(ctx.supabase,ctx.hoy);
 const activos=articulos.filter(a=>a.activo);
 const previa=p.previa==="si"&&(p.modo==="fijar"||p.modo==="sumar")?aplicarLote([...elegidos].map(id=>{const v=precioVigente(precios,id,ctx.sucursalId,canal,desde);return {articulo_id:id,precio:v?.precio??null};}),{modo:p.modo,monto:Number(p.monto)}):null;
 const enPrevia=previa?.ok===true;
 const editar=`/menu/lote?sucursal=${encodeURIComponent(ctx.sucursalId)}&canal=${canal}&modo=${encodeURIComponent(p.modo??"")}&monto=${encodeURIComponent(p.monto??"")}&vigente_desde=${encodeURIComponent(desde)}${[...elegidos].map(i=>`&articulo=${encodeURIComponent(i)}`).join("")}`;
 return <main>
  <p><a href={`/menu?sucursal=${ctx.sucursalId}&canal=${canal}`}>← Menú</a></p>
  <h1>Cambio en lote · {nombreCanal(canal)}</h1>
  <Aviso error={p.error}/>
  <form action={guardarLote}>
   <input type="hidden" name="sucursal_id" value={ctx.sucursalId}/><input type="hidden" name="canal" value={canal}/>
   {enPrevia?<>
    <input type="hidden" name="modo" value={p.modo}/><input type="hidden" name="monto" value={p.monto}/><input type="hidden" name="vigente_desde" value={desde}/>
    <p>Cambio: {p.modo==="fijar"?"Fijar en":"Sumar"} {pesos(Number(p.monto))} · Desde {fechaTexto(desde)}</p>
   </>:<>
    <label>Cambio <select name="modo" defaultValue={p.modo??"sumar"}><option value="sumar">Sumar $</option><option value="fijar">Fijar en $</option></select></label>
    <label>Monto <input name="monto" inputMode="decimal" defaultValue={p.monto??""} required/></label>
    <label>Desde <input type="date" name="vigente_desde" defaultValue={desde} required/></label>
   </>}
   <fieldset><legend>Artículos</legend>
    {activos.map(a=>{const v=precioVigente(precios,a.id,ctx.sucursalId,canal,desde);
     return <label key={a.id} className={s.fila}><span><input type="checkbox" name={enPrevia?undefined:"articulo"} value={a.id} defaultChecked={elegidos.has(a.id)} disabled={enPrevia}/> {a.nombre}</span><span>{v?.precio!=null?pesos(Number(v.precio)):"Sin precio"}</span></label>;})}
    {enPrevia&&[...elegidos].map(id=><input key={id} type="hidden" name="articulo" value={id}/>)}
   </fieldset>
   {previa?.ok&&<>
    <h2>Vista previa</h2>
    <ul>{previa.nuevos.map(n=><li key={n.articulo_id}>{activos.find(a=>a.id===n.articulo_id)?.nombre}: {pesos(n.precio)}{precioVigente(precios,n.articulo_id,ctx.sucursalId,canal,desde)?.se_vende===false&&" (se volverá a vender)"}{(f=>f&&` (ya tiene un precio desde ${fechaTexto(f)} que seguirá mandando)`)(primeraFechaPosterior(precios,n.articulo_id,ctx.sucursalId,canal,desde))}</li>)}</ul>
    <input type="hidden" name="confirmar" value="si"/>
    <BotonEnviar>Guardar {previa.nuevos.length} precios</BotonEnviar> <a href={editar}>Editar selección</a>
   </>}
   {!previa?.ok&&<BotonEnviar>Ver vista previa</BotonEnviar>}
  </form>
 </main>;
}
