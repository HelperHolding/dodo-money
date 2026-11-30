import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const leer=r=>readFileSync(new URL(`../${r}`,import.meta.url),'utf8');

test('horas: tipos, columnas del responsable y calendario',()=>{
 assert.match(leer('lib/aperturas.ts'),/hora_inicio\?:string\|null;hora_fin\?:string\|null/);
 assert.match(leer('lib/aperturas.ts'),/COLUMNAS_ITEM_RESPONSABLE = '[^']*,hora_inicio,hora_fin'/);
 assert.match(leer('lib/aperturasCalendario.ts'),/'hora_inicio'\|'hora_fin'/);
});
test('horas: acciones mandan hora_inicio y hora_fin, también el responsable',()=>{
 const a=leer('app/aperturas/acciones.ts');
 assert.match(a,/const CAMPOS_RESPONSABLE=\['estado','inicio','fin','hora_inicio','hora_fin','notas','evidencia','recibido'\]/);
 assert.match(a,/'hora_inicio','hora_fin'/);
 assert.match(a,/\.\.\.\(texto\('hora_inicio'\)&&texto\('hora_fin'\)\?\{p_hora_inicio:texto\('hora_inicio'\),p_hora_fin:texto\('hora_fin'\)\}:\{\}\)/);
 assert.match(a,/validarHoras\(/);
});
test('visitas: los pendientes salen de la lista filtrada por tipo',()=>{
 assert.match(leer('app/aperturas/Calendario.tsx'),/pendientesDeVisita\(v,fecha,delTipo\)/);
});
test('horas: ficha y alta con campos de hora',()=>{
 const ficha=leer('app/aperturas/[id]/items/[item]/page.tsx');
 assert.equal((ficha.match(/name="hora_inicio" type="time"/g)??[]).length,2);
 assert.equal((ficha.match(/name="hora_fin" type="time"/g)??[]).length,2);
 assert.match(ficha,/defaultValue=\{hhmm\(i\.hora_inicio\)\?\?''\}/);
 const p=leer('app/aperturas/[id]/page.tsx');
 assert.match(p,/id="nuevo_hora_inicio" name="hora_inicio" type="time"/);
 assert.match(p,/hora_inicio:hhmm\(hora_inicio\),hora_fin:hhmm\(hora_fin\)/);
 assert.match(leer('app/aperturas/Historial.tsx'),/hora_inicio:'Hora de inicio',hora_fin:'Hora de fin'/);
});

// Calendario con visitas y cuadrícula de horas (HD-20).
test('calendario: carga visitas y avisa si fallan',()=>{
 const p=leer('app/aperturas/[id]/page.tsx');
 assert.match(p,/from\('apertura_visitas'\)\.select\('id,proyecto_id,responsable_id,dia_semana,hora_inicio,hora_fin,desde,hasta,activo'\)\.eq\('proyecto_id',id\)/);
 const c=leer('app/aperturas/Calendario.tsx');
 assert.match(c,/No se pudieron consultar las visitas/);
 assert.match(c,/ocultarPorVisitas\(/);
 assert.match(c,/calPorFechas/);
});
test('semana: franja de todo el día y cuadrícula de 7 a 21 con acomodo lado a lado',()=>{
 const s=leer('app/aperturas/VistaSemana.tsx');
 assert.match(s,/className="ap-gcal-horas"/);
 assert.match(s,/acomodarEventos\(/);assert.match(s,/posicionEnRejilla\(/);
 assert.match(s,/Visita · /);
 assert.match(leer('app/globals.css'),/\.ap-gcal-horas-marco \{[^}]*overflow-x:auto/);
});
test('mes y día: línea de visita primero',()=>{
 assert.match(leer('app/aperturas/VistaMes.tsx'),/ap-gcal-visita/);
 assert.match(leer('app/aperturas/TarjetaDia.tsx'),/ap-gcal-visita/);
});
test('ventana de visita: pendientes con fecha límite, vencidos con «!» y «Estado de hoy» en visitas pasadas',()=>{
 const v=leer('app/aperturas/VentanaVisita.tsx');
 assert.match(v,/Estado de hoy/);assert.match(v,/vencido&&'! '/);assert.match(v,/\/aperturas\/\$\{proyecto\}\/items\/\$\{/);
});
test('panel de visitas: admin agrega, edita y borra; responsable solo ve',()=>{
 const p=leer('app/aperturas/PanelVisitas.tsx');
 assert.match(p,/guardarVisita/);assert.match(p,/borrarVisita/);assert.match(p,/edita&&/);assert.match(p,/Terminó/);
 const a=leer('app/aperturas/accionesVisitas.ts');
 assert.match(a,/"use server"/);assert.match(a,/puedeEditarCompras/);assert.match(a,/rpc\('guardar_visita_apertura'/);assert.match(a,/rpc\('borrar_visita_apertura'/);
});
test('visitas en otro proyecto no ocultan nada aquí: solo cuentan las de este proyecto vigentes hoy',async()=>{
 assert.match(leer('app/aperturas/Calendario.tsx'),/responsablesConVisita\(activas,proyecto,hoy\)/);
 const {ocultarPorVisitas,responsablesConVisita}=await import('../lib/aperturasVisitas.ts');
 const enA={id:'v',proyecto_id:'A',responsable_id:'r',dia_semana:1,hora_inicio:'12:00',hora_fin:'13:00',desde:null,hasta:null,activo:true};
 const deB=[{id:'b1',proyecto_id:'B',responsable_id:'r',nombre:'sin hora',estado:'pendiente',inicio:'2026-12-01',fin:null,hora_inicio:null,hora_fin:null}];
 assert.deepEqual(ocultarPorVisitas(deB,responsablesConVisita([enA],'B','2026-11-30'),false).map(i=>i.id),['b1']);
 assert.deepEqual(ocultarPorVisitas(deB,responsablesConVisita([{...enA,proyecto_id:'B'}],'B','2026-11-30'),false),[]);
});
test('si leer las visitas falla: null, aviso y no se oculta nada',async()=>{
 const p=leer('app/aperturas/[id]/page.tsx');
 assert.match(p,/\.then\(r=>r\.error\?null:\(r\.data\?\?\[\]\)\.map\(v=>\(\{\.\.\.v,hora_inicio:hhmm\(v\.hora_inicio\)!,hora_fin:hhmm\(v\.hora_fin\)!\}\)\)\)\.catch\(\(\)=>null\)/);
 assert.match(p,/visitas=\{visitas\}/);
 const c=leer('app/aperturas/Calendario.tsx');
 assert.match(c,/visitas===null&&<p className="aviso aviso-error">No se pudieron consultar las visitas\.<\/p>/);
 assert.match(c,/\(visitas\?\?\[\]\)\.filter\(/);
 const {ocultarPorVisitas,responsablesConVisita}=await import('../lib/aperturasVisitas.ts');
 const items=[{id:'x',responsable_id:'r',nombre:'x',estado:'pendiente',inicio:'2026-12-01',fin:null}];
 assert.deepEqual(ocultarPorVisitas(items,responsablesConVisita([],'P','2026-11-30'),false).map(i=>i.id),['x']);
});

test('enlaces de Google: portada para quien está en el catálogo, catálogo para admin con regenerar',()=>{
 const a=leer('app/aperturas/accionesVisitas.ts');
 assert.match(a,/rpc\('mi_enlace_calendario'\)/);assert.match(a,/rpc\('enlace_calendario_responsable',\{p_responsable:id,p_regenerar:regenerar\}\)/);
 assert.match(a,/\/api\/aperturas\/calendario\/\$\{[^}]+\}\.ics/);
 const e=leer('app/aperturas/EnlaceCalendario.tsx');
 assert.match(e,/navigator\.clipboard\.writeText/);assert.match(e,/Desde URL/);assert.match(e,/el enlace anterior deja de funcionar/);
 assert.match(leer('app/aperturas/page.tsx'),/<EnlaceCalendario modo="mio"\/>/);
 const r=leer('app/aperturas/responsables/page.tsx');
 assert.match(r,/<EnlaceCalendario modo="responsable" id=\{r\.id\}\/>/);
 assert.match(r,/<\/form>\s*<EnlaceCalendario modo="responsable"/);
});
test('acciones de visitas y enlaces: validan entrada y no filtran errores internos',()=>{
 const a=leer('app/aperturas/accionesVisitas.ts');
 assert.match(a,/Revisa los datos de la visita\./);
 assert.match(a,/\[0-9a-f\]\{8\}-/);assert.match(a,/\[1-7\]/);assert.match(a,/\[01\]\\d\|2\[0-3\]\):\[0-5\]\\d/);
 assert.match(a,/e\.code==='P0001'\?e\.message:generico/);
 assert.match(a,/No se pudo guardar la visita\./);assert.match(a,/No se pudo borrar la visita\./);assert.match(a,/No se pudo obtener el enlace\./);
 assert.doesNotMatch(a,/return \{error:error\.message\}/);
 assert.doesNotMatch(a,/console\.(log|error)/);
});
