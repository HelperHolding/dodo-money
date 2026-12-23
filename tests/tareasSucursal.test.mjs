// HD-25: cambiar la sucursal de una tarea y filtrar por sucursal.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {BASE,EXTRA,U,S,como} from './tareasBase.mjs';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
const MIG=['20261102120000_tareas','20261102200000_tareas_automaticas','20261102220000_tareas_recurrentes','20261222210000_reabrir_tareas','20261222230000_tareas_sucursal'].map(m=>load('supabase/migrations/'+m+'.sql'));
const nueva=async()=>{const db=new PGlite();await db.exec(BASE);await db.exec(EXTRA);for(const m of MIG)await db.exec(m);return db;};
const crear=async(db,id,datos)=>{await como(db,id);return Number((await db.query('select public.crear_tarea($1::jsonb) n',[JSON.stringify(datos)])).rows[0].n);};
const fila=async(db,n)=>(await db.query('select sucursal_id,asignado_a,factura_id,revision from public.tareas where numero=$1',[n])).rows[0];
const editar=async(db,id,n,datos)=>{const {revision}=await fila(db,n);await como(db,id);await db.query('select public.actualizar_tarea($1,$2,$3::jsonb)',[n,revision,JSON.stringify({titulo:'Tarea',...datos})]);};
const rechaza=(p,re)=>assert.rejects(p,e=>{assert.match(e.message,re);return true;});

test('sucursal: el admin la cambia, también si está ligada a una factura, y queda en el seguimiento',async()=>{
 const db=await nueva();
 try{
  const n=await crear(db,U.admin,{titulo:'Tarea',asignado_a:U.admin,documento_tipo:'factura',documento_id:'00000000-0000-0000-0000-0000000000fa'});
  await editar(db,U.admin,n,{asignado_a:U.admin,sucursal_id:S.t});
  assert.equal((await fila(db,n)).sucursal_id,S.t);
  assert.equal((await db.query("select sucursal_id from public.facturas where id='00000000-0000-0000-0000-0000000000fa'")).rows[0].sucursal_id,S.z);
  const c=(await db.query('select antes,despues from public.hilo_tarea($1) where campo=$2',[n,'sucursal_id'])).rows;
  assert.deepEqual(c,[{antes:'Zapopan-1',despues:'Tlaquepaque'}]);
  await editar(db,U.admin,n,{asignado_a:U.admin});
  assert.equal((await fila(db,n)).sucursal_id,S.t);
  await editar(db,U.admin,n,{asignado_a:U.admin,sucursal_id:''});
  assert.equal((await fila(db,n)).sucursal_id,null);
 }finally{await db.close();}
});

test('sucursal: la persona debe poder recibir tareas de la nueva; solo el admin la cambia',async()=>{
 const db=await nueva();
 try{
  const n=await crear(db,U.gerente,{titulo:'Tarea',asignado_a:U.ana});
  await rechaza(editar(db,U.admin,n,{asignado_a:U.ana,sucursal_id:S.t}),/Esa persona no puede recibir tareas de esa sucursal/);
  await rechaza(editar(db,U.gerente,n,{asignado_a:U.ana,sucursal_id:S.t}),/Solo un administrador puede cambiar la sucursal/);
  await rechaza(editar(db,U.admin,n,{asignado_a:U.admin,sucursal_id:'00000000-0000-0000-0000-0000000000ff'}),/Sucursal inválida/);
  await editar(db,U.gerente,n,{asignado_a:U.ana,sucursal_id:S.z});
  await editar(db,U.admin,n,{asignado_a:U.luis,sucursal_id:S.t});
  const t=await fila(db,n);assert.deepEqual([t.sucursal_id,t.asignado_a],[S.t,U.luis]);
 }finally{await db.close();}
});

test('sucursal: la migración se puede repetir sin duplicar altas y la prueba de producción da PRUEBAS OK',async()=>{
 const db=await nueva();
 try{
  await db.exec(MIG.at(-1));
  assert.equal(Number((await db.query("select count(*) c from public.sucursales where nombre like 'Guadalajara-%'")).rows[0].c),2);
  await rechaza(db.exec(load('supabase/pruebas/20261222230000_tareas_sucursal.sql')),/PRUEBAS OK/);
 }finally{await db.close();}
});
