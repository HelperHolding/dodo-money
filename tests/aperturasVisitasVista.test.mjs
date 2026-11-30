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
 assert.match(a,/p_hora_inicio:opcional\('hora_inicio'\),p_hora_fin:opcional\('hora_fin'\)/);
 assert.match(a,/validarHoras\(/);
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
