import type {ReactNode} from "react";
import Link from "next/link";
import {BASE} from "@/lib/ruta";
import {Aviso} from "@/components/Aviso";
import {Pastel} from "@/components/Pastel";
import {BarrasVerticales,type BarraDia} from "@/components/BarrasVerticales";
import {CalendarioVentas} from "@/components/CalendarioVentas";
import {ConInfo} from "@/components/ConInfo";
import {EncabezadoPagina} from "@/components/EncabezadoPagina";
import {Icono} from "@/components/Icono";
import {TarjetaDetalle} from "@/components/TarjetaDetalle";
import {EnVivoAgregador} from "@/components/agregadores/EnVivoAgregador";
import {FiltroAgregador} from "@/components/agregadores/FiltroAgregador";
import {PanelAgregador,type TextosAgregador} from "@/components/agregadores/PanelAgregador";
import {PedidosAgregador} from "@/components/agregadores/PedidosAgregador";
import {ProductosAgregador} from "@/components/agregadores/ProductosAgregador";
import {SemanasAgregador} from "@/components/agregadores/SemanasAgregador";
import {VistasAgregador,vistaAgregador} from "@/components/agregadores/VistasAgregador";
import {obtenerPerfil} from "@/lib/contexto";
import {fechaTexto,hoyCalendarioMX,pesos,pesosRedondos,porcentaje} from "@/lib/formato";
import {puedeImportarVentas,veVentasDeTodas} from "@/lib/roles";
import {hace,productosAgregador,resumenAgregador,semanasAgregador} from "@/lib/ventas/agregador";
import {MAX_DIAS,periodoElegido} from "@/lib/ventas/calculos";
import {mesDe,moverMes} from "@/lib/ventas/calendario";
import {AGREGADORES,deRappi,deUber,diasDelivery,filtrarAgregador,filtroAgregador,horasDelivery,mezclaDelivery,nombreAgregador,unirDiario,type Diario,type Partes} from "@/lib/ventas/delivery";
import {leerTodo} from "@/lib/ventas/paginar";
import {esTurbo,ordenesDesdeDodo,rappiPorTienda} from "@/lib/ventas/rappi";
import {shareRappiPos} from "@/lib/ventas/shareRappi";
import {resumenUber} from "@/lib/ventas/uber";
import {fuenteOrden} from "../rappi/acciones";
import {cargarPedidosAgregadorDodo,cargarRappi,cargarVentaPos,ultimaLecturaRappi,ventaDiariaRappi} from "../rappi/datos";
import {HerramientasRappi} from "../rappi/HerramientasRappi";
import {DescuentosRappi} from "../rappi/PanelRappi";
import {fuenteOrdenUber} from "../uber/acciones";
import {cargarUber,ultimaLecturaUber,ventaDiariaUber} from "../uber/datos";
import {DesgloseUber} from "../uber/DesgloseUber";

const hh=(n:number)=>String(n).padStart(2,"0");
const fechasDe=(desde:string,hasta:string)=>{const l:string[]=[];for(let t=Date.parse(`${desde}T12:00:00Z`);t<=Date.parse(`${hasta}T12:00:00Z`);t+=86400000)l.push(new Date(t).toISOString().slice(0,10));return l;};
const tramos=(p:Partes)=>AGREGADORES.map(a=>({valor:p[a.clave],serie:a.serie}));
const detalleDe=(v:Partes,n:Partes)=>AGREGADORES.filter(a=>n[a.clave]>0).map(a=>`${a.nombre} ${pesos(v[a.clave])}`).join(" · ");
const suma=(p:Partes)=>Math.round((p.rappi+p.turbo+p.uber)*100)/100;
const cuantos=(n:number)=>`${n.toLocaleString("es-MX")} ${n===1?"pedido":"pedidos"}`;

/**
 * Ventas → Delivery: Rappi, Rappi Turbo y Uber Eats juntos, con filtro de agregador, las vistas «Periodo», «Hoy en vivo» y
 * «Semanas», gráficas de venta por día por agregador, mezcla entre agregadores, día de la semana y hora, los productos y
 * una sola lista de pedidos. Con el filtro Rappi o Turbo aparecen abajo las herramientas de Rappi (costos, Excel, cotejo,
 * vínculos, fuente); con Uber Eats, del subtotal al depósito. Reemplaza las pestañas Rappi y Uber Eats (redirigen aquí).
 */
export default async function Delivery({searchParams}:{searchParams:Promise<{mes?:string;desde?:string;hasta?:string;sucursal?:string;vista?:string;agregador?:string;ok?:string;error?:string}>}){
  const {supabase,perfil}=await obtenerPerfil(),q=await searchParams,edita=puedeImportarVentas(perfil.rol);
  const filtro=filtroAgregador(q.agregador),nombre=nombreAgregador(filtro);
  const hoy=hoyCalendarioMX(),vista=vistaAgregador(q.vista),enVivo=vista==="hoy";
  const mes=/^\d{4}-(0[1-9]|1[0-2])$/.test(q.mes??"")&&q.mes!<=hoy.slice(0,7)?q.mes!:hoy.slice(0,7);
  const finMes=new Date(Date.UTC(Number(mes.slice(0,4)),Number(mes.slice(5,7)),0)).toISOString().slice(0,10);
  // «Hoy en vivo» siempre es el día de hoy; «Periodo» usa el calendario.
  const periodo=enVivo?{desde:hoy,hasta:hoy}:periodoElegido(q.desde,q.hasta,{desde:`${mes}-01`,hasta:finMes<hoy?finMes:hoy});
  const {desde,hasta}=periodo;
  const inicio=moverMes(mesDe(hoy),-12),inicioCalendario=`${inicio.anio}-${String(inicio.mes).padStart(2,"0")}-01`;

  const {data:sucursales,error}=await supabase.from("sucursales").select("id,nombre").order("nombre");if(error)throw Error(error.message);
  const sucursal=veVentasDeTodas(perfil.rol)?(sucursales??[]).find(s=>s.id===q.sucursal)?.id??null:perfil.sucursal_id;
  const listaSucursales=veVentasDeTodas(perfil.rol)?sucursales??[]:null,nombreSucursal=sucursal?(sucursales??[]).find(s=>s.id===sucursal)?.nombre:"Todas las sucursales";
  const conFiltro:Record<string,string>=filtro==="todos"?{}:{agregador:filtro};
  const params:Record<string,string>={...(vista!=="periodo"?{vista}:{}),...(sucursal?{sucursal}:{}),...(vista==="periodo"&&(q.desde||q.mes)?{desde,hasta}:{})};
  const filtros=<div className="delivery-filtros"><VistasAgregador ruta="/ventas/delivery" vista={vista} sucursal={sucursal} extra={conFiltro}/><FiltroAgregador filtro={filtro} params={params}/></div>;
  const usaRappi=filtro!=="uber",usaUber=filtro==="todos"||filtro==="uber";
  // Venta por día de lo filtrado: calendario, comparación contra el periodo anterior y semanas.
  const diarioDe=async(d:string,h:string):Promise<Diario>=>{
    const [r,u]=await Promise.all([usaRappi?ventaDiariaRappi(supabase,sucursal,d,h):null,usaUber?ventaDiariaUber(supabase,sucursal,d,h):null]);
    if(filtro==="rappi")return r!.normal;
    if(filtro==="turbo")return r!.turbo;
    if(filtro==="uber")return u!;
    return unirDiario({venta:r!.venta,ordenes:r!.ordenes},u!);
  };

  if(vista==="semanas"){
    const diario=await diarioDe(inicioCalendario,hoy);
    return <><EncabezadoPagina titulo={`Ventas ${nombre}`} descripcion={<>{nombreSucursal} · tendencia por semana completa</>}/>{filtros}
      {listaSucursales&&<EnVivoAgregador ruta="/ventas/delivery" vista="semanas" sucursal={sucursal} sucursales={listaSucursales} ultima={null} nombre={nombre} extra={conFiltro}/>}
      <SemanasAgregador semanas={semanasAgregador(diario,hoy,12)} nombre={nombre} base="Venta" pedido={["pedido","pedidos"]}/></>;
  }

  const herramientas=!enVivo&&(filtro==="rappi"||filtro==="turbo");
  const [rappi,pedidosDodo,uber,diario,ventaPos,ultimaR,ultimaU,dodo,piezas]=await Promise.all([
    usaRappi?cargarRappi(supabase,sucursal,desde,hasta):null,
    usaRappi?cargarPedidosAgregadorDodo(supabase,sucursal,desde,hasta):[],
    usaUber?cargarUber(supabase,sucursal,desde,hasta):[],
    diarioDe(desde<inicioCalendario?desde:inicioCalendario,hoy),
    enVivo?[]:cargarVentaPos(supabase,sucursal,desde,hasta),
    enVivo&&usaRappi?ultimaLecturaRappi(supabase,sucursal):null,
    enVivo&&usaUber?ultimaLecturaUber(supabase,sucursal):null,
    herramientas?leerTodo<{dodo_id:number;nombre:string;categoria:string|null}>((a,b)=>supabase.from("productos_venta").select("dodo_id,nombre,categoria").order("dodo_id").range(a,b)):[],
    herramientas?leerTodo<{rappi_producto_id:number;dodo_id:number;cantidad:number}>((a,b)=>supabase.from("rappi_producto_piezas").select("rappi_producto_id,dodo_id,cantidad").order("rappi_producto_id").order("dodo_id").range(a,b)):[],
  ]);
  const ordenes=rappi?.ordenes??[],agregador=rappi?.agregador??[],dodoRappi=ordenesDesdeDodo(pedidosDodo);
  // Venta: órdenes del portal y, en días capturados en Dodo IS, los pedidos de agregador de Dodo IS. Lista: solo el portal.
  const venta=filtrarAgregador([...ordenes,...dodoRappi].map(deRappi).concat(uber.map(deUber)),filtro);
  const lista=filtrarAgregador(ordenes.map(deRappi).concat(uber.map(deUber)),filtro);
  const porTienda=rappiPorTienda(ordenes,agregador);
  const dias=diasDelivery(venta,filtro==="todos"?porTienda.turbo:undefined),mezcla=mezclaDelivery(dias);
  const r=resumenAgregador(venta),nombres=Object.fromEntries((sucursales??[]).map(s=>[s.id,s.nombre]));
  const turboEstimado=filtro==="turbo"&&porTienda.turbo.some(d=>d.estimado);
  const ultima=[ultimaR,ultimaU].filter((x):x is string=>!!x).sort().at(-1)??null;
  const unDia=desde===hasta;

  // Cuarta cifra: en vivo el último pedido; en el periodo, lo filtrado contra POS (Dodo IS sin el agregador).
  const share=enVivo?null:shareRappiPos({rappi:r.venta,turbo:0,dodo:ventaPos,agregador});
  const segundos=r.ultimo?Math.max(0,(Date.now()-Date.parse(`${r.ultimo.fecha}T${r.ultimo.hora}:00-06:00`))/1000):null;
  const cuarto=enVivo
    ?<div className="indicador"><span className="indicador-etiqueta">Último pedido</span><strong className="indicador-valor">{r.ultimo?r.ultimo.hora:"—"}</strong><span className="indicador-detalle">{segundos===null?"Todavía no hay pedidos sumados hoy.":`Llegó ${hace(segundos)}.`}</span></div>
    :<div className="indicador"><span className="indicador-etiqueta">Share {nombre} vs POS</span><strong className="indicador-valor">{porcentaje(share!.share)}</strong><span className="indicador-detalle">{nombre} {pesosRedondos(share!.rappi)} · POS {pesosRedondos(share!.pos)}</span><span className="indicador-detalle">{nombre} entre {nombre} + POS, con IVA. POS es Dodo IS sin el agregador.</span></div>;

  const textos:TextosAgregador={
    nombre,pedido:["pedido","pedidos"],base:"Venta",acumulado:"Venta acumulada",venta:`Venta ${nombre}`,
    notaVenta:filtro==="uber"?"Subtotal: precio del menú de Uber · con IVA · antes de la promoción del restaurante.":filtro==="todos"?"Rappi: subtotal restaurante (o lo capturado en Dodo IS); Uber Eats: subtotal · con IVA.":"Subtotal restaurante (o lo capturado en Dodo IS) · con IVA.",
    notaPedidos:`${r.enDodo} finalizados marcados como incluidos en Dodo IS no suman.`,
    notaTicket:"Venta entre pedidos que suman.",
    notaPorDia:"Pedidos finalizados del portal de cada agregador y, en los días en que operación captura Rappi en Dodo IS, los pedidos de agregador de Dodo IS.",
    notaEstado:"Incluye los que ya están en Dodo IS. Cancelados y con reclamo no suman a los indicadores de ventas.",
  };

  // Venta por día (o por hora) partida por agregador: solo con «Todos»; con un agregador basta la gráfica de siempre.
  let graficaDia:ReactNode=undefined;
  if(filtro==="todos"){
    const porFecha=new Map(dias.map(d=>[d.fecha,d])),horas=horasDelivery(venta),conHora=[...horas.keys()];
    const barras:BarraDia[]=unDia
      ?(conHora.length?Array.from({length:Math.max(...conHora)-Math.min(...conHora)+1},(_,k)=>Math.min(...conHora)+k):[]).map(h=>{const x=horas.get(h);const total=x?suma(x.venta):0;
        return {clave:String(h),rotulo:`${hh(h)} h`,valor:total,partes:x?tramos(x.venta):undefined,detalle:x?`${hh(h)}:00–${hh(h)}:59 · ${pesos(total)} · ${detalleDe(x.venta,x.pedidos)}`:`${hh(h)}:00–${hh(h)}:59 · sin pedidos`};})
      :fechasDe(desde,hasta<hoy?hasta:hoy).map(f=>{const d=porFecha.get(f);const total=d?suma(d.venta):0,n=d?suma(d.pedidos):0;
        return {clave:f,rotulo:String(Number(f.slice(8))),valor:total,partes:d?tramos(d.venta):undefined,detalle:d?`${fechaTexto(f)} · ${pesos(total)} · ${cuantos(n)} · ${detalleDe(d.venta,d.pedidos)}`:`${fechaTexto(f)} · sin ventas sumadas`};});
    const titulo=unDia?"Venta por hora por agregador":"Venta por día por agregador";
    graficaDia=<section className="seccion tablero-ancha" aria-labelledby="d-diaria">
      <div className="seccion-cabecera"><h2 id="d-diaria">{titulo}</h2>
        <ConInfo titulo={titulo} etiqueta="Cómo leer esto">Venta de los pedidos que suman, apilada por agregador. En los días en que operación captura Rappi en Dodo IS no se distingue Turbo: se estima con la proporción del portal de ese día, como en el tablero de Ventas.</ConInfo></div>
      {r.pedidos?<BarrasVerticales key={`${desde}|${hasta}`} titulo={titulo} dias={barras}/>:<p className="vacio">Sin ventas sumadas en este periodo.</p>}
      <p className="serie-leyenda">{AGREGADORES.map(a=><span key={a.clave} data-serie={a.serie}>{a.nombre}</span>)}</p>
    </section>;
  }
  const mezclaTarjeta=filtro==="todos"&&r.pedidos>0&&<TarjetaDetalle ancho="doble" id="d-mezcla" titulo="Mezcla entre agregadores" resumen={(n=>`${n} ${n===1?"agregador":"agregadores"}`)(AGREGADORES.filter(a=>mezcla.pedidos[a.clave]>0).length)}>
    <div className="delivery-mezcla">
      <Pastel titulo="Venta" partes={AGREGADORES.map(a=>({clave:a.clave,etiqueta:a.nombre,valor:mezcla.venta[a.clave],detalle:pesos(mezcla.venta[a.clave]),serie:a.serie}))}/>
      <Pastel titulo="Pedidos" partes={AGREGADORES.map(a=>({clave:a.clave,etiqueta:a.nombre,valor:mezcla.pedidos[a.clave],detalle:cuantos(mezcla.pedidos[a.clave]),serie:a.serie}))}/>
    </div>
    <ConInfo titulo="Mezcla entre agregadores" etiqueta="Cómo leer esto">Parte de la venta y de los pedidos de delivery que hizo cada agregador en el periodo. Si un agregador tiene más parte de pedidos que de venta, su ticket es más bajo.</ConInfo>
  </TarjetaDetalle>;
  // Órdenes de la tienda de Rappi filtrada (las de Dodo IS no distinguen Turbo y van con la normal).
  const rappiFiltradas=[...ordenes,...dodoRappi].filter(o=>filtro==="turbo"?esTurbo(o):!esTurbo(o));
  const extra=<>{mezclaTarjeta}{(filtro==="rappi"||filtro==="turbo")&&rappiFiltradas.length>0&&<DescuentosRappi ordenes={rappiFiltradas}/>}{filtro==="uber"&&uber.length>0&&<DesgloseUber r={resumenUber(uber)}/>}</>;

  const filtroReporte=new URLSearchParams({desde,hasta,...(sucursal?{sucursal}:{})}).toString();
  const acciones=herramientas?<><Link className="boton boton-secundario" href={`/reporte/rappi?${filtroReporte}`} target="_blank"><Icono nombre="documento"/> Reporte PDF de Rappi</Link>
    <a className="boton boton-secundario" href={`${BASE}/reporte/rappi/excel?${filtroReporte}`} download><Icono nombre="descargar"/> Excel de Rappi</a></>:undefined;
  const marcarRappi={accion:fuenteOrden,marcar:"Marcar como incluida en Dodo IS",volver:"Volver a sumar desde Rappi",confirmarMarcar:"¿Marcar esta orden como incluida en Dodo IS? Dejará de sumar en la venta de Rappi.",confirmarVolver:"¿Volver a sumar esta orden desde Rappi?"};

  return <>
    <EncabezadoPagina titulo={`Ventas ${nombre}`} acciones={acciones} descripcion={<>{nombreSucursal} · {enVivo?"hoy · ":""}{cuantos(r.pedidos)} · <strong>{pesos(r.venta)}</strong></>}/>
    <Aviso ok={q.ok} error={q.error}/>
    {filtros}
    {enVivo
      ?<EnVivoAgregador ruta="/ventas/delivery" sucursal={sucursal} sucursales={listaSucursales} ultima={ultima} nombre={filtro==="todos"?"Rappi y Uber Eats":filtro==="uber"?"Uber Eats":"Rappi"} extra={conFiltro}/>
      :<CalendarioVentas key={`${desde}|${hasta}|${sucursal??""}|${filtro}`} venta={diario.venta} periodo={periodo} hoy={hoy}
        maxDias={MAX_DIAS} sucursal={sucursal} sucursales={listaSucursales} ruta="/ventas/delivery" extra={conFiltro}/>}
    <div className="rappi-titulo"><h2>{enVivo?"Pedidos de hoy":`Pedidos de ${nombre}`}</h2>
      <ConInfo titulo="Delivery" etiqueta="Qué suma">Pedidos que llegan cada 15 minutos de los portales de Rappi (tienda normal y Turbo) y Uber Eats, con un repaso del día anterior en la mañana. Suma el subtotal restaurante de Rappi y el subtotal de Uber Eats de los pedidos finalizados, con IVA. En los días en que operación captura Rappi en Dodo IS, la venta de Rappi sale de Dodo IS y las órdenes del portal quedan para cotejo. Los pedidos de Uber Eats capturados en Dodo IS por el call center no se suman, para no contarlos dos veces.</ConInfo></div>
    {turboEstimado&&<p className="saldo-nota">Hay días del periodo capturados en Dodo IS: ahí Dodo IS no distingue Turbo y sus pedidos no aparecen en este filtro. El tablero de Ventas y el filtro «Todos» estiman Turbo esos días con la proporción del portal.</p>}
    <PanelAgregador pedidos={venta} periodo={periodo} hoy={hoy} diario={diario} textos={textos} comparar={!enVivo} cuarto={cuarto} extra={extra} graficaDia={graficaDia}
      estados={filtro==="uber"?["Finalizado","Cancelado"]:["Finalizado","Cancelado","Con reclamo"]}/>
    <ProductosAgregador id="d-productos" titulo={enVivo?"Lo más vendido hoy":"Productos"} productos={productosAgregador(venta)} limite={15}
      info="Pedidos que suman, de mayor a menor venta (importe del renglón con IVA, con sus opciones). Toca un producto para ver qué opciones eligieron los clientes y cuántas veces."/>
    <PedidosAgregador id="d-pedidos" titulo={enVivo?"Pedidos de hoy":"Pedidos"} pedidos={lista} nombres={nombres} fuente="Fuente del portal" edita={edita} archivo
      info="Pedidos del portal de cada agregador, del más reciente al más antiguo. «Marcar como incluido en Dodo IS» deja de sumarlo aquí cuando operación ya lo capturó en Dodo IS."
      porAgregador={{
        rappi:{nombre:"Rappi",fuente:"Fuente Rappi",cambiar:marcarRappi},
        turbo:{nombre:"Rappi Turbo",fuente:"Fuente Rappi",cambiar:marcarRappi},
        uber:{nombre:"Uber Eats",fuente:"Fuente Uber Eats",cambiar:{accion:fuenteOrdenUber,marcar:"Marcar como incluido en Dodo IS",volver:"Volver a sumar desde Uber Eats",confirmarMarcar:"¿Marcar este pedido como incluido en Dodo IS? Dejará de sumar en la venta de Uber Eats.",confirmarVolver:"¿Volver a sumar este pedido desde Uber Eats?"}},
      }}/>
    {herramientas&&rappi&&<HerramientasRappi ordenes={ordenes} delFiltro={rappiFiltradas} pedidosDodo={dodoRappi} agregador={agregador} catalogo={rappi.catalogo} dodo={dodo} piezas={piezas}
      sucursal={sucursal} sucursales={sucursales??[]} nombres={new Map((sucursales??[]).map(s=>[s.id,s.nombre]))} desde={desde} hasta={hasta} edita={edita}/>}
  </>;
}
