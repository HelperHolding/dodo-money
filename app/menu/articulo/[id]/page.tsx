import {notFound} from "next/navigation";
import {Aviso} from "@/components/Aviso";
import {BotonEnviar} from "@/components/BotonEnviar";
import {pesos,fechaTexto} from "@/lib/formato";
import {comisionesPorCanal} from "@/app/ventas/costos/comision";
import {CANALES} from "@/lib/menu/canales";
import {precioVigente} from "@/lib/menu/vigente";
import {margenCanal} from "@/lib/menu/margen";
import {contextoMenu,leerCatalogoMenu,costoArticulo} from "../../datos";
import {guardarPrecio} from "../../acciones";
import s from "../../menu.module.css";
const pct=(n:number|null)=>n===null?"pendiente":`${n.toFixed(1)} %`;
export default async function FichaArticulo({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{sucursal?:string;ok?:string;error?:string}>}){
 const [{id},p]=await Promise.all([params,searchParams]);
 const ctx=await contextoMenu(p.sucursal);
 const [{articulos,piezas,precios,costos},comisiones]=await Promise.all([leerCatalogoMenu(ctx.supabase,ctx.hoy),ctx.verCostos?comisionesPorCanal(ctx.supabase,ctx.hoy):null]);
 const a=articulos.find(x=>x.id===id);if(!a)notFound();
 const costo=ctx.verCostos?costoArticulo(a,piezas,costos):null;
 const historial=precios.filter(x=>x.articulo_id===id&&x.sucursal_id===ctx.sucursalId).sort((x,y)=>y.vigente_desde.localeCompare(x.vigente_desde));
 return <main>
  <p><a href={`/menu?sucursal=${ctx.sucursalId}`}>← Menú</a></p>
  <h1>{a.nombre}</h1>
  <Aviso ok={p.ok} error={p.error}/>
  {ctx.verCostos&&<p>Costo vigente: {costo===null?"pendiente":pesos(costo)}{a.tipo==="combo"&&" (opción más cara de cada grupo)"}</p>}
  {CANALES.map(c=>{
   const v=precioVigente(precios,id,ctx.sucursalId,c.clave,ctx.hoy),m=ctx.verCostos?margenCanal(v?.se_vende?v.precio:null,costo,comisiones![c.clave]):null;
   return <section key={c.clave} className={s.fila}>
    <div><strong>{c.nombre}</strong><br/>{!v?"Sin precio":!v.se_vende?"No se vende":pesos(Number(v.precio))}{v&&` · desde ${fechaTexto(v.vigente_desde)}`}
     {m&&<><br/>Margen {pct(m.bruto)} · con comisión {pct(m.conComision)}</>}</div>
    {ctx.edita&&<details><summary>Editar</summary>
     <form action={guardarPrecio}>
      <input type="hidden" name="articulo_id" value={id}/><input type="hidden" name="sucursal_id" value={ctx.sucursalId}/><input type="hidden" name="canal" value={c.clave}/>
      <label>Precio con IVA <input name="precio" inputMode="decimal" defaultValue={v?.precio??""}/></label>
      <label><input type="checkbox" name="se_vende" value="si" defaultChecked={v?.se_vende??true}/> Se vende</label>
      <label>Desde <input type="date" name="vigente_desde" defaultValue={ctx.hoy} required/></label>
      <label>Nota <input name="nota" maxLength={500}/></label>
      <BotonEnviar>Guardar</BotonEnviar>
     </form></details>}
   </section>;
  })}
  <h2>Historial en esta sucursal</h2>
  {historial.length?<ul>{historial.map(h=><li key={`${h.canal}${h.vigente_desde}`}>{fechaTexto(h.vigente_desde)} · {CANALES.find(c=>c.clave===h.canal)!.nombre} · {h.se_vende?pesos(Number(h.precio)):"No se vende"}{h.nota?` · ${h.nota}`:""}</li>)}</ul>:<p>Sin precios capturados.</p>}
 </main>;
}
