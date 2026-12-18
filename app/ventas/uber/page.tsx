import {ConInfo} from "@/components/ConInfo";
import {CalendarioVentas} from "@/components/CalendarioVentas";
import {Aviso} from "@/components/Aviso";
import {BarraApilada} from "@/components/BarraApilada";
import {EncabezadoPagina} from "@/components/EncabezadoPagina";
import {TarjetaDetalle} from "@/components/TarjetaDetalle";
import {PanelAgregador,type TextosAgregador} from "@/components/agregadores/PanelAgregador";
import {PedidosAgregador} from "@/components/agregadores/PedidosAgregador";
import {ProductosAgregador} from "@/components/agregadores/ProductosAgregador";
import {SemanasAgregador} from "@/components/agregadores/SemanasAgregador";
import {EnVivoAgregador} from "@/components/agregadores/EnVivoAgregador";
import {VistasAgregador,vistaAgregador} from "@/components/agregadores/VistasAgregador";
import {MAX_DIAS,periodoElegido} from "@/lib/ventas/calculos";
import {mesDe,moverMes} from "@/lib/ventas/calendario";
import {obtenerPerfil} from "@/lib/contexto";
import {puedeImportarVentas,veVentasDeTodas} from "@/lib/roles";
import {hoyCalendarioMX,pesos,pesosRedondos,porcentaje} from "@/lib/formato";
import {resumenUber} from "@/lib/ventas/uber";
import {desdeUber,hace,productosAgregador,resumenAgregador,semanasAgregador} from "@/lib/ventas/agregador";
import {cargarUber,ultimaLecturaUber,ventaDiariaUber} from "./datos";
import {fuenteOrdenUber} from "./acciones";

const TEXTOS:TextosAgregador={
  nombre:"Uber Eats",pedido:["pedido","pedidos"],base:"Subtotal",venta:"Venta (subtotal)",
  notaVenta:"Precio del menú de Uber · con IVA · antes de la promoción del restaurante.",notaPedidos:"",notaTicket:"Subtotal entre pedidos finalizados.",
  notaPorDia:"Pedidos finalizados del portal Uber Eats Manager. Los pedidos de Uber Eats capturados en Dodo IS por el call center no se suman.",
  notaEstado:"Incluye los marcados como capturados en Dodo IS. Los cancelados no suman a los indicadores de ventas.",
};

/**
 * Ventas de Uber Eats leídas del portal Uber Eats Manager (extractor en el servidor de n8n), con el mismo tablero que
 * Rappi (components/agregadores) y las vistas de la pestaña Rappi de The Coffee: «Periodo», «Hoy en vivo» y «Semanas».
 * La venta es el subtotal del pedido (precio del menú de Uber, con IVA); la promoción que paga el restaurante, las
 * comisiones y las retenciones quedan aparte, y el neto es lo que Uber deposita.
 */
export default async function UberEats({searchParams}:{searchParams:Promise<{mes?:string;desde?:string;hasta?:string;sucursal?:string;vista?:string;ok?:string;error?:string}>}){
  const {supabase,perfil}=await obtenerPerfil(),q=await searchParams,edita=puedeImportarVentas(perfil.rol);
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
  const vistas=<VistasAgregador ruta="/ventas/uber" vista={vista} sucursal={sucursal}/>;
  if(vista==="semanas"){
    const diario=await ventaDiariaUber(supabase,sucursal,inicioCalendario,hoy);
    return <><EncabezadoPagina titulo="Ventas Uber Eats" descripcion={<>{nombreSucursal} · tendencia por semana completa</>}/>{vistas}
      {listaSucursales&&<EnVivoAgregador ruta="/ventas/uber" vista="semanas" sucursal={sucursal} sucursales={listaSucursales} ultima={null} nombre="Uber Eats"/>}
      <SemanasAgregador semanas={semanasAgregador(diario,hoy,12)} nombre="Uber Eats" base="Subtotal" pedido={["pedido","pedidos"]}/></>;
  }

  const [ordenes,diario,ultima]=await Promise.all([
    cargarUber(supabase,sucursal,desde,hasta),
    ventaDiariaUber(supabase,sucursal,desde<inicioCalendario?desde:inicioCalendario,hoy),
    enVivo?ultimaLecturaUber(supabase,sucursal):Promise.resolve(null),
  ]);
  const nombres=Object.fromEntries((sucursales??[]).map(s=>[s.id,s.nombre]));
  const pedidos=ordenes.map(desdeUber),r=resumenUber(ordenes),ra=resumenAgregador(pedidos),productos=productosAgregador(pedidos);
  const comisiones=Math.round((r.comision+r.cargoOferta-r.ajusteMarketing)*100)/100,retenciones=Math.round((r.retencionIva+r.retencionIsr)*100)/100;
  const parte=(n:number)=>porcentaje(r.subtotal?n/r.subtotal:null);
  const textos={...TEXTOS,notaPedidos:`${r.cancelados} cancelados${r.excluidos?` · ${r.excluidos} marcados como capturados en Dodo IS`:""}.`};
  const segundos=ra.ultimo?Math.max(0,(Date.now()-Date.parse(`${ra.ultimo.fecha}T${ra.ultimo.hora}:00-06:00`))/1000):null;
  const cuarto=enVivo
    ?<div className="indicador"><span className="indicador-etiqueta">Último pedido</span><strong className="indicador-valor">{ra.ultimo?ra.ultimo.hora:"—"}</strong><span className="indicador-detalle">{segundos===null?"Todavía no hay pedidos sumados hoy.":`Llegó ${hace(segundos)}.`}</span></div>
    :<div className="indicador"><span className="indicador-etiqueta">Neto que deposita Uber</span><strong className="indicador-valor">{pesosRedondos(r.neto)}</strong><span className="indicador-cambio">{parte(r.neto)} del subtotal</span><span className="indicador-detalle">Después de promoción, comisiones y retenciones.</span></div>;
  const desglose=(
    <TarjetaDetalle id="u-desglose" titulo="Del subtotal al depósito" resumen={pesosRedondos(r.neto)}>
      <BarraApilada titulo="Del subtotal al depósito" partes={[
        {clave:"neto",etiqueta:"Neto que deposita Uber",valor:r.neto,detalle:pesos(r.neto),serie:1},
        {clave:"promo",etiqueta:"Promoción restaurante",valor:r.promo,detalle:pesos(r.promo),serie:"base"},
        {clave:"comisiones",etiqueta:"Comisiones netas",valor:comisiones,detalle:pesos(comisiones),serie:2},
        {clave:"retenciones",etiqueta:"Retenciones IVA e ISR",valor:retenciones,detalle:pesos(retenciones),serie:3},
      ]}/>
      <dl className="pedido-totales">
        <div><dt>Subtotal</dt><dd>{pesos(r.subtotal)}</dd></div>
        <div><dt>Promoción pagada por el restaurante</dt><dd>−{pesos(r.promo)} ({parte(r.promo)})</dd></div>
        <div><dt>Comisión de Uber (15 %)</dt><dd>−{pesos(r.comision)}</dd></div>
        <div><dt>Cargo por oferta</dt><dd>−{pesos(r.cargoOferta)}</dd></div>
        <div><dt>Ajuste de marketing (bonificación)</dt><dd>+{pesos(r.ajusteMarketing)}</dd></div>
        <div className="pedido-total"><dt>Comisiones netas</dt><dd>−{pesos(comisiones)} ({parte(comisiones)})</dd></div>
        <div><dt>Retención de IVA</dt><dd>−{pesos(r.retencionIva)}</dd></div>
        <div><dt>Retención de ISR</dt><dd>−{pesos(r.retencionIsr)}</dd></div>
        {r.otros!==0&&<div><dt>Otros conceptos</dt><dd>{r.otros<0?"−":"+"}{pesos(Math.abs(r.otros))}</dd></div>}
        <div className="pedido-total"><dt>Neto</dt><dd>{pesos(r.neto)}</dd></div>
      </dl>
      <ConInfo titulo="Del subtotal al depósito" etiqueta="Cómo leer esto">Las retenciones de IVA e ISR ({pesos(retenciones)}) son impuestos que Uber entera a cuenta del restaurante: se acreditan, no son gasto. En el P&L la comisión neta va a «Comisiones de agregadores» y la promoción a «Marketing de agregadores».</ConInfo>
    </TarjetaDetalle>
  );

  return <>
    <EncabezadoPagina titulo="Ventas Uber Eats" descripcion={<>{nombreSucursal} · {enVivo?"hoy · ":""}{r.pedidos.toLocaleString("es-MX")} {r.pedidos===1?"pedido":"pedidos"} · <strong>{pesos(r.subtotal)}</strong> de subtotal</>}/>
    <Aviso ok={q.ok} error={q.error}/>
    {vistas}
    {enVivo
      ?<EnVivoAgregador ruta="/ventas/uber" sucursal={sucursal} sucursales={listaSucursales} ultima={ultima} nombre="Uber Eats"/>
      :<CalendarioVentas key={`${desde}|${hasta}|${sucursal??""}`} venta={diario.venta} periodo={periodo} hoy={hoy}
        maxDias={MAX_DIAS} sucursal={sucursal} sucursales={listaSucursales} ruta="/ventas/uber"/>}
    <div className="rappi-titulo"><h2>{enVivo?"Pedidos de hoy":"Pedidos del portal"}</h2>
      <ConInfo titulo="Pedidos del portal" etiqueta="Qué suma de Uber Eats">Pedidos que llegan del portal Uber Eats Manager cada 15 minutos, con un repaso del día anterior a las 6:45. La venta es el subtotal (precio del menú de Uber, con IVA) de los pedidos finalizados. Los pedidos de Uber Eats que operación captura en Dodo IS por el call center no se suman, para no contarlos dos veces.</ConInfo></div>
    <PanelAgregador pedidos={pedidos} periodo={periodo} hoy={hoy} diario={diario} textos={textos} estados={["Finalizado","Cancelado"]} comparar={!enVivo} cuarto={cuarto} extra={desglose}/>
    <ProductosAgregador id="u-productos" titulo={enVivo?"Lo más vendido hoy":"Productos"} productos={productos} limite={15}
      info="Pedidos que suman, de mayor a menor venta (importe del renglón con IVA, con sus opciones). Toca un producto para ver qué opciones eligieron los clientes y cuántas veces."/>
    <PedidosAgregador id="u-pedidos" titulo={enVivo?"Pedidos de hoy":"Pedidos"} pedidos={pedidos} nombres={nombres} fuente="Fuente Uber Eats" edita={edita}
      cambiar={{accion:fuenteOrdenUber,marcar:"Marcar como incluido en Dodo IS",volver:"Volver a sumar desde Uber Eats",confirmarMarcar:"¿Marcar este pedido como incluido en Dodo IS? Dejará de sumar en la venta de Uber Eats.",confirmarVolver:"¿Volver a sumar este pedido desde Uber Eats?"}}/>
  </>;
}
