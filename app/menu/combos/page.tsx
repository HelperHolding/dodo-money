import {redirect} from "next/navigation";
import {pesos} from "@/lib/formato";
import {costoCombo} from "@/lib/menu/combos";
import {contextoMenu,leerCatalogoMenu} from "../datos";
import s from "../menu.module.css";
export default async function PaginaCombos(){
 const ctx=await contextoMenu();
 if(!ctx.verCostos)redirect("/menu");
 const {articulos,piezas,costos}=await leerCatalogoMenu(ctx.supabase,ctx.hoy);
 const combos=articulos.filter(a=>a.tipo==="combo");
 return <main>
  <h1>Combos</h1>
  {ctx.edita&&<p><a href="/menu/combos/nuevo">Nuevo combo</a></p>}
  <div className={s.rejilla}>{combos.map(c=>{const r=costoCombo(piezas.filter(p=>p.articulo_id===c.id),costos);
   return <a key={c.id} className={s.tarjeta} href={`/menu/combos/${c.id}`}><p className={s.nombre}>{c.nombre}</p>
    <p>Costo {r.costo===null?"pendiente":pesos(r.costo)}</p>{r.sinCosto.length>0&&<span className={`${s.chip} ${s.bajo}`}>{r.sinCosto.length} pieza(s) sin costo</span>}</a>;})}</div>
  {!combos.length&&<p>Aún no hay combos.</p>}
 </main>;
}
