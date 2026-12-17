import {notFound,redirect} from "next/navigation";
import {Aviso} from "@/components/Aviso";
import {BotonEnviar} from "@/components/BotonEnviar";
import {pesos} from "@/lib/formato";
import {leerTodo} from "@/lib/ventas/paginar";
import {costoCombo} from "@/lib/menu/combos";
import {contextoMenu,leerCatalogoMenu} from "../../datos";
import {guardarCombo} from "../../acciones";
export default async function PaginaCombo({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{ok?:string;error?:string}>}){
 const [{id},p]=await Promise.all([params,searchParams]);
 const ctx=await contextoMenu();
 if(!ctx.verCostos)redirect("/menu");
 const nuevo=id==="nuevo";
 const [{articulos,piezas,costos},productos,rappi]=await Promise.all([leerCatalogoMenu(ctx.supabase,ctx.hoy),
  leerTodo<{dodo_id:number;nombre:string}>((a,b)=>ctx.supabase.from("productos_venta").select("dodo_id,nombre").order("nombre").order("dodo_id").range(a,b)),
  leerTodo<{id:number;nombre:string;dodo_id:number|null;menu_articulo_id:string|null}>((a,b)=>ctx.supabase.from("rappi_productos").select("id,nombre,dodo_id,menu_articulo_id").is("dodo_id",null).order("nombre").order("id").range(a,b))]);
 const combo=nuevo?null:articulos.find(a=>a.id===id&&a.tipo==="combo");
 if(!nuevo&&!combo)notFound();
 const mias=piezas.filter(x=>x.articulo_id===id),r=costoCombo(mias,costos),nombre=new Map(productos.map(x=>[x.dodo_id,x.nombre]));
 return <main>
  <p><a href="/menu/combos">← Combos</a></p>
  <h1>{combo?.nombre??"Nuevo combo"}</h1>
  <Aviso ok={p.ok} error={p.error}/>
  {!nuevo&&<><p>Costo: {r.costo===null?"pendiente":pesos(r.costo)}</p>
   <ul>{[...new Set(mias.map(x=>x.grupo))].map(g=><li key={g}>Grupo {g}: {mias.filter(x=>x.grupo===g).map(x=>`${x.cantidad} × ${nombre.get(x.dodo_id)??x.dodo_id}${r.elegidas.get(g)===x.dodo_id?" (da el costo)":""}${r.sinCosto.includes(x.dodo_id)?" (sin costo)":""}`).join(" · ")}</li>)}</ul></>}
  {ctx.edita&&<form action={guardarCombo}>
   <input type="hidden" name="id" value={nuevo?"":id}/>
   <label>Nombre <input name="nombre" defaultValue={combo?.nombre??""} required maxLength={200}/></label>
   <label>Nombre en Dodo IS <input name="nombre_dodo" defaultValue={combo?.nombre_dodo??""} maxLength={200}/></label>
   <label>Piezas (una por renglón: grupo, producto, cantidad)
    <textarea name="piezas" rows={6} defaultValue={mias.map(x=>`${x.grupo}, ${x.dodo_id}, ${x.cantidad}`).join("\n")}/></label>
   <details><summary>Productos (número para las piezas)</summary><ul>{productos.map(x=><li key={x.dodo_id}>{x.dodo_id} · {x.nombre}</li>)}</ul></details>
   <fieldset><legend>Productos de Rappi que son este combo</legend>
    {rappi.filter(x=>!x.menu_articulo_id||x.menu_articulo_id===id).map(x=><label key={x.id} style={{display:"block"}}><input type="checkbox" name="rappi" value={x.id} defaultChecked={x.menu_articulo_id===id}/> {x.nombre}</label>)}
   </fieldset>
   <BotonEnviar>Guardar combo</BotonEnviar>
  </form>}
 </main>;
}
