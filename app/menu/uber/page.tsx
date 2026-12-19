import {redirect} from "next/navigation";
import {Aviso} from "@/components/Aviso";
import {BotonEnviar} from "@/components/BotonEnviar";
import {pesos,fechaTexto} from "@/lib/formato";
import {leerTodo} from "@/lib/ventas/paginar";
import {sugerirArticulo} from "@/lib/menu/uber";
import {contextoMenu,leerCatalogoMenu,SECCIONES} from "../datos";
import {guardarLigasUber} from "../acciones";
import s from "../menu.module.css";
type ProductoUber={id:number;nombre:string;menu_articulo_id:string|null};
type LineaVenta={producto_id:number;cantidad:number;importe:number;uber_ordenes:{fecha:string;hora:string;sucursal_id:string}};
export default async function PaginaLigarUber({searchParams}:{searchParams:Promise<{ok?:string;error?:string}>}){
 const p=await searchParams;
 const ctx=await contextoMenu();
 if(!ctx.verCostos)redirect("/menu");
 const [{articulos},productos,lineas]=await Promise.all([leerCatalogoMenu(ctx.supabase,ctx.hoy),
  leerTodo<ProductoUber>((a,b)=>ctx.supabase.from("uber_productos").select("id,nombre,menu_articulo_id").order("id").range(a,b)),
  leerTodo<LineaVenta>((a,b)=>ctx.supabase.from("uber_lineas").select("producto_id,cantidad,importe,uber_ordenes!inner(fecha,hora,sucursal_id,estado)").eq("uber_ordenes.estado","Finalizado").order("uber_id").order("linea").range(a,b).returns<LineaVenta[]>())]);
 // Unidades vendidas y último precio unitario cobrado por producto de Uber.
 const ventas=new Map<number,{unidades:number;fecha:string;hora:string;sucursal_id:string;precio:number|null}>();
 for(const l of lineas){
  const v=ventas.get(Number(l.producto_id))??{unidades:0,fecha:"",hora:"",sucursal_id:"",precio:null},o=l.uber_ordenes,cantidad=Number(l.cantidad),importe=Number(l.importe);
  v.unidades+=cantidad;
  if(cantidad>0&&importe>0&&`${o.fecha} ${o.hora}`>=`${v.fecha} ${v.hora}`){v.fecha=o.fecha;v.hora=o.hora;v.sucursal_id=o.sucursal_id;v.precio=Math.round(importe/cantidad*100)/100;}
  ventas.set(Number(l.producto_id),v);
 }
 const sucursales=new Map(ctx.sucursales.map(x=>[x.id,x.nombre]));
 const nombreArticulo=new Map(articulos.map(a=>[a.id,a.nombre]));
 const tarjetas=productos.map(x=>{
  const sugerido=x.menu_articulo_id?null:sugerirArticulo(x.nombre,articulos);
  return {...x,sugerido,elegido:x.menu_articulo_id??sugerido??"",v:ventas.get(Number(x.id))};
 }).sort((a,b)=>Number(!!a.menu_articulo_id)-Number(!!b.menu_articulo_id)||(b.v?.unidades??0)-(a.v?.unidades??0)||a.nombre.localeCompare(b.nombre,"es")||a.id-b.id);
 const sinLigar=tarjetas.filter(t=>!t.menu_articulo_id).length;
 return <main>
  <h1>Ligar Uber</h1>
  <Aviso ok={p.ok} error={p.error}/>
  <p>Liga cada producto de Uber Eats con su artículo del menú para comparar lo cobrado contra la lista de precios. {tarjetas.length>0&&`${sinLigar} sin ligar de ${tarjetas.length}.`}</p>
  {!tarjetas.length?<p>Aún no hay ventas de Uber Eats.</p>:
   <form action={ctx.edita?guardarLigasUber:undefined}>
    <div className={s.rejilla}>{tarjetas.map(t=><div key={t.id} className={s.tarjeta}>
     <p className={s.nombre}>{t.nombre}</p>
     <p className={s.datos}><span className={s.chip}>{t.v?.unidades??0} vendidas</span>
      <span className={s.chip}>{t.v?.precio==null?"Sin precio cobrado":`Último ${pesos(t.v.precio)} · ${fechaTexto(t.v.fecha)}${sucursales.size>1?` · ${sucursales.get(t.v.sucursal_id)??""}`:""}`}</span>
      {!t.menu_articulo_id&&<span className={`${s.chip} ${s.bajo}`}>Sin ligar</span>}</p>
     {ctx.edita?<>
      <input type="hidden" name={`antes_${t.id}`} value={t.menu_articulo_id??""}/>
      <select name={`liga_${t.id}`} defaultValue={t.elegido} aria-label={`Artículo de ${t.nombre}`}>
       <option value="">Sin ligar</option>
       {SECCIONES.map(([clave,titulo])=>{
        const lista=articulos.filter(a=>a.seccion===clave);
        return lista.length?<optgroup key={clave} label={titulo}>{lista.map(a=><option key={a.id} value={a.id}>{a.nombre}{a.id===t.sugerido?" (sugerido)":""}{a.activo?"":" (inactivo)"}</option>)}</optgroup>:null;
       })}
      </select></>:<p>{t.menu_articulo_id?`Ligado a ${nombreArticulo.get(t.menu_articulo_id)??"un artículo"}`:"Sin ligar"}</p>}
    </div>)}</div>
    {ctx.edita&&<p><BotonEnviar>Guardar ligas</BotonEnviar></p>}
   </form>}
 </main>;
}
