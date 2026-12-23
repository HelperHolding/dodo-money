"use client";
import {useEffect,useRef,type CSSProperties} from 'react';
import {Icono} from '@/components/Icono';
import {nombreEstado} from '@/lib/aperturas';
import {cubreDia,esDeUnDia,type ItemCalendario} from '@/lib/aperturasCalendario';
import {hhmm,minutos,type Visita} from '@/lib/aperturasVisitas';
import type {TonoConcepto} from '@/lib/aperturasAkton';
import type {EventoVisita} from './VentanaVisita';

type Props = {dia:string;ancla:DOMRect;items:ItemCalendario[];colorDe:(i:ItemCalendario)=>string;tono:(i:ItemCalendario)=>TonoConcepto;abrirItem:(i:ItemCalendario)=>void;cerrar:()=>void;
 visitas:EventoVisita[];abrirVisita:(e:EventoVisita)=>void;colorVisita:(v:Visita)=>string;nombreVisita:(v:Visita)=>string};
// Tarjeta flotante del día («N más»), como Google: día y número grandes, las visitas del día arriba y la lista completa; se cierra con ✕ o Esc.
export function TarjetaDia({dia,ancla,items,colorDe,tono,abrirItem,cerrar,visitas,abrirVisita,colorVisita,nombreVisita}:Props) {
 const caja=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const tecla=(e:KeyboardEvent)=>{if(e.key==='Escape')cerrar();};
  // Como Google: un clic fuera de la tarjeta la cierra.
  const fuera=(e:MouseEvent)=>{if(caja.current&&!caja.current.contains(e.target as Node))cerrar();};
  window.addEventListener('keydown',tecla);document.addEventListener('mousedown',fuera);caja.current?.focus();
  return ()=>{window.removeEventListener('keydown',tecla);document.removeEventListener('mousedown',fuera);};
 },[cerrar]);
 const del=items.filter(i=>cubreDia(i,dia)).sort((a,b)=>a.nombre.localeCompare(b.nombre,'es-MX'));
 const vis=visitas.filter(e=>e.fecha===dia).sort((a,b)=>minutos(a.visita.hora_inicio)-minutos(b.visita.hora_inicio));
 const ancho=260,izq=Math.max(8,Math.min(ancla.left+ancla.width/2-ancho/2,window.innerWidth-ancho-8)),arriba=Math.max(8,Math.min(ancla.top-120,window.innerHeight-420));
 const d=new Date(`${dia}T00:00:00Z`);
 return <div ref={caja} tabIndex={-1} role="dialog" aria-label={`Tareas del ${dia}`} className="ap-gcal-tarjeta" style={{left:izq,top:arriba,width:ancho}}>
  <button type="button" className="ap-gcal-tarjeta-cerrar" aria-label="Cerrar" onClick={cerrar}><Icono nombre="cerrar" tamano={18}/></button>
  <p className="ap-gcal-tarjeta-dia">{new Intl.DateTimeFormat('es-MX',{weekday:'short',timeZone:'UTC'}).format(d).replace('.','').toUpperCase()}</p>
  <p className="ap-gcal-tarjeta-num">{d.getUTCDate()}</p>
  {vis.length>0&&<div className="ap-gcal-mes-visitas">{vis.map(e=><button key={e.visita.id} type="button" className="ap-gcal-visita" style={{['--ap-c' as string]:colorVisita(e.visita)} as CSSProperties}
   onClick={()=>{cerrar();abrirVisita(e);}}>{`${e.visita.hora_inicio} Visita ${nombreVisita(e.visita)} (${e.pendientes.length})`}</button>)}</div>}
  <ul>{del.map(i=>{const c=colorDe(i),t=tono(i);return <li key={i.id}><button type="button" data-tono={t} onClick={()=>{cerrar();abrirItem(i);}} title={nombreEstado(i)}>
   <span className={esDeUnDia(i)?'ap-gcal-bolita':'ap-gcal-tira'} style={{background:c}} aria-hidden="true"/>{t==='alerta'&&<b>!</b>}<span>{i.hora_inicio?`${hhmm(i.hora_inicio)} `:''}{i.nombre}</span></button></li>;})}</ul>
 </div>;
}
