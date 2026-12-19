import {pesos,fechaTexto} from "@/lib/formato";
import {sumarDias} from "@/lib/finanzas/periodo";
import {CANALES} from "@/lib/menu/canales";
import {diferencias,type Diferencia} from "@/lib/menu/diferencias";
import {contextoMenu,leerCatalogoMenu,leerCobros,turboMarcado} from "../datos";
import s from "../menu.module.css";
const TITULO:Record<Diferencia["tipo"],string>={precio:"Cobró otro precio",apagado:"Se vendió y está apagado",sin_precio:"Sin precio en la lista",sin_articulo:"No está en el menú"};
export default async function PaginaDiferencias({searchParams}:{searchParams:Promise<{sucursal?:string}>}){
 const p=await searchParams;
 const ctx=await contextoMenu(p.sucursal);
 const desde=sumarDias(ctx.hoy,-6);
 const {articulos,piezas,precios}=await leerCatalogoMenu(ctx.supabase,ctx.hoy);
 const [todos,turbo]=await Promise.all([leerCobros(ctx.supabase,desde,ctx.hoy,articulos,piezas,ctx.sucursalId),turboMarcado(ctx.supabase)]);
 const cobros=todos.filter(c=>c.sucursal_id===ctx.sucursalId);
 const lista=diferencias(cobros,precios);
 return <main>
  <h1>Diferencias · últimos 7 días</h1>
  {ctx.sucursales.length>1&&<form method="get"><label>Sucursal <select name="sucursal" defaultValue={ctx.sucursalId}>{ctx.sucursales.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label> <button>Ver</button></form>}
  <p>Del {fechaTexto(desde)} al {fechaTexto(ctx.hoy)}. Se compara cada cobro con el precio que regía ese día.</p>
  {CANALES.map(c=>{
   const d=lista.filter(x=>x.canal===c.clave);
   return <section key={c.clave}><h2 className={s.seccion}>{c.nombre}</h2>
    {c.clave==="rappi"&&!turbo&&<p><small>Incluye pedidos de Rappi Turbo hasta que se marque su tienda.</small></p>}
    {!c.conVentas?<p>Sin ventas para comparar.</p>:!d.length?<p>Todo cuadra.</p>:
     <div className={s.rejilla}>{d.map(x=>{
      const sinLigar=!x.articulo_id&&x.canal==="uber";
      const href=x.articulo_id?`/menu/articulo/${x.articulo_id}?sucursal=${ctx.sucursalId}`:ctx.verCostos?(sinLigar?"/menu/uber":"/menu/combos"):null;
      const cuerpo=<>
       <p className={s.nombre}>{x.nombre}</p>
       <span className={`${s.chip} ${s.aviso}`}>{sinLigar&&ctx.verCostos?"Sin ligar a un artículo":TITULO[x.tipo]}</span>
       <p>Lista {x.lista===null?"—":pesos(x.lista)} · cobrado {pesos(x.cobrado)}</p>
       <p>{x.pedidos} {x.pedidos===1?"vez":"veces"} · último {fechaTexto(x.fecha)}</p></>;
      const k=`${x.articulo_id??x.nombre}${x.tipo}`;
      return href?<a key={k} className={s.tarjeta} href={href}>{cuerpo}</a>:<div key={k} className={s.tarjeta}>{cuerpo}</div>;})}</div>}
   </section>;
  })}
 </main>;
}
