import {redirect} from "next/navigation";
import {Aviso} from "@/components/Aviso";
import {BotonEnviar} from "@/components/BotonEnviar";
import {pesos,fechaTexto} from "@/lib/formato";
import {sumarDias} from "@/lib/finanzas/periodo";
import {CANALES} from "@/lib/menu/canales";
import {preciosVigentes} from "@/lib/menu/vigente";
import {proponerPrecios} from "@/lib/menu/propuesta";
import {contextoMenu,leerCatalogoMenu,leerCobros} from "../datos";
import {prepararCarga,guardarCarga} from "../acciones";
import s from "../menu.module.css";
export default async function PaginaCarga({searchParams}:{searchParams:Promise<{ok?:string;error?:string}>}){
 const p=await searchParams;
 const ctx=await contextoMenu();
 if(!ctx.edita)redirect("/menu");
 const {articulos,piezas,precios}=await leerCatalogoMenu(ctx.supabase,ctx.hoy);
 const cobros=await leerCobros(ctx.supabase,sumarDias(ctx.hoy,-59),ctx.hoy,articulos,piezas);
 const sinArticulo=new Set(cobros.filter(c=>!c.articulo_id&&c.dodo_id!==null).map(c=>c.dodo_id)).size;
 const propuestas=proponerPrecios(cobros,preciosVigentes(precios,ctx.hoy));
 const nombre=new Map(articulos.map(a=>[a.id,a.nombre])),suc=new Map(ctx.sucursales.map(x=>[x.id,x.nombre]));
 return <main>
  <h1>Carga inicial desde lo cobrado</h1>
  <Aviso ok={p.ok} error={p.error}/>
  <p>Propone el último precio cobrado en los últimos 60 días por sucursal y canal. Lo que ya tiene precio (incluida la lista Rappi copiada) no se toca. Revisa, corrige y guarda; nada se guarda sin tu revisión.</p>
  {sinArticulo>0&&<form action={prepararCarga}><p>{sinArticulo} productos vendidos aún no están en el menú.</p><BotonEnviar>Agregarlos al menú</BotonEnviar></form>}
  {propuestas.length?<form action={guardarCarga}>
   <label>Rigen desde <input type="date" name="vigente_desde" defaultValue={ctx.hoy} required/></label>
   {CANALES.map(c=>{const lista=propuestas.filter(x=>x.canal===c.clave);if(!lista.length)return null;
    return <section key={c.clave}><h2 className={s.seccion}>{c.nombre}</h2><div className={s.rejilla}>
     {lista.map(x=>{const r=`${x.articulo_id}|${x.sucursal_id}|${x.canal}`;
      return <div key={r} className={s.tarjeta}><input type="hidden" name="r" value={r}/>
       <p className={s.nombre}>{nombre.get(x.articulo_id)}</p><p>{suc.get(x.sucursal_id)} · cobrado {pesos(x.precio)} el {fechaTexto(x.fecha)}</p>
       <label>Precio de lista <input name={`precio_${r}`} inputMode="decimal" defaultValue={x.precio}/></label></div>;})}
    </div></section>;})}
   <p>Deja vacío un precio para no guardarlo.</p>
   <BotonEnviar>Guardar {propuestas.length} precios</BotonEnviar>
  </form>:<p>No hay propuestas: todo lo cobrado ya tiene precio.</p>}
 </main>;
}
