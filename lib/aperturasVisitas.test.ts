import test from 'node:test';
import assert from 'node:assert/strict';
import {acomodarEventos,diaSemanaISO,esPendiente,fechasVisita,hhmm,ocultarPorVisitas,pendientesDeVisita,posicionEnRejilla,responsablesConVisita,validarHoras,type Visita} from './aperturasVisitas.ts';

const V:Visita={id:'v',proyecto_id:'p',responsable_id:'r',dia_semana:1,hora_inicio:'12:30',hora_fin:'14:00',desde:null,hasta:null,activo:true};

test('diaSemanaISO: lunes 1, domingo 7',()=>{
 assert.equal(diaSemanaISO('2026-11-30'),1);assert.equal(diaSemanaISO('2026-12-06'),7);
});
test('fechasVisita: lunes del periodo, respeta vigencia y activo',()=>{
 assert.deepEqual(fechasVisita(V,'2026-11-29','2026-12-15'),['2026-11-30','2026-12-07','2026-12-14']);
 assert.deepEqual(fechasVisita({...V,desde:'2026-12-02'},'2026-11-29','2026-12-15'),['2026-12-07','2026-12-14']);
 assert.deepEqual(fechasVisita({...V,hasta:'2026-12-07'},'2026-11-29','2026-12-15'),['2026-11-30','2026-12-07']);
 assert.deepEqual(fechasVisita({...V,hasta:'2026-11-01'},'2026-11-29','2026-12-15'),[]);
 assert.deepEqual(fechasVisita({...V,activo:false},'2026-11-29','2026-12-15'),[]);
 assert.deepEqual(fechasVisita({...V,dia_semana:7},'2026-11-30','2026-12-06'),['2026-12-06']);
});
test('pendientesDeVisita: solo del proyecto y responsable, abiertos, que ya empezaron o sin fecha; vencidos primero',()=>{
 const it=(id:string,o:object)=>({id,proyecto_id:'p',responsable_id:'r',nombre:id,estado:'pendiente',inicio:null,fin:null,...o});
 const items=[it('futuro',{inicio:'2026-12-10',fin:'2026-12-20'}),it('vencido',{inicio:'2026-11-01',fin:'2026-11-20'}),it('en-curso',{inicio:'2026-11-25',fin:'2026-12-20'}),
  it('sin-fecha',{}),it('cerrado',{inicio:'2026-11-01',fin:'2026-12-20',estado:'completado'}),it('otro',{responsable_id:'x',inicio:'2026-11-01'}),it('otra-obra',{proyecto_id:'q',inicio:'2026-11-01'}),
  it('solo-fin',{fin:'2026-12-01'})];
 const r=pendientesDeVisita(V,'2026-11-30',items);
 assert.deepEqual(r.map(x=>x.item.id),['vencido','en-curso','sin-fecha']);
 assert.deepEqual(r.map(x=>x.vencido),[true,false,false]);
 assert.deepEqual(pendientesDeVisita(V,'2026-12-07',items).map(x=>x.item.id),['vencido','solo-fin','en-curso','sin-fecha']);
});
test('esPendiente',()=>{for(const e of ['completado','verificado','no_aplica'])assert.equal(esPendiente({estado:e}),false);assert.equal(esPendiente({estado:'por_cerrar'}),true);});
test('ocultarPorVisitas: solo sin hora y solo de quien tiene visita en el proyecto; casilla lo desactiva',()=>{
 const con=responsablesConVisita([V,{...V,id:'w',proyecto_id:'otra',responsable_id:'z'},{...V,id:'i',responsable_id:'inactivo',activo:false}],'p','2026-11-30');
 assert.deepEqual([...con],[['r',null]]);
 const items=[{id:'a',responsable_id:'r',nombre:'a',estado:'pendiente',inicio:'2026-12-01',fin:null},{id:'b',responsable_id:'r',nombre:'b',estado:'pendiente',inicio:'2026-12-01',fin:null,hora_inicio:'09:00',hora_fin:'10:00'},
  {id:'c',responsable_id:'z',nombre:'c',estado:'pendiente',inicio:'2026-12-01',fin:null}];
 assert.deepEqual(ocultarPorVisitas(items,con,false).map(i=>i.id),['b','c']);
 assert.deepEqual(ocultarPorVisitas(items,con,true).map(i=>i.id),['a','b','c']);
});
test('ocultarPorVisitas: lo fechado después del hasta de la visita no se oculta',()=>{
 const con=responsablesConVisita([{...V,hasta:'2026-12-15'},{...V,id:'v2',hasta:'2026-12-31'}],'p','2026-11-30');
 assert.equal(con.get('r'),'2026-12-31');
 assert.equal(responsablesConVisita([{...V,hasta:'2026-12-15'},{...V,id:'v2',hasta:null}],'p','2026-11-30').get('r'),null);
 const it=(id:string,inicio:string|null,fin:string|null=null)=>({id,responsable_id:'r',nombre:id,estado:'pendiente',inicio,fin});
 const items=[it('antes','2026-12-31'),it('despues','2027-01-02'),it('sinfecha',null)];
 assert.deepEqual(ocultarPorVisitas(items,con,false).map(i=>i.id),['despues']);
});
test('responsablesConVisita: solo visitas vigentes hoy (desde/hasta inclusivos)',()=>{
 const hoy='2026-11-30';
 assert.ok(!responsablesConVisita([{...V,responsable_id:'exp',hasta:'2026-11-29'}],'p',hoy).has('exp'));
 assert.ok(!responsablesConVisita([{...V,responsable_id:'fut',desde:'2026-12-01'}],'p',hoy).has('fut'));
 assert.ok(responsablesConVisita([{...V,responsable_id:'dia',desde:hoy,hasta:hoy}],'p',hoy).has('dia'));
});
test('hhmm y validarHoras',()=>{
 assert.equal(hhmm('12:30:00'),'12:30');assert.equal(hhmm(null),null);
 assert.equal(validarHoras('',''  ,false),null);
 assert.equal(validarHoras('12:30','',true),'Pon las dos horas o ninguna.');
 assert.equal(validarHoras('14:00','12:30',true),'La hora de fin debe ser después de la de inicio.');
 assert.equal(validarHoras('12:30','14:00',false),'Para poner hora, el registro necesita fecha.');
 assert.equal(validarHoras('12:30','14:00',true),null);
});
test('acomodarEventos: encimados lado a lado, separados en un carril',()=>{
 const r=acomodarEventos([{clave:'a',inicio:'12:30',fin:'14:00'},{clave:'b',inicio:'13:00',fin:'13:30'},{clave:'c',inicio:'15:00',fin:'16:00'},{clave:'d',inicio:'13:30',fin:'14:30'}]);
 const m=Object.fromEntries(r.map(e=>[e.clave,[e.carril,e.carriles]]));
 assert.deepEqual(m.a,[0,2]);assert.deepEqual(m.b,[1,2]);assert.deepEqual(m.d,[1,2]);assert.deepEqual(m.c,[0,1]);
});
test('posicionEnRejilla: porcentaje sobre 7–21 y recorte',()=>{
 assert.deepEqual(posicionEnRejilla('07:00','14:00'),{top:0,alto:50,recortadoArriba:false,recortadoAbajo:false});
 const r=posicionEnRejilla('06:00','08:00');assert.equal(r.top,0);assert.equal(r.recortadoArriba,true);assert.ok(Math.abs(r.alto-100/14)<1e-9);
 assert.equal(posicionEnRejilla('20:00','22:00').recortadoAbajo,true);
});
