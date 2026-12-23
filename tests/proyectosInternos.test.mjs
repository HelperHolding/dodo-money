// HD-30: proyectos internos que agrupan tareas y dependen de aperturas.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {BASE,EXTRA,U,S,como} from './tareasBase.mjs';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
const tramo=(s,a,b)=>{const i=s.indexOf(a);assert.ok(i>=0,a);return s.slice(i,s.indexOf(b,i)+b.length);};
const m=n=>load(`supabase/migrations/${n}.sql`),AP='00000000-0000-0000-0000-0000000000a7';
async function nueva(){
 const db=new PGlite();await db.exec(BASE);await db.exec(EXTRA);
 for(const n of ['20261102120000_tareas','20261102200000_tareas_automaticas','20261102220000_tareas_recurrentes','20261222210000_reabrir_tareas','20261222230000_tareas_sucursal'])await db.exec(m(n));
 await db.exec(`create table auth.users(id uuid primary key,email text);insert into auth.users select id,'u@x.mx' from perfiles;
 alter table apertura_proyectos add objetivo_desde date not null default '2027-01-11',add objetivo_hasta date not null default '2027-01-12';
 alter table apertura_items add responsable text;
 ${tramo(m('20261127160000_aperturas_responsables'),'create table public.apertura_responsables (','\n);')}
 ${tramo(m('20261130120000_aperturas_visitas'),'create table public.apertura_visitas(','hora_inicio));')}
 alter table apertura_items add responsable_id uuid references apertura_responsables(id),add hora_inicio time,add hora_fin time;`);
 await db.exec(m('20261223180000_resumen_diario'));await db.exec(m('20261223200000_proyectos_internos'));
 return db;
}
const uno=async(db,q,p)=>Object.values((await db.query(q,p)).rows[0])[0];
const guardar=async(db,o={})=>uno(db,'select guardar_proyecto_interno($1,$2,$3,$4,$5,$6)',[o.id??null,o.rev??null,o.nombre??'RH',o.desc??null,o.resp??U.admin,o.aperturas??[]]);
const crear=async(db,id,d)=>{await como(db,id);return Number(await uno(db,'select crear_tarea($1::jsonb)',[JSON.stringify({titulo:'Tarea',...d})]));};
const ver=async(db,id)=>(await db.query('select * from proyectos_internos_visibles($1)',[id??null])).rows;
const deProyecto=async(db,id)=>(await db.query('select * from tareas_visibles(null,null,$1)',[id])).rows;
const rechaza=(p,re)=>assert.rejects(p,e=>{assert.match(e.message,re);return true;});

test('proyecto: solo admin lo crea y edita; nombre único, responsable válido y revisión al día',async()=>{
 const db=await nueva();
 try{
  await como(db,U.gerente);await rechaza(guardar(db),/Solo un administrador/);
  await como(db,U.admin);
  const id=await guardar(db,{nombre:'  RH ',aperturas:[AP,AP]});
  await rechaza(guardar(db,{nombre:'rh'}),/Ya hay un proyecto/);await rechaza(guardar(db,{nombre:'X'}),/de 2 a 80/);
  await rechaza(guardar(db,{nombre:'Marketing',resp:U.corp}),/responsable activo/);await rechaza(guardar(db,{nombre:'Marketing',resp:U.baja}),/responsable activo/);
  await rechaza(guardar(db,{nombre:'Marketing',aperturas:[S.z]}),/aperturas ya no existe/);
  const [p]=await ver(db,id);assert.deepEqual([p.nombre,p.responsable,p.aperturas.map(a=>[a.nombre,a.desde])],['RH','Julio',[['Tlaquepaque','2027-01-11']]]);
  await guardar(db,{id,rev:1,nombre:'RH y nómina'});assert.deepEqual((await ver(db,id))[0].aperturas,[]);
  await rechaza(guardar(db,{id,rev:1}),/cambió mientras/);
  // Un responsable dado de baja no impide editar lo demás.
  await db.exec(`update proyectos_internos set responsable_id='${U.baja}' where id='${id}'`);await guardar(db,{id,rev:2,resp:U.baja});
 }finally{await db.close();}
});

test('tareas: entran, se quedan al editar y al repetirse, y el cambio se ve en el seguimiento',async()=>{
 const db=await nueva();
 try{
  await como(db,U.admin);const id=await guardar(db);
  const n=await crear(db,U.admin,{asignado_a:U.ana,vence:'2026-11-01',repite:'semanal',proyecto_interno_id:id,depende_apertura_id:AP});
  let [t]=await deProyecto(db,id);
  assert.deepEqual([Number(t.numero),t.proyecto_interno,t.depende_apertura,t.depende_apertura_fecha.toISOString().slice(0,10)],[n,'RH','Tlaquepaque','2027-01-11']);
  const editar=(rev,d)=>db.query('select actualizar_tarea($1,$2,$3::jsonb)',[n,rev,JSON.stringify({titulo:'Tarea',asignado_a:U.ana,vence:'2026-11-01',repite:'semanal',...d})]);
  await editar(1,{});assert.equal((await deProyecto(db,id)).length,1);
  await editar(2,{proyecto_interno_id:'',depende_apertura_id:''});assert.equal((await deProyecto(db,id)).length,0);
  await editar(3,{proyecto_interno_id:id,depende_apertura_id:AP});
  const h=(await db.query('select campo,antes,despues from hilo_tarea($1) where campo in ($2,$3)',[n,'proyecto_interno_id','depende_apertura_id'])).rows.map(x=>[x.campo,x.antes,x.despues].join('|')).sort();
  assert.deepEqual(h,['depende_apertura_id|Tlaquepaque|','depende_apertura_id||Tlaquepaque','proyecto_interno_id|RH|','proyecto_interno_id||RH']);
  await db.query("select mover_tarea($1,4,'en_revision','')",[n]);const sig=Number(await uno(db,"select mover_tarea($1,5,'hecho','')",[n]));
  assert.deepEqual((await deProyecto(db,id)).map(x=>[Number(x.numero),x.estado,x.depende_apertura]),[[sig,'por_hacer','Tlaquepaque'],[n,'hecho','Tlaquepaque']]);
  // Una cerrada hace meses sigue contando en el proyecto, aunque ya no salga en el tablero.
  await db.query("update tareas set cerrada_en=now()-interval '90 days' where numero=$1",[n]);
  assert.equal((await deProyecto(db,id)).length,2);assert.equal((await db.query('select * from tareas_visibles()')).rows.length,1);
  const [p]=await ver(db,id);assert.deepEqual([p.total,p.hechas,p.vencidas].map(Number),[2,1,0]);
  // En la apertura salen las tareas que dependen de ella.
  assert.equal((await db.query('select * from tareas_visibles(null,$1)',[AP])).rows.length,2);
 }finally{await db.close();}
});

test('permisos: cada quien ve los proyectos donde participa; solo el admin mueve tareas de proyecto',async()=>{
 const db=await nueva();
 try{
  await como(db,U.admin);const rh=await guardar(db),mk=await guardar(db,{nombre:'Marketing',resp:U.luis});
  await crear(db,U.admin,{asignado_a:U.ana,proyecto_interno_id:rh});await crear(db,U.admin,{asignado_a:U.admin,proyecto_interno_id:rh,vence:'2026-11-01'});
  assert.deepEqual((await ver(db)).map(p=>[p.nombre,Number(p.total)]),[['Marketing',0],['RH',2]]);
  await como(db,U.corp);assert.equal((await ver(db)).length,2);
  await como(db,U.ana);assert.deepEqual((await ver(db)).map(p=>[p.nombre,Number(p.total),Number(p.vencidas)]),[['RH',1,0]]);assert.equal((await deProyecto(db,rh)).length,1);
  await como(db,U.luis);assert.deepEqual((await ver(db)).map(p=>p.id),[mk]);
  await como(db,U.baja);assert.deepEqual(await ver(db),[]);
  await rechaza(crear(db,U.gerente,{asignado_a:U.ana,proyecto_interno_id:rh}),/Solo un administrador puede cambiar el proyecto/);
  const n=await crear(db,U.gerente,{asignado_a:U.ana,proyecto_interno_id:'',depende_apertura_id:''});assert.ok(n);
  await rechaza(crear(db,U.admin,{asignado_a:U.ana,proyecto_interno_id:S.z}),/no existe o está archivado/);
  await rechaza(crear(db,U.admin,{asignado_a:U.ana,depende_apertura_id:S.z}),/La apertura no existe/);await rechaza(crear(db,U.admin,{asignado_a:U.ana,proyecto_interno_id:'x'}),/Proyecto inválido/);
  await db.exec('set role authenticated');await rechaza(db.query('select * from proyectos_internos'),/permission denied/);await db.exec('reset role');
 }finally{await db.close();}
});

test('archivar: no con tareas abiertas; archivado no recibe tareas y se reactiva',async()=>{
 const db=await nueva();
 try{
  await como(db,U.admin);const id=await guardar(db),arch=(rev,v)=>db.query('select archivar_proyecto_interno($1,$2,$3)',[id,rev,v]);
  const n=await crear(db,U.admin,{asignado_a:U.admin,proyecto_interno_id:id});
  await rechaza(arch(1,true),/tareas abiertas \(1\)/);
  await db.query("select mover_tarea($1,1,'cancelada','Ya no se hace')",[n]);await arch(1,true);
  assert.equal((await ver(db,id))[0].archivado,true);
  await rechaza(crear(db,U.admin,{asignado_a:U.admin,proyecto_interno_id:id}),/archivado/);await rechaza(guardar(db,{id,rev:2}),/archivado/);
  const otro=await guardar(db);await rechaza(arch(2,false),/proyecto activo con ese nombre/);await guardar(db,{id:otro,rev:1,nombre:'RH 2'});await arch(2,false);
  assert.equal((await ver(db,id))[0].archivado,false);
  await como(db,U.ana);await rechaza(arch(3,true),/Solo un administrador/);
 }finally{await db.close();}
});

test('la prueba de producción da PRUEBAS OK y no deja nada',async()=>{
 const db=await nueva();
 try{
  await rechaza(db.exec(load('supabase/pruebas/20261223200000_proyectos_internos.sql')),/PRUEBAS OK/);
  assert.equal(Number(await uno(db,'select count(*) from proyectos_internos')),0);
 }finally{await db.close();}
});
