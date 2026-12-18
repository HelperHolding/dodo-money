import Link from "next/link";
import {CANALES,type Canal} from "@/lib/menu/canales";
import s from "./menu.module.css";
/** Sucursal (si ve varias), canal y búsqueda; todo en la URL. */
export function FiltrosMenu({ruta,sucursales,sucursalId,canal,q}:{ruta:string;sucursales:{id:string;nombre:string}[];sucursalId:string;canal:Canal;q:string}){
 const url=(c:Canal)=>`${ruta}?sucursal=${sucursalId}&canal=${c}${q?`&q=${encodeURIComponent(q)}`:""}`;
 return <div className={s.filtros}>
  <form method="get" action={ruta} className={s.filtros}>
   {sucursales.length>1&&<label>Sucursal <select name="sucursal" defaultValue={sucursalId}>{sucursales.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>}
   <input type="hidden" name="canal" value={canal}/>
   <label>Buscar <input name="q" defaultValue={q} placeholder="Pepperoni, combo…"/></label>
   <button type="submit">Ver</button>
  </form>
  <nav className={s.canales} aria-label="Canal">{CANALES.map(c=><Link key={c.clave} className={s.canal} href={url(c.clave)} aria-current={c.clave===canal?"page":undefined}>{c.nombre}</Link>)}</nav>
 </div>;
}
