import type {SupabaseClient} from "@supabase/supabase-js";
import {PREFIJO_EN_VIVO,aplicarFuenteDodo,claveDia,diasConAgregador,esTurbo,type AgregadorDodo,type PedidoAgregadorDodo,type RappiGuardada,type CatalogoRappi} from "@/lib/ventas/rappi";
import {leerTodo} from "@/lib/ventas/paginar";
import {resolverPiezasRappi} from "@/lib/ventas/rappiPiezas";
import type {VentaDiaSucursal} from "@/lib/ventas/shareRappi";
/** Solo órdenes del portal en vivo: las subidas por Excel no cuadraban y quedan fuera de esta página. */
const EN_VIVO=`${PREFIJO_EN_VIVO}%`;

/** Venta de agregador que ya trae Dodo IS por sucursal y día (desglose «agregador»). */
export async function cargarAgregadorDodo(supabase:SupabaseClient,sucursal:string|null,desde:string,hasta:string):Promise<AgregadorDodo[]>{
  const filas=await leerTodo<{pedidos:number|string;total:number|string;ventas_dia:{sucursal_id:string;fecha:string}}>((a,b)=>{
    let c=supabase.from("ventas_dia_desglose").select("ventas_dia_id,pedidos,total,ventas_dia!inner(sucursal_id,fecha)").eq("tipo","agregador").gte("ventas_dia.fecha",desde).lte("ventas_dia.fecha",hasta);
    if(sucursal)c=c.eq("ventas_dia.sucursal_id",sucursal);
    return c.order("ventas_dia_id").range(a,b).returns<{pedidos:number|string;total:number|string;ventas_dia:{sucursal_id:string;fecha:string}}[]>();
  });
  return filas.map(f=>({sucursal_id:f.ventas_dia.sucursal_id,fecha:f.ventas_dia.fecha,pedidos:Number(f.pedidos),total:Number(f.total)}));
}

/** Venta total de Dodo IS por sucursal y día (con IVA), para el share de Rappi contra POS. */
export async function cargarVentaPos(supabase:SupabaseClient,sucursal:string|null,desde:string,hasta:string):Promise<VentaDiaSucursal[]>{
  const filas=await leerTodo<{sucursal_id:string;fecha:string;total:number|string}>((a,b)=>{
    let c=supabase.from("ventas_dia").select("sucursal_id,fecha,total").gte("fecha",desde).lte("fecha",hasta);
    if(sucursal)c=c.eq("sucursal_id",sucursal);
    return c.order("sucursal_id").order("fecha").range(a,b);
  });
  return filas.map(f=>({sucursal_id:f.sucursal_id,fecha:f.fecha,total:Number(f.total)}));
}

/** Pedidos de agregador capturados en Dodo IS (entregados), con sus productos, para la página de Rappi. */
export async function cargarPedidosAgregadorDodo(supabase:SupabaseClient,sucursal:string|null,desde:string,hasta:string):Promise<PedidoAgregadorDodo[]>{
  return leerTodo<PedidoAgregadorDodo>((a,b)=>{
    let c=supabase.from("pedidos").select("dodo_id,sucursal_id,fecha,hora,total,total_sin_descuento,agregador,pedido_productos(renglon,nombre,precio,precio_sin_descuento,dodo_id)")
      .not("agregador","is",null).eq("estado","entregado").gte("fecha",desde).lte("fecha",hasta);
    if(sucursal)c=c.eq("sucursal_id",sucursal);
    return c.order("dodo_id").range(a,b).returns<PedidoAgregadorDodo[]>();
  });
}

/**
 * Órdenes del portal del periodo. Las de días en que Dodo IS ya trae venta de agregador llegan con sumar=false y
 * enDodo=true: Dodo IS es la fuente de esos días y Rappi solo coteja (ver cotejoRappiDodo).
 */
export async function cargarRappi(supabase:SupabaseClient,sucursal:string|null,desde:string,hasta:string){
  const [ordenes,leido,agregador,piezas,productos]=await Promise.all([
    leerTodo<RappiGuardada>((a,b)=>{let c=supabase.from("rappi_ordenes").select("*,rappi_lineas(*)").like("archivo",EN_VIVO).gte("fecha",desde).lte("fecha",hasta);if(sucursal)c=c.eq("sucursal_id",sucursal);return c.order("rappi_id").range(a,b).returns<RappiGuardada[]>();}),
    leerTodo<CatalogoRappi>((a,b)=>supabase.from("rappi_productos").select("id,clave,nombre,dodo_id").order("id").range(a,b).returns<CatalogoRappi[]>()),
    cargarAgregadorDodo(supabase,sucursal,desde,hasta),
    leerTodo<{rappi_producto_id:number;dodo_id:number;cantidad:number}>((a,b)=>supabase.from("rappi_producto_piezas").select("rappi_producto_id,dodo_id,cantidad").order("rappi_producto_id").order("dodo_id").range(a,b)),
    leerTodo<{dodo_id:number;nombre:string}>((a,b)=>supabase.from("productos_venta").select("dodo_id,nombre").order("dodo_id").range(a,b)),
  ]);
  // Piezas de cada producto para costearlo: a mano, vínculo simple o armadas del nombre (ver resolverPiezasRappi).
  const catalogo:CatalogoRappi[]=resolverPiezasRappi(leido,piezas,productos);
  for(const o of ordenes)if(Math.round(o.rappi_lineas.reduce((n,p)=>n+Number(p.importe),0)*100)!==Math.round(Number(o.bruto)*100))throw Error(`No se pudo cargar todo el detalle Rappi de ${o.rappi_id}.`);
  return {ordenes:aplicarFuenteDodo(ordenes,diasConAgregador(agregador)),catalogo,agregador};
}

/** Cuándo llegó por última vez una orden del portal (para «Hoy en vivo»); null si nunca. */
export async function ultimaLecturaRappi(supabase:SupabaseClient,sucursal:string|null):Promise<string|null>{
  let c=supabase.from("rappi_ordenes").select("registrado_en").like("archivo",EN_VIVO);
  if(sucursal)c=c.eq("sucursal_id",sucursal);
  const {data,error}=await c.order("registrado_en",{ascending:false}).limit(1);
  if(error)throw Error(error.message);
  return (data?.[0]?.registrado_en as string|undefined)??null;
}

/** Solo importes y órdenes por día: navegar el calendario no carga conceptos fuera del periodo elegido. Las órdenes
 * por día dan el ticket del periodo anterior para comparar. Los días que Dodo IS ya cubre toman la venta de agregador
 * de Dodo IS en lugar del portal. */
export async function ventaDiariaRappi(supabase:SupabaseClient,sucursal:string|null,desde:string,hasta:string){
  const [ordenes,agregador]=await Promise.all([
    leerTodo<{sucursal_id:string;tienda_id:string;fecha:string;subtotal_restaurante:number|string}>((a,b)=>{
      let c=supabase.from("rappi_ordenes").select("sucursal_id,tienda_id,fecha,subtotal_restaurante").eq("estado","Finalizado").eq("sumar",true).like("archivo",EN_VIVO).gte("fecha",desde).lte("fecha",hasta);
      if(sucursal)c=c.eq("sucursal_id",sucursal);
      return c.order("rappi_id").range(a,b);
    }),
    cargarAgregadorDodo(supabase,sucursal,desde,hasta),
  ]);
  const cubiertos=diasConAgregador(agregador);
  // También por tienda (filtro de Ventas → Delivery): en días de Dodo IS no se distingue Turbo y todo va a la normal.
  const tiendas={todas:{centavos:{} as Record<string,number>,cuantas:{} as Record<string,number>},normal:{centavos:{} as Record<string,number>,cuantas:{} as Record<string,number>},turbo:{centavos:{} as Record<string,number>,cuantas:{} as Record<string,number>}};
  const sumar=(t:keyof typeof tiendas,fecha:string,monto:number,n:number)=>{const x=tiendas[t];x.centavos[fecha]=(x.centavos[fecha]??0)+monto;x.cuantas[fecha]=(x.cuantas[fecha]??0)+n;};
  for(const o of ordenes){if(cubiertos.has(claveDia(o.sucursal_id,o.fecha)))continue;const m=Math.round(Number(o.subtotal_restaurante)*100);sumar("todas",o.fecha,m,1);sumar(esTurbo(o)?"turbo":"normal",o.fecha,m,1);}
  for(const d of agregador){if(!(Number(d.total)>0))continue;const m=Math.round(Number(d.total)*100);sumar("todas",d.fecha,m,Number(d.pedidos));sumar("normal",d.fecha,m,Number(d.pedidos));}
  const diario=(t:keyof typeof tiendas)=>({venta:Object.fromEntries(Object.entries(tiendas[t].centavos).map(([dia,monto])=>[dia,monto/100])),ordenes:tiendas[t].cuantas});
  return {...diario("todas"),normal:diario("normal"),turbo:diario("turbo")};
}
