import test from 'node:test';
import assert from 'node:assert/strict';
import {escaparIcs,generarIcs,plegarIcs,type DatosIcs} from './aperturasIcs.ts';

const base:DatosIcs={responsable:'Diego Michel',visitas:[],items:[]};
const ahora=new Date('2026-11-30T18:00:00Z');
const desplegar=(t:string)=>t.replace(/\r\n /g,'');

test('escapes de texto',()=>{assert.equal(escaparIcs('a,b;c\\d\ne'),'a\\,b\\;c\\\\d\\ne');});
test('escapes: acentos intactos y CRLF como salto',()=>{assert.equal(escaparIcs('López, Ñandú\r\nx'),'López\\, Ñandú\\nx');});
test('plegado a 75 octetos sin partir un carácter',()=>{
 const l='DESCRIPTION:'+'ñ'.repeat(60),p=plegarIcs(l);
 for(const x of p.split('\r\n'))assert.ok(Buffer.byteLength(x,'utf8')<=75,x);
 assert.equal(p.split('\r\n').map((x,k)=>k?x.slice(1):x).join(''),l);
});
test('plegado: emoji de 4 octetos no se parte y las líneas cortas no cambian',()=>{
 const l='SUMMARY:'+'😀'.repeat(30),p=plegarIcs(l);
 for(const x of p.split('\r\n'))assert.ok(Buffer.byteLength(x,'utf8')<=75,x);
 assert.equal(p.split('\r\n').map((x,k)=>k?x.slice(1):x).join(''),l);
 assert.equal(plegarIcs('SUMMARY:corto'),'SUMMARY:corto');
});
test('calendario: cabecera, zona horaria y CRLF',()=>{
 const t=generarIcs(base,ahora,'2026-11-30');
 assert.match(t,/^BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-\/\/Dodo MX\/\/Aperturas\/\/ES\r\n/);
 assert.match(t,/X-WR-CALNAME:Aperturas · Diego Michel\r\n/);
 assert.match(t,/BEGIN:VTIMEZONE\r\nTZID:America\/Mexico_City\r\n[\s\S]*TZOFFSETTO:-0600[\s\S]*END:VTIMEZONE/);
 assert.ok(t.endsWith('END:VCALENDAR\r\n'));assert.ok(!/[^\r]\n/.test(t));
});
test('visita semanal: primera fecha válida, BYDAY y UNTIL; descripción con pendientes',()=>{
 const d:DatosIcs={...base,
  visitas:[{id:'v1',proyecto_id:'p',sucursal:'Guadalajara-1 López Mateos',dia_semana:1,hora_inicio:'12:30',hora_fin:'14:00',desde:'2026-12-02',hasta:'2026-12-28'}],
  items:[{id:'i1',proyecto_id:'p',sucursal:'Guadalajara-1 López Mateos',clave:'T-1',nombre:'Gas LP, prueba',estado:'pendiente',inicio:'2026-11-01',fin:'2026-11-20',hora_inicio:null,hora_fin:null}]};
 const t=generarIcs(d,ahora,'2026-11-30');
 assert.match(t,/UID:visita-v1@dodo-money\r\n/);
 assert.match(t,/DTSTART;TZID=America\/Mexico_City:20261207T123000\r\n/);
 assert.match(t,/DTEND;TZID=America\/Mexico_City:20261207T140000\r\n/);
 assert.match(t,/RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261229T055959Z\r\n/);
 assert.match(t,/SUMMARY:Visita Guadalajara-1 López Mateos\r\n/);
 assert.match(desplegar(t),/DESCRIPTION:Pendientes:\\n! Gas LP\\, prueba — vence 20 nov/);
});
test('visita sin fechas válidas no se emite',()=>{
 const t=generarIcs({...base,visitas:[{id:'v',proyecto_id:'p',sucursal:'X',dia_semana:1,hora_inicio:'12:30',hora_fin:'14:00',desde:null,hasta:'2026-11-01'}]},ahora,'2026-11-30');
 assert.ok(!t.includes('visita-v@'));
});
test('visita cuyo rango no contiene su día de la semana no se emite',()=>{
 // 2026-12-02 (mié) a 2026-12-04 (vie): no hay lunes.
 const t=generarIcs({...base,visitas:[{id:'w',proyecto_id:'p',sucursal:'X',dia_semana:1,hora_inicio:'12:30',hora_fin:'14:00',desde:'2026-12-02',hasta:'2026-12-04'}]},ahora,'2026-11-30');
 assert.ok(!t.includes('visita-w@'));
});
test('visita sin hasta: sin UNTIL; sin desde: arranca desde hoy',()=>{
 const t=generarIcs({...base,visitas:[{id:'a',proyecto_id:'p',sucursal:null,dia_semana:3,hora_inicio:'09:00',hora_fin:'10:00',desde:null,hasta:null}]},ahora,'2026-11-30');
 assert.match(t,/DTSTART;TZID=America\/Mexico_City:20261202T090000\r\n/);
 assert.match(t,/RRULE:FREQ=WEEKLY;BYDAY=WE\r\n/);
 assert.match(t,/SUMMARY:Visita apertura\r\n/);
});
test('registro con hora de varios días: diario hasta fin; sin hora: todo el día en su fin',()=>{
 const d:DatosIcs={...base,items:[
  {id:'h',proyecto_id:'p',sucursal:'X',clave:'T-2',nombre:'Instalar',estado:'en_curso',inicio:'2026-12-07',fin:'2026-12-09',hora_inicio:'09:00',hora_fin:'10:30'},
  {id:'s',proyecto_id:'p',sucursal:'X',clave:'T-3',nombre:'Contrato',estado:'pendiente',inicio:'2026-12-01',fin:'2026-12-10',hora_inicio:null,hora_fin:null}]};
 const t=generarIcs(d,ahora,'2026-11-30');
 assert.match(t,/UID:h@dodo-money\r\nDTSTAMP:20261130T180000Z\r\nDTSTART;TZID=America\/Mexico_City:20261207T090000\r\nDTEND;TZID=America\/Mexico_City:20261207T103000\r\nRRULE:FREQ=DAILY;UNTIL=20261210T055959Z\r\n/);
 assert.match(t,/UID:s@dodo-money\r\nDTSTAMP:20261130T180000Z\r\nDTSTART;VALUE=DATE:20261210\r\nDTEND;VALUE=DATE:20261211\r\nSUMMARY:Fecha límite: Contrato\r\n/);
});
test('UNTIL es el fin del último día local: no pierde ocurrencias de las 19:00',()=>{
 const t=generarIcs({...base,
  visitas:[{id:'n',proyecto_id:'p',sucursal:'X',dia_semana:1,hora_inicio:'19:00',hora_fin:'20:00',desde:'2026-12-07',hasta:'2026-12-28'}],
  items:[{id:'m',proyecto_id:'p',sucursal:'X',clave:'T',nombre:'Noche',estado:'pendiente',inicio:'2026-12-07',fin:'2026-12-09',hora_inicio:'19:00',hora_fin:'20:00'}]},ahora,'2026-11-30');
 assert.match(t,/RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261229T055959Z\r\n/);
 assert.match(t,/RRULE:FREQ=DAILY;UNTIL=20261210T055959Z\r\n/);
});
test('registro sin inicio ni fin se omite sin lanzar',()=>{
 const t=generarIcs({...base,items:[{id:'z',proyecto_id:'p',sucursal:'X',clave:'T',nombre:'Sin fecha',estado:'pendiente',inicio:null,fin:null,hora_inicio:null,hora_fin:null}]},ahora,'2026-11-30');
 assert.ok(!t.includes('UID:z@'));assert.ok(t.endsWith('END:VCALENDAR\r\n'));
});
test('registro con hora de un solo día: sin RRULE',()=>{
 const t=generarIcs({...base,items:[{id:'u',proyecto_id:'p',sucursal:'X',clave:'T',nombre:'Uno',estado:'pendiente',inicio:'2026-12-07',fin:'2026-12-07',hora_inicio:'09:00',hora_fin:'10:00'}]},ahora,'2026-11-30');
 assert.ok(!t.includes('RRULE'));
});
test('nombres con coma, punto y coma, acentos y saltos: escapados y plegados sin romper el texto',()=>{
 const nombre='Revisión; extractores, campanas\nÁrea ñandú '+'é'.repeat(80);
 const t=generarIcs({...base,items:[{id:'n',proyecto_id:'p',sucursal:'Zapopan-1 La Calma',clave:'T',nombre,estado:'pendiente',inicio:'2026-12-07',fin:'2026-12-07',hora_inicio:'09:00',hora_fin:'10:00'}]},ahora,'2026-11-30');
 for(const x of t.split('\r\n'))assert.ok(Buffer.byteLength(x,'utf8')<=75,x);
 assert.ok(!/[^\r]\n/.test(t));
 assert.ok(desplegar(t).includes('SUMMARY:Revisión\\; extractores\\, campanas\\nÁrea ñandú '+'é'.repeat(80)+'\r\n'));
 assert.ok(!t.includes('�'));
});
