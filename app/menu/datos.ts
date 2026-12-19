import type {SupabaseClient} from "@supabase/supabase-js";
import {redirect} from "next/navigation";
import {obtenerPerfil} from "@/lib/contexto";
import {hoyMX} from "@/lib/formato";
import {leerTodo} from "@/lib/ventas/paginar";
import {costoVigente} from "@/lib/ventas/calculos";
import {puedeImportarVentas,puedeVerVentas,veVentasDeTodas} from "@/lib/roles";
import type {Canal} from "@/lib/menu/canales";
import type {PrecioMenu} from "@/lib/menu/vigente";
import {costoCombo,type PiezaCombo} from "@/lib/menu/combos";
import {cobrosDodo,cobrosRappi,cobrosUber,normalizarNombre,type Cobro,type LineaDodo,type LineaRappi,type LineaUber} from "@/lib/menu/cobros";
export type ArticuloMenu={id:string;nombre:string;tipo:"producto"|"combo";seccion:string;dodo_id:number|null;nombre_dodo:string|null;activo:boolean;orden:number};
/** Secciones del menú en el orden de las pantallas: [clave guardada, título]. */
export const SECCIONES:[string,string][]=[["pizzas","Pizzas"],["combos","Combos"],["snacks","Snacks"],["postres","Postres"],["dips","Dips"],["bebidas","Bebidas"],["otros","Otros"]];
export type PiezaMenu=PiezaCombo&{articulo_id:string};

/** Perfil, permisos y sucursal elegida. Gerente: siempre la suya y sin costos. */
export async function contextoMenu(sucursalPedida?:string){
 const {supabase,perfil}=await obtenerPerfil();
 if(!puedeVerVentas(perfil.rol))redirect("/");
 const todas=veVentasDeTodas(perfil.rol);
 const {data:sucursales,error}=await supabase.from("sucursales").select("id,nombre").order("nombre");
 if(error)throw new Error(`No se pudieron leer las sucursales: ${error.message}`);
 const visibles=(sucursales??[]).filter(s=>todas||s.id===perfil.sucursal_id);
 const sucursalId=visibles.find(s=>s.id===sucursalPedida)?.id??visibles.find(s=>/la calma/i.test(s.nombre))?.id??visibles[0]?.id;
 if(!sucursalId)redirect("/");
 return {supabase,perfil,hoy:hoyMX(),verCostos:todas,edita:puedeImportarVentas(perfil.rol),sucursales:visibles,sucursalId};
}
export type ContextoMenu=Awaited<ReturnType<typeof contextoMenu>>;

export async function leerCatalogoMenu(supabase:SupabaseClient,hoy:string){
 type Costo={dodo_id:number;costo:number;vigente_desde:string};
 const [articulos,piezas,precios,costosFilas]=await Promise.all([
  leerTodo<ArticuloMenu>((a,b)=>supabase.from("menu_articulos").select("id,nombre,tipo,seccion,dodo_id,nombre_dodo,activo,orden").order("seccion").order("orden").order("nombre").order("id").range(a,b)),
  leerTodo<PiezaMenu>((a,b)=>supabase.from("menu_combo_piezas").select("articulo_id,grupo,dodo_id,cantidad").order("articulo_id").order("grupo").order("dodo_id").range(a,b)),
  leerTodo<PrecioMenu>((a,b)=>supabase.from("menu_precios").select("articulo_id,sucursal_id,canal,precio,se_vende,vigente_desde,nota").order("id").range(a,b)),
  leerTodo<Costo>((a,b)=>supabase.from("costos_producto").select("dodo_id,costo,vigente_desde").lte("vigente_desde",hoy).order("dodo_id").order("vigente_desde").range(a,b)),
 ]);
 const porProducto=new Map<number,Costo[]>();for(const c of costosFilas)porProducto.set(c.dodo_id,[...(porProducto.get(c.dodo_id)??[]),c]);
 const costos=new Map<number,number|null>();for(const [id,lista] of porProducto){const v=costoVigente(lista,hoy);costos.set(id,v?Number(v.costo):null);}
 return {articulos,piezas,precios:precios.map(p=>({...p,precio:p.precio===null?null:Number(p.precio)})),costos};
}

export function costoArticulo(a:ArticuloMenu,piezas:readonly PiezaMenu[],costos:ReadonlyMap<number,number|null>){
 if(a.tipo==="producto")return a.dodo_id===null?null:costos.get(a.dodo_id)??null;
 return costoCombo(piezas.filter(p=>p.articulo_id===a.id),costos).costo;
}

/** Cobros de Dodo IS, Rappi y Uber Eats en el periodo; una lectura paginada por fuente, sin consultas por artículo.
 * `sucursal` limita la lectura a esa sucursal (en la consulta, no en memoria).
 * `piezas` (de leerCatalogoMenu) da el tamaño de cada combo para separar instancias repetidas en un pedido. */
export async function leerCobros(supabase:SupabaseClient,desde:string,hasta:string,articulos:readonly ArticuloMenu[],piezas:readonly PiezaMenu[],sucursal?:string):Promise<Cobro[]>{
 const porDodo=new Map(articulos.filter(a=>a.tipo==="producto"&&a.dodo_id!==null).map(a=>[a.dodo_id!,a.id]));
 const combos=new Map(articulos.filter(a=>a.nombre_dodo).map(a=>[normalizarNombre(a.nombre_dodo!),a.id]));
 // Piezas por instancia de combo = Σ de la cantidad de cada grupo (todas las opciones de un grupo comparten cantidad).
 const grupos=new Map<string,Map<number,number>>();
 for(const p of piezas){const g=grupos.get(p.articulo_id)??new Map<number,number>();g.set(p.grupo,Number(p.cantidad));grupos.set(p.articulo_id,g);}
 const piezasPorCombo=new Map<string,number>();
 for(const [id,g] of grupos){const total=[...g.values()].reduce((s,n)=>s+n,0);if(total>=1)piezasPorCombo.set(id,total);}
 const [dodo,rappi,tiendas,productos,uber,productosUber]=await Promise.all([
  leerTodo<LineaDodo>((a,b)=>{let q=supabase.from("pedido_productos").select("pedido_id,dodo_id,nombre,precio_sin_descuento,combo,pedidos!inner(sucursal_id,fecha,hora,tipo,estado,agregador,origen)")
   .gte("pedidos.fecha",desde).lte("pedidos.fecha",hasta).is("pedidos.agregador",null).eq("pedidos.estado","entregado").order("pedido_id").order("renglon");if(sucursal)q=q.eq("pedidos.sucursal_id",sucursal);return q.range(a,b).returns<LineaDodo[]>();}),
  leerTodo<LineaRappi>((a,b)=>{let q=supabase.from("rappi_lineas").select("rappi_id,producto_id,nombre,cantidad,importe,rappi_ordenes!inner(sucursal_id,fecha,hora,estado,tienda_id)")
   .gte("rappi_ordenes.fecha",desde).lte("rappi_ordenes.fecha",hasta).eq("rappi_ordenes.estado","Finalizado").order("rappi_id").order("linea");if(sucursal)q=q.eq("rappi_ordenes.sucursal_id",sucursal);return q.range(a,b).returns<LineaRappi[]>();}),
  leerTodo<{id:string;canal:Canal}>((a,b)=>supabase.from("rappi_tiendas").select("id,canal").order("id").range(a,b)),
  leerTodo<{id:number;dodo_id:number|null;menu_articulo_id:string|null}>((a,b)=>supabase.from("rappi_productos").select("id,dodo_id,menu_articulo_id").order("id").range(a,b)),
  leerTodo<LineaUber>((a,b)=>{let q=supabase.from("uber_lineas").select("uber_id,linea,producto_id,nombre,cantidad,importe,uber_ordenes!inner(sucursal_id,fecha,hora,estado)")
   .gte("uber_ordenes.fecha",desde).lte("uber_ordenes.fecha",hasta).eq("uber_ordenes.estado","Finalizado").order("uber_id").order("linea");if(sucursal)q=q.eq("uber_ordenes.sucursal_id",sucursal);return q.range(a,b).returns<LineaUber[]>();}),
  leerTodo<{id:number;menu_articulo_id:string|null}>((a,b)=>supabase.from("uber_productos").select("id,menu_articulo_id").order("id").range(a,b)),
 ]);
 return [...cobrosDodo(dodo,porDodo,combos,piezasPorCombo),
  ...cobrosRappi(rappi,new Map(tiendas.map(t=>[t.id,t.canal])),new Map(productos.map(p=>[Number(p.id),{dodo_id:p.dodo_id,menu_articulo_id:p.menu_articulo_id}])),porDodo),
  ...cobrosUber(uber,new Map(productosUber.map(p=>[Number(p.id),{menu_articulo_id:p.menu_articulo_id}])))];
}

/** ¿Ya está marcada la tienda de Rappi Turbo? Mientras no, los pedidos de Turbo se cuentan como Full Service. */
export async function turboMarcado(supabase:SupabaseClient):Promise<boolean>{
 const {data,error}=await supabase.from("rappi_tiendas").select("id").eq("canal","rappi_turbo").limit(1);
 if(error)throw new Error(`No se pudo consultar las tiendas de Rappi: ${error.message}`);
 return (data??[]).length>0;
}
