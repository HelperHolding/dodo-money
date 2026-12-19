"use server";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {obtenerPerfil} from "@/lib/contexto";
import {puedeImportarVentas} from "@/lib/roles";
import {esCanal} from "@/lib/menu/canales";
import {aplicarLote} from "@/lib/menu/lote";
import {precioVigente,type PrecioMenu} from "@/lib/menu/vigente";
import {leerTodo} from "@/lib/ventas/paginar";
import {sumarDias} from "@/lib/finanzas/periodo";
import {hoyMX} from "@/lib/formato";
import {leerCatalogoMenu,leerCobros} from "./datos";
const FECHA=/^\d{4}-\d{2}-\d{2}$/;
const texto=(fd:FormData,k:string)=>String(fd.get(k)??"").trim();
async function soloAdmin(){const c=await obtenerPerfil();if(!puedeImportarVentas(c.perfil.rol))redirect("/menu?error="+encodeURIComponent("Solo el admin edita el menú."));return c;}

export async function guardarPrecio(fd:FormData){
 const {supabase}=await soloAdmin();
 const articulo=texto(fd,"articulo_id"),sucursal=texto(fd,"sucursal_id"),canal=texto(fd,"canal"),desde=texto(fd,"vigente_desde"),se_vende=texto(fd,"se_vende")==="si";
 const volver=(k:"ok"|"error",t:string):never=>redirect(`/menu/articulo/${encodeURIComponent(articulo)}?sucursal=${encodeURIComponent(sucursal)}&${k}=${encodeURIComponent(t)}`);
 const crudo=texto(fd,"precio"),precio=crudo===""?null:Number(crudo);
 if(!esCanal(canal)||!FECHA.test(desde))volver("error","Canal o fecha inválidos.");
 if(precio!==null&&!(/^\d+(\.\d{1,2})?$/.test(crudo)&&precio>0&&precio<100000))volver("error","El precio va en pesos, mayor a cero, con hasta dos decimales.");
 if(se_vende&&precio===null)volver("error","Si se vende, necesita precio.");
 const {error}=await supabase.rpc("guardar_menu_precios",{p_vigente:desde,p_renglones:[{articulo_id:articulo,sucursal_id:sucursal,canal,precio,se_vende,nota:texto(fd,"nota")||null}]});
 if(error)volver("error",error.message);
 revalidatePath("/menu");volver("ok","Precio guardado.");
}

export async function guardarLote(fd:FormData){
 const {supabase}=await soloAdmin();
 const sucursal=texto(fd,"sucursal_id"),canal=texto(fd,"canal"),desde=texto(fd,"vigente_desde"),modo=texto(fd,"modo"),monto=Number(texto(fd,"monto"));
 const ids=[...new Set(fd.getAll("articulo").map(String))];
 if(ids.length>150)redirect(`/menu/lote?sucursal=${encodeURIComponent(sucursal)}&canal=${encodeURIComponent(canal)}&error=${encodeURIComponent("Máximo 150 artículos por lote; haz el cambio en dos partes.")}`);
 const base=`/menu/lote?sucursal=${encodeURIComponent(sucursal)}&canal=${encodeURIComponent(canal)}&modo=${encodeURIComponent(modo)}&monto=${encodeURIComponent(texto(fd,"monto"))}&vigente_desde=${encodeURIComponent(desde)}${ids.map(i=>`&articulo=${encodeURIComponent(i)}`).join("")}`;
 if(!esCanal(canal)||!FECHA.test(desde)||(modo!=="fijar"&&modo!=="sumar"))redirect(`${base}&error=${encodeURIComponent("Revisa canal, fecha y tipo de cambio.")}`);
 const precios=ids.length?await leerTodo<PrecioMenu>((a,b)=>supabase.from("menu_precios").select("articulo_id,sucursal_id,canal,precio,se_vende,vigente_desde,nota").eq("sucursal_id",sucursal).eq("canal",canal).in("articulo_id",ids).order("id").range(a,b)):[];
 const actuales=ids.map(id=>{const v=precioVigente(precios,id,sucursal,canal,desde);return {articulo_id:id,precio:v?.precio==null?null:Number(v.precio)};});
 const r=aplicarLote(actuales,{modo,monto});
 if(!r.ok)redirect(`${base}&error=${encodeURIComponent(r.error)}`);
 if(texto(fd,"confirmar")!=="si")redirect(`${base}&previa=si`);
 const {error}=await supabase.rpc("guardar_menu_precios",{p_vigente:desde,p_renglones:r.nuevos.map(n=>({articulo_id:n.articulo_id,sucursal_id:sucursal,canal,precio:n.precio,se_vende:true,nota:`Lote: ${modo} ${monto}`}))});
 if(error)redirect(`${base}&error=${encodeURIComponent(error.message)}`);
 revalidatePath("/menu");redirect(`/menu?sucursal=${encodeURIComponent(sucursal)}&canal=${canal}&ok=${encodeURIComponent(`${r.nuevos.length} precios guardados.`)}`);
}

/** Piezas en texto, una por renglón: «grupo, dodo_id, cantidad». Mismo grupo = opciones a elegir. */
export async function guardarCombo(fd:FormData){
 const {supabase}=await soloAdmin();
 const id=texto(fd,"id")||null,nombre=texto(fd,"nombre");
 const volver=(k:"ok"|"error",t:string,dest=id):never=>redirect(`/menu/combos/${dest??"nuevo"}?${k}=${encodeURIComponent(t)}`);
 const renglones=texto(fd,"piezas").split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 const piezas=renglones.map(l=>l.split(/\s*,\s*/).map(Number));
 if(!nombre)volver("error","El combo necesita nombre.");
 if(!piezas.length||piezas.some(x=>x.length!==3||!x.every(Number.isInteger)||x[0]<1||x[1]<1||x[2]<1))volver("error","Cada pieza va como «grupo, producto, cantidad» con números enteros.");
 const {data,error}=await supabase.rpc("guardar_menu_combo",{p_id:id,p_nombre:nombre,p_seccion:"combos",p_nombre_dodo:texto(fd,"nombre_dodo")||null,
  p_piezas:piezas.map(([grupo,dodo_id,cantidad])=>({grupo,dodo_id,cantidad})),p_rappi:fd.getAll("rappi").map(Number).filter(Number.isInteger)});
 if(error)volver("error",error.code==="23505"||/duplicate key/i.test(error.message)?"Ya existe un combo con ese nombre de Dodo IS.":error.message);
 revalidatePath("/menu");volver("ok","Combo guardado.",String(data));
}

export async function prepararCarga(fd:FormData){
 const {supabase}=await soloAdmin();
 const sucursal=texto(fd,"sucursal_id"),base=`/menu/cargar?sucursal=${encodeURIComponent(sucursal)}`;
 const hoy=hoyMX(),{articulos,piezas}=await leerCatalogoMenu(supabase,hoy);
 const cobros=await leerCobros(supabase,sumarDias(hoy,-59),hoy,articulos,piezas,sucursal);
 const faltan=[...new Set(cobros.filter(c=>!c.articulo_id&&c.dodo_id!==null).map(c=>c.dodo_id!))];
 for(let i=0;i<faltan.length;i+=2000){const {error}=await supabase.rpc("crear_menu_articulos",{p_dodo_ids:faltan.slice(i,i+2000)});if(error)redirect(`${base}&error=${encodeURIComponent(error.message)}`);}
 redirect(`${base}&ok=${encodeURIComponent(`${faltan.length} artículos nuevos. Revisa las propuestas.`)}`);
}

export async function guardarCarga(fd:FormData){
 const {supabase}=await soloAdmin();
 const sucursal=texto(fd,"sucursal_id"),base=`/menu/cargar?sucursal=${encodeURIComponent(sucursal)}`;
 const fallo=(t:string):never=>redirect(`${base}&error=${encodeURIComponent(t)}`);
 const desde=texto(fd,"vigente_desde");
 if(!FECHA.test(desde))fallo("Falta la fecha desde la que rigen.");
 const claves=fd.getAll("r").map(String);
 if(claves.length>5000)fallo("Demasiados renglones (máximo 5000). Recarga la página.");
 const renglones=[],malos:string[]=[];
 for(const r of claves){
  const [articulo_id,sucursal_id,canal]=r.split("|"),crudo=texto(fd,`precio_${r}`);
  if(!crudo)continue;
  if(sucursal_id!==sucursal||!esCanal(canal)||!/^\d+(\.\d{1,2})?$/.test(crudo)||!(Number(crudo)>0&&Number(crudo)<100000)){malos.push(`${texto(fd,`nombre_${r}`)||r} (${crudo})`);continue;}
  renglones.push({articulo_id,sucursal_id,canal,precio:Number(crudo),se_vende:true,nota:"Carga inicial desde lo cobrado"});
 }
 if(malos.length)fallo(`Precios inválidos: ${malos.slice(0,5).join(", ")}${malos.length>5?` y ${malos.length-5} más`:""}.`);
 if(!renglones.length)fallo("No hay precios para guardar.");
 const {error}=await supabase.rpc("guardar_menu_precios",{p_vigente:desde,p_renglones:renglones});
 if(error)fallo(error.message);
 revalidatePath("/menu");redirect(`/menu?sucursal=${encodeURIComponent(sucursal)}&ok=${encodeURIComponent(`${renglones.length} precios guardados.`)}`);
}

/** Liga los productos de Uber Eats con artículos del menú. Un campo `liga_<id>` por producto; vacío = sin ligar. Solo se envían los que cambiaron respecto de `antes_<id>`. */
export async function guardarLigasUber(fd:FormData){
 const {supabase}=await soloAdmin();
 const volver=(k:"ok"|"error",t:string):never=>redirect(`/menu/uber?${k}=${encodeURIComponent(t)}`);
 const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 const ligas:{id:number;articulo_id:string|null}[]=[];
 for(const [k,v] of fd.entries()){
  const m=/^liga_(\d+)$/.exec(k);
  if(!m)continue;
  const id=Number(m[1]),valor=String(v).trim(),antes=texto(fd,`antes_${m[1]}`);
  if(!Number.isSafeInteger(id)||id<1||(valor!==""&&!UUID.test(valor)))volver("error","Una liga no es válida. Recarga la página.");
  if(valor!==antes)ligas.push({id,articulo_id:valor===""?null:valor});
 }
 if(!ligas.length)volver("error","No hay cambios que guardar.");
 if(ligas.length>2000)volver("error","Demasiados cambios (máximo 2000). Recarga la página.");
 const {error}=await supabase.rpc("ligar_productos_uber",{p_ligas:ligas});
 if(error)volver("error",error.message);
 revalidatePath("/menu");revalidatePath("/menu/uber");volver("ok",`${ligas.length} productos de Uber actualizados.`);
}
