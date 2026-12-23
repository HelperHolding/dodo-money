"use client";
import Link from 'next/link';
import {nombreEstado} from '@/lib/aperturas';
import type {ItemCalendario} from '@/lib/aperturasCalendario';
import type {Visita} from '@/lib/aperturasVisitas';

export type EventoVisita = {visita:Visita;fecha:string;pendientes:{item:ItemCalendario;vencido:boolean}[]};
const corta=(d:string)=>new Intl.DateTimeFormat('es-MX',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(`${d}T00:00:00Z`)).replace('.','');
// Una visita abierta: quién, cuándo y sus pendientes de la obra con su fecha límite real (HD-20).
export function VentanaVisita({evento,nombre,proyecto,hoy}:{evento:EventoVisita;nombre:string;proyecto:string;hoy:string}) {
 const {visita:v,fecha,pendientes}=evento;
 return <div className="ap-visita">
  <p className="ap-nota">{nombre} · {v.hora_inicio}–{v.hora_fin}{fecha<hoy?' · Estado de hoy':''}</p>
  {pendientes.length===0?<p className="ap-nota">Sin pendientes para esta visita.</p>:
  <ul className="ap-dia-tarjetas">{pendientes.map(({item:i,vencido})=><li key={i.id} className="ap-dia-tarjeta" data-tono={vencido?'alerta':undefined}>
   <Link href={`/aperturas/${proyecto}/items/${i.id}`} className="ap-dia-nombre">{vencido&&'! '}{i.nombre}</Link>
   <div className="ap-dia-datos"><span className="ap-estado">{nombreEstado(i)}</span><small>{i.fin?`Vence ${corta(i.fin)}`:'Sin fecha límite'}</small></div>
  </li>)}</ul>}
 </div>;
}
