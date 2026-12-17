import {Aviso} from "@/components/Aviso";
import {comisionesPorCanal} from "@/app/ventas/costos/comision";
import {esCanal,nombreCanal,type Canal} from "@/lib/menu/canales";
import {preciosVigentes,claveMenu} from "@/lib/menu/vigente";
import {margenCanal} from "@/lib/menu/margen";
import {diferencias} from "@/lib/menu/diferencias";
import {normalizarNombre} from "@/lib/menu/cobros";
import {sumarDias} from "@/lib/finanzas/periodo";
import {contextoMenu,leerCatalogoMenu,costoArticulo,leerCobros} from "./datos";
import {Tarjeta} from "./Tarjeta";
import {FiltrosMenu} from "./FiltrosMenu";
import s from "./menu.module.css";
const SECCIONES:[string,string][]=[["pizzas","Pizzas"],["combos","Combos"],["snacks","Snacks"],["postres","Postres"],["dips","Dips"],["bebidas","Bebidas"],["otros","Otros"]];
export default async function PaginaMenu({searchParams}:{searchParams:Promise<{sucursal?:string;canal?:string;q?:string;ok?:string;error?:string}>}){
 const p=await searchParams;
 const ctx=await contextoMenu(p.sucursal);
 const canal:Canal=esCanal(p.canal)?p.canal:"tienda",q=(p.q??"").trim();
 const [{articulos,piezas,precios,costos},comisiones]=await Promise.all([leerCatalogoMenu(ctx.supabase,ctx.hoy),ctx.verCostos?comisionesPorCanal(ctx.supabase,ctx.hoy):null]);
 const cobros=await leerCobros(ctx.supabase,sumarDias(ctx.hoy,-6),ctx.hoy,articulos,piezas,ctx.sucursalId);
 const conDif=new Set(diferencias(cobros.filter(c=>c.sucursal_id===ctx.sucursalId&&c.canal===canal),precios).map(d=>d.articulo_id));
 const vigentes=preciosVigentes(precios,ctx.hoy),buscar=normalizarNombre(q);
 const visibles=articulos.filter(a=>a.activo&&(!buscar||normalizarNombre(a.nombre).includes(buscar)));
 return <main>
  <h1>Menú Dodo · {nombreCanal(canal)}</h1>
  <Aviso ok={p.ok} error={p.error}/>
  <FiltrosMenu ruta="/menu" sucursales={ctx.sucursales} sucursalId={ctx.sucursalId} canal={canal} q={q}/>
  {ctx.edita&&<p><a href={`/menu/lote?sucursal=${ctx.sucursalId}&canal=${canal}`}>Cambio en lote</a></p>}
  {SECCIONES.map(([clave,titulo])=>{
   const lista=visibles.filter(a=>a.seccion===clave);
   if(!lista.length)return null;
   return <section key={clave}><h2 className={s.seccion}>{titulo}</h2><div className={s.rejilla}>
    {lista.map(a=>{
     const precio=vigentes.get(claveMenu(a.id,ctx.sucursalId,canal))??null,costo=ctx.verCostos?costoArticulo(a,piezas,costos):null;
     const margen=ctx.verCostos?margenCanal(precio?.se_vende?precio.precio:null,costo,comisiones![canal]):null;
     return <Tarjeta key={a.id} articulo={a} precio={precio} costo={costo} margen={margen} diferencia={conDif.has(a.id)} href={`/menu/articulo/${a.id}?sucursal=${ctx.sucursalId}`}/>;
    })}
   </div></section>;
  })}
  {!visibles.length&&<p>No hay artículos{q?` que coincidan con «${q}»`:""}. {ctx.edita&&<a href="/menu/cargar">Haz la carga inicial</a>}</p>}
 </main>;
}
