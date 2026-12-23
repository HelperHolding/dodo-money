"use client";
import {nombreEstado} from '@/lib/aperturas';
import {claveResponsable,cubreDia,MOMENTOS,momentoEnDia,semanaDe,textoSobre,type ItemCalendario,type Momento,type Persona} from '@/lib/aperturasCalendario';
import {acomodarEventos,posicionEnRejilla,type Visita} from '@/lib/aperturasVisitas';
import type {TonoConcepto} from '@/lib/aperturasAkton';
import type {EventoVisita} from './VentanaVisita';

const DIAS=['LUN','MAR','MIÉ','JUE','VIE','SÁB','DOM'];
const HORAS=Array.from({length:14},(_,k)=>7+k); // etiquetas 7:00 … 20:00; la rejilla llega a las 21:00
const conHora=(i:ItemCalendario)=>!!i.hora_inicio&&!!i.hora_fin;
type EventoDia = {clave:string;inicio:string;fin:string;visita?:EventoVisita;item?:ItemCalendario};
type Props = {semana:string;hoy:string;items:ItemCalendario[];personas:Persona[];colorDe:(i:ItemCalendario)=>string;tono:(i:ItemCalendario)=>TonoConcepto;abrirDia:(d:string)=>void;abrirItem:(i:ItemCalendario)=>void;
 visitas:EventoVisita[];abrirVisita:(e:EventoVisita)=>void;colorVisita:(v:Visita)=>string;nombreVisita:(v:Visita)=>string};

// Semana como Google: arriba la franja de «todo el día» (registros sin hora, cada uno en cada día que ocupa) y abajo
// la cuadrícula de 7:00 a 21:00 con visitas y registros con hora; lo que se encima va lado a lado (HD-20).
// En celular la semana se desplaza de lado dentro de su marco, nunca la página.
export function VistaSemana({semana,hoy,items,personas,colorDe,tono,abrirDia,abrirItem,visitas,abrirVisita,colorVisita,nombreVisita}:Props) {
 const ini=new Map(personas.map(p=>[p.clave,p.iniciales])),dias=semanaDe(semana);
 return <div className="ap-gcal-horas-marco">
  <div className="ap-gcal-sem" role="grid" aria-label="Semana"><span className="ap-gcal-horas-esquina" aria-hidden="true"/>{dias.map((c,k)=>{
   const del=items.filter(i=>!conHora(i)).flatMap(i=>{const m=momentoEnDia(i,c.dia);return m?[{i,m}]:[];}).sort((a,b)=>a.i.nombre.localeCompare(b.i.nombre,'es-MX'));
   return <div key={c.dia} className="ap-gcal-sem-col" data-hoy={c.dia===hoy||undefined} role="gridcell">
    <button type="button" className="ap-gcal-sem-cabeza" onClick={()=>abrirDia(c.dia)} aria-label={`Abrir el día ${c.dia}`}>
     <span>{DIAS[k]}</span><b data-hoy={c.dia===hoy||undefined}>{Number(c.dia.slice(8))}</b></button>
    {del.map(({i,m}:{i:ItemCalendario;m:Momento})=>{const color=colorDe(i),t=tono(i);return <button key={i.id} type="button" className="ap-gcal-bloque" data-tono={t}
     style={{background:color,color:textoSobre(color)}} title={`${i.nombre} · ${nombreEstado(i)}`} onClick={()=>abrirItem(i)}>
     <strong>{t==='alerta'&&'! '}{i.nombre}</strong><small>{ini.get(claveResponsable(i))??'—'} · {MOMENTOS[m]}</small></button>;})}
   </div>;})}</div>
  <div className="ap-gcal-horas" role="group" aria-label="Horario de la semana">
   <div className="ap-gcal-horas-etiquetas" aria-hidden="true">{HORAS.map(h=><span key={h} style={{top:`${(h-7)/14*100}%`}}>{h}:00</span>)}</div>
   {dias.map(c=>{
    const delDia:EventoDia[]=[
     ...visitas.filter(e=>e.fecha===c.dia).map(e=>({clave:`v:${e.visita.id}`,inicio:e.visita.hora_inicio,fin:e.visita.hora_fin,visita:e})),
     ...items.filter(i=>conHora(i)&&cubreDia(i,c.dia)).map(i=>({clave:`i:${i.id}`,inicio:i.hora_inicio!,fin:i.hora_fin!,item:i}))];
    const eventos=acomodarEventos(delDia);
    return <div key={c.dia} className="ap-gcal-horas-dia" data-hoy={c.dia===hoy||undefined}>{eventos.map(e=>{
     const pos=posicionEnRejilla(e.inicio,e.fin),{carril,carriles}=e;
     const color=e.visita?colorVisita(e.visita.visita):colorDe(e.item!),t=e.item?tono(e.item):undefined;
     // Fuera de 7–21: se pega al borde y el texto conserva la hora real.
     const vertical=pos.alto===0&&pos.recortadoAbajo?{bottom:0}:{top:`${pos.top}%`,height:`${pos.alto}%`};
     const texto=e.visita?`Visita · ${nombreVisita(e.visita.visita)} · ${e.inicio}–${e.fin} (${e.visita.pendientes.length})`:`${e.inicio}–${e.fin} ${e.item!.nombre}`;
     return <button key={e.clave} type="button" className="ap-gcal-horas-evento" data-visita={e.visita?true:undefined} data-tono={t}
      style={{...vertical,left:`${carril/carriles*100}%`,width:`${100/carriles}%`,background:color,color:textoSobre(color)}}
      title={e.item?`${texto} · ${nombreEstado(e.item)}`:texto} onClick={()=>e.visita?abrirVisita(e.visita):abrirItem(e.item!)}>{t==='alerta'&&'! '}{texto}</button>;})}
    </div>;})}
  </div>
 </div>;
}
