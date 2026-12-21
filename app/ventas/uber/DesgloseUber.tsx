import {BarraApilada} from "@/components/BarraApilada";
import {ConInfo} from "@/components/ConInfo";
import {TarjetaDetalle} from "@/components/TarjetaDetalle";
import {pesos,pesosRedondos,porcentaje} from "@/lib/formato";
import type {resumenUber} from "@/lib/ventas/uber";

/** Del subtotal de Uber Eats a lo que deposita: promoción, comisiones, retenciones y neto (Ventas → Delivery con filtro Uber Eats). */
export function DesgloseUber({r}:{r:ReturnType<typeof resumenUber>}){
  const comisiones=Math.round((r.comision+r.cargoOferta-r.ajusteMarketing)*100)/100,retenciones=Math.round((r.retencionIva+r.retencionIsr)*100)/100;
  const parte=(n:number)=>porcentaje(r.subtotal?n/r.subtotal:null);
  return (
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
}
