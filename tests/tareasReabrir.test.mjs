// HD-34: cancelar aparte y con confirmación; una tarea cancelada se puede reabrir.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {BASE,U,S,como} from './tareasBase.mjs';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
// De la fase 2 solo hacen falta las reglas y el índice de una tarea automática abierta por documento.
const AUTOMATICAS=`create table public.tarea_reglas(clave text primary key);insert into public.tarea_reglas values('factura_sin_revisar');
`+load('supabase/migrations/20261102200000_tareas_automaticas.sql').match(/create unique index tareas_regla_documento_abierta[\s\S]*?;/)[0];
// Lo que pasó en producción: la mover_tarea de cuatro parámetros quedó junto a la de cinco.
const DUPLICADA=load('supabase/migrations/20261102120000_tareas.sql').match(/create function public\.mover_tarea[\s\S]*?\nend \$\$;/)[0];
const nueva=async(viejaDuplicada=false)=>{const db=new PGlite();await db.exec(BASE);await db.exec(load('supabase/migrations/20261102120000_tareas.sql'));await db.exec(AUTOMATICAS);await db.exec(load('supabase/migrations/20261102220000_tareas_recurrentes.sql'));if(viejaDuplicada)await db.exec(DUPLICADA);await db.exec(load('supabase/migrations/20261222210000_reabrir_tareas.sql'));return db;};
const crear=async(db,id,datos)=>{await como(db,id);return Number((await db.query('select public.crear_tarea($1::jsonb) n',[JSON.stringify(datos)])).rows[0].n);};
const fila=async(db,n)=>(await db.query('select id,estado::text e,cerrada_en is not null cerrada,motivo_cierre,revision from public.tareas where numero=$1',[n])).rows[0];
const mover=async(db,id,n,a,nota='')=>{const {revision}=await fila(db,n);await como(db,id);await db.query('select public.mover_tarea($1,$2,$3,$4)',[n,revision,a,nota]);};
const rechaza=(p,re)=>assert.rejects(p,e=>{assert.match(e.message,re);return true;});

test('reabrir: quien administra la regresa a «Por hacer» y el motivo queda en el seguimiento',async()=>{
 const db=await nueva();
 try{
  const n=await crear(db,U.admin,{titulo:'Cancelada por error',asignado_a:U.ana,sucursal_id:S.z});
  await mover(db,U.admin,n,'cancelada','Aclaración: es otra persona');
  await rechaza(mover(db,U.ana,n,'por_hacer'),/No puedes hacer ese cambio de estado/);
  await rechaza(mover(db,U.corp,n,'por_hacer'),/Corporativo solo puede consultar/);
  await rechaza(mover(db,U.admin,n,'en_curso'),/No puedes hacer ese cambio de estado/);
  await mover(db,U.admin,n,'por_hacer');
  const t=await fila(db,n);
  assert.deepEqual([t.e,t.cerrada,t.motivo_cierre],['por_hacer',false,null]);
  const hilo=(await db.query('select tipo,texto,campo,despues from public.hilo_tarea($1)',[n])).rows;
  assert.ok(hilo.some(x=>x.tipo==='comentario'&&x.texto==='Aclaración: es otra persona'));
  assert.ok(hilo.some(x=>x.campo==='estado'&&x.despues==='por_hacer'));
  await mover(db,U.ana,n,'en_curso');
 }finally{await db.close();}
});

test('reabrir: una tarea hecha sigue cerrada',async()=>{
 const db=await nueva();
 try{
  const n=await crear(db,U.admin,{titulo:'Terminada',asignado_a:U.ana,sucursal_id:S.z});
  await mover(db,U.ana,n,'en_revision');await mover(db,U.admin,n,'hecho');
  await rechaza(mover(db,U.admin,n,'por_hacer'),/No puedes hacer ese cambio de estado/);
 }finally{await db.close();}
});

test('reabrir: si ya hay otra automática abierta del mismo documento, lo dice en español',async()=>{
 const db=await nueva();
 try{
  const alta=async()=>Number((await db.query(`insert into public.tareas(titulo,asignado_a,origen,regla,factura_id,documento_texto)
   values('Factura sin revisar',$1,'automatica','factura_sin_revisar','00000000-0000-0000-0000-0000000000fa','Factura A-1234') returning numero`,[U.ana])).rows[0].numero);
  const n=await alta();
  await mover(db,U.admin,n,'cancelada','No aplica');
  await alta();
  await rechaza(mover(db,U.admin,n,'por_hacer'),/Ya hay otra tarea abierta de este mismo pendiente/);
  assert.equal((await fila(db,n)).e,'cancelada');
 }finally{await db.close();}
});

test('reabrir: con la mover_tarea duplicada de producción, la migración deja una sola y la prueba SQL da PRUEBAS OK',async()=>{
 const db=await nueva(true);
 try{await rechaza(db.exec(load('supabase/pruebas/20261222210000_reabrir_tareas.sql')),/PRUEBAS OK/);}finally{await db.close();}
});

test('reabrir: una tarea que se repite conserva la repetición y no duplica la siguiente',async()=>{
 const db=await nueva();
 try{
  const n=await crear(db,U.admin,{titulo:'Semanal',asignado_a:U.ana,sucursal_id:S.z,vence:'2026-11-06',repite:'semanal'});
  await mover(db,U.admin,n,'cancelada','Cancelada por error');
  await mover(db,U.admin,n,'por_hacer');
  await mover(db,U.admin,n,'cancelada','Ahora sí se cancela');
  assert.equal(Number((await db.query('select count(*) c from public.tareas where anterior_id is not null')).rows[0].c),1);
  assert.equal((await db.query('select repite from public.tareas where numero=$1',[n])).rows[0].repite,'semanal');
 }finally{await db.close();}
});

test('detalle: cancelar va aparte de «Mover», plegado, después del comentario y con confirmación',()=>{
 const p=load('app/tareas/[numero]/page.tsx');
 const comentar=p.indexOf('action={comentarTarea}'),cancelar=p.indexOf('<summary>Cancelar tarea</summary>');
 assert.ok(comentar>0&&cancelar>comentar);
 assert.match(p,/confirmar=\{`¿Cancelar \$\{clave\(t\.numero\)\}\?/);
 assert.match(p,/const pasos = todos\.filter\(\(a\) => a !== "cancelada"\)/);
 assert.match(p,/por_hacer: "Reabrir tarea"/);
});
