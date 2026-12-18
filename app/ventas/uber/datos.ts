import type {SupabaseClient} from "@supabase/supabase-js";
import {leerTodo} from "@/lib/ventas/paginar";
import {diasUber,type UberGuardada} from "@/lib/ventas/uber";
import type {VentaDia} from "@/lib/ventas/calculos";

/** Pedidos de Uber Eats del periodo con sus productos (los manda el extractor del portal; no hay carga por Excel). */
export async function cargarUber(supabase:SupabaseClient,sucursal:string|null,desde:string,hasta:string):Promise<UberGuardada[]>{
  const ordenes=await leerTodo<UberGuardada>((a,b)=>{
    let c=supabase.from("uber_ordenes").select("*,uber_lineas(*)").gte("fecha",desde).lte("fecha",hasta);
    if(sucursal)c=c.eq("sucursal_id",sucursal);
    return c.order("uber_id").range(a,b).returns<UberGuardada[]>();
  });
  for(const o of ordenes){
    o.uber_lineas.sort((x,y)=>x.linea-y.linea);
    // Un pedido con productos debe cuadrar con su subtotal (la migración lo exige al importar): si no, la lectura se cortó.
    if(o.uber_lineas.length&&Math.round(o.uber_lineas.reduce((n,p)=>n+Number(p.importe),0)*100)!==Math.round(Number(o.subtotal)*100))throw Error(`No se pudo cargar todo el detalle Uber Eats de ${o.pedido}.`);
  }
  return ordenes;
}

/** Cuándo llegó por última vez un pedido del portal (para «Hoy en vivo»); null si nunca. */
export async function ultimaLecturaUber(supabase:SupabaseClient,sucursal:string|null):Promise<string|null>{
  let c=supabase.from("uber_ordenes").select("registrado_en");
  if(sucursal)c=c.eq("sucursal_id",sucursal);
  const {data,error}=await c.order("registrado_en",{ascending:false}).limit(1);
  if(error)throw Error(error.message);
  return (data?.[0]?.registrado_en as string|undefined)??null;
}

/** Subtotal y pedidos por día (solo los que suman), para el calendario y la comparación con el periodo anterior. */
export async function ventaDiariaUber(supabase:SupabaseClient,sucursal:string|null,desde:string,hasta:string){
  const filas=await leerTodo<{uber_id:string;fecha:string;subtotal:number|string}>((a,b)=>{
    let c=supabase.from("uber_ordenes").select("uber_id,fecha,subtotal").eq("estado","Finalizado").eq("sumar",true).gte("fecha",desde).lte("fecha",hasta);
    if(sucursal)c=c.eq("sucursal_id",sucursal);
    return c.order("uber_id").range(a,b);
  });
  const venta:Record<string,number>={},ordenes:Record<string,number>={};
  for(const f of filas){venta[f.fecha]=Math.round(((venta[f.fecha]??0)+Number(f.subtotal))*100)/100;ordenes[f.fecha]=(ordenes[f.fecha]??0)+1;}
  return {venta,ordenes};
}

/** Días de venta de Uber Eats del periodo (solo los pedidos que suman), para los totales de Ventas. */
export async function diasUberPeriodo(supabase:SupabaseClient,sucursal:string|null,desde:string,hasta:string):Promise<VentaDia[]>{
  const filas=await leerTodo<{uber_id:string;sucursal_id:string;fecha:string;estado:string;sumar:boolean;subtotal:number|string}>((a,b)=>{
    let c=supabase.from("uber_ordenes").select("uber_id,sucursal_id,fecha,estado,sumar,subtotal").eq("estado","Finalizado").eq("sumar",true).gte("fecha",desde).lte("fecha",hasta);
    if(sucursal)c=c.eq("sucursal_id",sucursal);
    return c.order("uber_id").range(a,b);
  });
  return diasUber(filas);
}

/** Pedidos del periodo sin productos (solo montos), para el P&L. */
export async function cargarUberMontos(supabase:SupabaseClient,sucursal:string|null,desde:string,hasta:string):Promise<UberGuardada[]>{
  const filas=await leerTodo<Omit<UberGuardada,"uber_lineas">>((a,b)=>{
    let c=supabase.from("uber_ordenes").select("uber_id,pedido,tienda_id,sucursal_id,fecha,hora,estado,subtotal,promo_restaurante,comision,cargo_oferta,ajuste_marketing,retencion_iva,retencion_isr,otros,neto,conceptos,sumar,archivo,registrado_en").gte("fecha",desde).lte("fecha",hasta);
    if(sucursal)c=c.eq("sucursal_id",sucursal);
    return c.order("uber_id").range(a,b).returns<Omit<UberGuardada,"uber_lineas">[]>();
  });
  return filas.map(o=>({...o,uber_lineas:[]}));
}
