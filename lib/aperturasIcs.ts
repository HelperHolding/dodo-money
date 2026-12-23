// Calendario .ics de un responsable (HD-20): visitas semanales, registros con hora y fechas límite.
// RFC 5545: CRLF, escapes y líneas plegadas a 75 octetos. Zona America/Mexico_City (UTC-6 fijo desde 2022).
// @ts-expect-error Node strip-types requiere extensión explícita.
import {fechasVisita,pendientesDeVisita,type Visita} from './aperturasVisitas.ts';

export type DatosIcs = {responsable:string;
 visitas:{id:string;proyecto_id:string;sucursal:string|null;dia_semana:number;hora_inicio:string;hora_fin:string;desde:string|null;hasta:string|null}[];
 items:{id:string;proyecto_id:string;sucursal:string|null;clave:string;nombre:string;estado:string;inicio:string|null;fin:string|null;hora_inicio:string|null;hora_fin:string|null}[]};

const TZ='America/Mexico_City',BYDAY=['','MO','TU','WE','TH','FR','SA','SU'],LIMITE_LISTA=50,HORIZONTE_DIAS=400;
export const escaparIcs = (t:string) => t.replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');
// Pliega a 75 octetos UTF-8 por línea (las continuaciones llevan un espacio inicial, de ahí 74), sin partir caracteres.
export function plegarIcs(linea:string):string {
 const partes:string[]=[];let actual='',bytes=0,limite=75;
 for(const c of linea){const b=Buffer.byteLength(c,'utf8');if(bytes+b>limite){partes.push(actual);actual='';bytes=0;limite=74;}actual+=c;bytes+=b;}
 partes.push(actual);return partes.join('\r\n ');
}
const fecha=(d:string)=>d.replace(/-/g,'');
const local=(d:string,h:string)=>`${fecha(d)}T${h.replace(':','')}00`;
const sumarDias=(d:string,n:number)=>new Date(Date.parse(`${d}T00:00:00Z`)+n*864e5).toISOString().slice(0,10);
// Fin del día local (23:59:59 en UTC-6) expresado en UTC: así no se pierden ocurrencias de la tarde-noche del último día.
const finDiaUtc=(d:string)=>`${fecha(sumarDias(d,1))}T055959Z`;
const sello=(t:Date)=>t.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
const corta=(d:string)=>new Intl.DateTimeFormat('es-MX',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(`${d}T00:00:00Z`)).replace('.','');

export function generarIcs(d:DatosIcs,ahora:Date,hoy:string):string {
 const l:string[]=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Dodo MX//Aperturas//ES','CALSCALE:GREGORIAN','METHOD:PUBLISH',
  `X-WR-CALNAME:${escaparIcs(`Aperturas · ${d.responsable}`)}`,`X-WR-TIMEZONE:${TZ}`,
  'BEGIN:VTIMEZONE',`TZID:${TZ}`,'BEGIN:STANDARD','DTSTART:19700101T000000','TZOFFSETFROM:-0600','TZOFFSETTO:-0600','TZNAME:CST','END:STANDARD','END:VTIMEZONE'];
 const st=sello(ahora);
 for(const v of d.visitas){
  const visita:Visita={...v,responsable_id:'r',activo:true};
  // Primera fecha válida: desde la vigencia (o desde hoy si no tiene) en adelante; sin fechas válidas no hay evento.
  const inicio=v.desde??hoy,[primera]=fechasVisita(visita,inicio,v.hasta??sumarDias(hoy,HORIZONTE_DIAS));
  if(!primera)continue;
  const pend=pendientesDeVisita(visita,hoy,d.items.filter(i=>i.proyecto_id===v.proyecto_id).map(i=>({...i,responsable_id:'r'}))).slice(0,LIMITE_LISTA);
  const desc=pend.length?`Pendientes:\n${pend.map(p=>`${p.vencido?'! ':''}${p.item.nombre}${p.item.fin?` — vence ${corta(p.item.fin)}`:''}`).join('\n')}`:'Sin pendientes por ahora.';
  l.push('BEGIN:VEVENT',`UID:visita-${v.id}@dodo-money`,`DTSTAMP:${st}`,`DTSTART;TZID=${TZ}:${local(primera,v.hora_inicio)}`,`DTEND;TZID=${TZ}:${local(primera,v.hora_fin)}`,
   `RRULE:FREQ=WEEKLY;BYDAY=${BYDAY[v.dia_semana]}${v.hasta?`;UNTIL=${finDiaUtc(v.hasta)}`:''}`,
   `SUMMARY:${escaparIcs(`Visita ${v.sucursal??'apertura'}`)}`,`DESCRIPTION:${escaparIcs(desc)}`,'END:VEVENT');
 }
 for(const i of d.items){
  if(!i.inicio&&!i.fin)continue;
  const desde=i.inicio??i.fin!,hasta=i.fin??i.inicio!;
  if(i.hora_inicio&&i.hora_fin){
   // Con hora y varios días: evento diario recurrente hasta `fin`, no un bloque de varios días.
   l.push('BEGIN:VEVENT',`UID:${i.id}@dodo-money`,`DTSTAMP:${st}`,`DTSTART;TZID=${TZ}:${local(desde,i.hora_inicio)}`,`DTEND;TZID=${TZ}:${local(desde,i.hora_fin)}`,
    ...(hasta>desde?[`RRULE:FREQ=DAILY;UNTIL=${finDiaUtc(hasta)}`]:[]),
    `SUMMARY:${escaparIcs(i.nombre)}`,`DESCRIPTION:${escaparIcs(`${i.sucursal??''} · ${i.clave}`)}`,'END:VEVENT');
  }else{
   l.push('BEGIN:VEVENT',`UID:${i.id}@dodo-money`,`DTSTAMP:${st}`,`DTSTART;VALUE=DATE:${fecha(hasta)}`,`DTEND;VALUE=DATE:${fecha(sumarDias(hasta,1))}`,
    `SUMMARY:${escaparIcs(`Fecha límite: ${i.nombre}`)}`,`DESCRIPTION:${escaparIcs(`${i.sucursal??''} · ${i.clave}`)}`,'END:VEVENT');
  }
 }
 l.push('END:VCALENDAR');
 return l.map(plegarIcs).join('\r\n')+'\r\n';
}
