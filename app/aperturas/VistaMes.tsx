"use client";
import type {CSSProperties} from 'react';
import {nombreEstado} from '@/lib/aperturas';
import {barrasSemana,esDeUnDia,ocultasPorDia,semanasCalendario,textoSobre,type ItemCalendario} from '@/lib/aperturasCalendario';
import {hhmm,minutos,type Visita} from '@/lib/aperturasVisitas';
import type {TonoConcepto} from '@/lib/aperturasAkton';
import type {EventoVisita} from './VentanaVisita';

const DIAS=['LUN','MAR','MIÉ','JUE','VIE','SÁB','DOM'],LIMITE=4;
const fechaLarga=(d:string)=>new Intl.DateTimeFormat('es-MX',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(`${d}T00:00:00Z`));
type Props = {mes:string;hoy:string;items:ItemCalendario[];colorDe:(i:ItemCalendario)=>string;tono:(i:ItemCalendario)=>TonoConcepto;abrirDia:(dia:string)=>void;abrirItem:(i:ItemCalendario)=>void;abrirMas:(dia:string,ancla:DOMRect)=>void;
 visitas:EventoVisita[];abrirVisita:(e:EventoVisita)=>void;colorVisita:(v:Visita)=>string;nombreVisita:(v:Visita)=>string};

// Mes como Google Calendar: barras de color para lo de varios días, punto + nombre para lo de un día, «N más» si no cabe.
// Las visitas del día van primero, en su propia fila; esa semana cabe una barra menos (HD-20).
export function VistaMes({mes,hoy,items,colorDe,tono,abrirDia,abrirItem,abrirMas,visitas,abrirVisita,colorVisita,nombreVisita}:Props) {
 const delDia=(dia:string)=>visitas.filter(e=>e.fecha===dia).sort((a,b)=>minutos(a.visita.hora_inicio)-minutos(b.visita.hora_inicio));
 return <div className="ap-gcal-mes" role="grid" aria-label="Mes">
  <div className="ap-gcal-mes-cabeza" role="row">{DIAS.map(d=><span key={d} role="columnheader">{d}</span>)}</div>
  {semanasCalendario(mes).map(semana=>{
   const vis=semana.map(c=>delDia(c.dia)),hay=vis.some(v=>v.length>0),limite=hay?LIMITE-1:LIMITE,base=hay?3:2;
   const {barras}=barrasSemana(items,semana),ocultas=ocultasPorDia(barras,semana,limite);
   return <div key={semana[0].dia} className="ap-gcal-semana" role="row" style={{gridTemplateRows:`30px ${hay?'auto ':''}repeat(${limite},22px) 22px`}}>
    {semana.map((c,col)=><div key={c.dia} role="gridcell" className="ap-gcal-dia" data-fuera={!c.delMes||undefined} style={{gridColumn:col+1,gridRow:'1 / -1'}}>
     <button type="button" className="ap-gcal-num" data-hoy={c.dia===hoy||undefined} aria-label={fechaLarga(c.dia)} onClick={()=>abrirDia(c.dia)}>{Number(c.dia.slice(8))}</button>
    </div>)}
    {hay&&vis.map((lista,col)=>lista.length>0&&<div key={`v${col}`} className="ap-gcal-mes-visitas" style={{gridColumn:col+1,gridRow:2}}>
     {lista.map(e=><button key={e.visita.id} type="button" className="ap-gcal-visita" style={{['--ap-c' as string]:colorVisita(e.visita)} as CSSProperties}
      title={`Visita · ${nombreVisita(e.visita)} · ${e.visita.hora_inicio}–${e.visita.hora_fin}`} onClick={()=>abrirVisita(e)}>
      {`${e.visita.hora_inicio} Visita ${nombreVisita(e.visita)} (${e.pendientes.length})`}</button>)}
    </div>)}
    {barras.filter(b=>b.carril<limite).map(b=>{
     const i=b.item,color=colorDe(i),t=tono(i),uno=esDeUnDia(i)&&b.span===1;
     const estilo:CSSProperties=uno?{gridColumn:`${b.col+1} / span 1`,gridRow:b.carril+base,['--ap-c' as string]:color}
      :{gridColumn:`${b.col+1} / span ${b.span}`,gridRow:b.carril+base,background:color,color:textoSobre(color)};
     return <button key={i.id} type="button" className={uno?'ap-gcal-punto':'ap-gcal-evento'} data-tono={t}
      data-antes={b.empiezaAntes||undefined} data-despues={b.sigueDespues||undefined} style={estilo}
      title={`${i.nombre} · ${nombreEstado(i)}${i.responsable?` · ${i.responsable}`:''}`} onClick={()=>abrirItem(i)}>
      {uno&&<span className="ap-gcal-bolita" aria-hidden="true"/>}{t==='alerta'&&<b aria-label="Atención">!</b>}<span>{i.hora_inicio?`${hhmm(i.hora_inicio)} `:''}{i.nombre}</span>
     </button>;})}
    {ocultas.map((n,col)=>n>0&&<button key={col} type="button" className="ap-gcal-mas" style={{gridColumn:col+1,gridRow:limite+base}}
     onClick={e=>abrirMas(semana[col].dia,e.currentTarget.getBoundingClientRect())}>{n} más</button>)}
   </div>;
  })}
 </div>;
}
