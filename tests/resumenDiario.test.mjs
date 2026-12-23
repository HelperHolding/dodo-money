// HD-26: destinatarios, datos del correo, envíos sin duplicados y permisos.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {BASE,EXTRA,U,S,como} from './tareasBase.mjs';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
const N='20261223180000_resumen_diario.sql',mig=load('supabase/migrations/'+N);
const resp=load('supabase/migrations/20261127160000_aperturas_responsables.sql'),visitas=load('supabase/migrations/20261130120000_aperturas_visitas.sql');
const tramo=(s,a,b)=>{const i=s.indexOf(a);assert.ok(i>=0,a);return s.slice(i,s.indexOf(b,i)+b.length);};
const P='00000000-0000-0000-0000-0000000000a7',HOY='2026-12-23',R={ana:'00000000-0000-0000-0000-000000000d01',ext:'00000000-0000-0000-0000-000000000d02'};
async function preparar(){
 const db=new PGlite();await db.exec(BASE);await db.exec(EXTRA);
 for(const m of ['20261102120000_tareas','20261102200000_tareas_automaticas','20261102220000_tareas_recurrentes'])await db.exec(load(`supabase/migrations/${m}.sql`));
 await db.exec(`create table auth.users(id uuid primary key,email text);insert into auth.users select id,'u'||right(id::text,2)||'@x.mx' from perfiles;
 alter table apertura_proyectos add objetivo_desde date not null default '2027-01-11',add objetivo_hasta date not null default '2027-01-11';
 alter table apertura_items add responsable text;
 ${tramo(resp,'create table public.apertura_responsables (','\n);')}
 ${tramo(visitas,'create table public.apertura_visitas(','hora_inicio));')}
 alter table apertura_items add responsable_id uuid references apertura_responsables(id),add hora_inicio time,add hora_fin time;
 insert into apertura_responsables(id,nombre,perfil_id,externo) values('${R.ana}','Ana','${U.ana}',false),('${R.ext}','César',null,true);
 insert into apertura_items(id,proyecto_id,clave,nombre,estado,inicio,fin,responsable,responsable_id) values
  (gen_random_uuid(),'${P}','A1','Vencida','pendiente',null,'2026-12-20','Ana','${R.ana}'),
  (gen_random_uuid(),'${P}','A2','Lejana','pendiente','2027-01-02','2027-01-05','Ana','${R.ana}'),
  (gen_random_uuid(),'${P}','A3','Terminada','completado',null,'2026-12-20','Ana','${R.ana}'),
  (gen_random_uuid(),'${P}','A4','Bloqueada','bloqueado',null,null,'César','${R.ext}'),
  (gen_random_uuid(),'${P}','A5','Pasado mañana','en_curso',null,'2026-12-25','César','${R.ext}');
 insert into apertura_visitas(proyecto_id,responsable_id,dia_semana,hora_inicio,hora_fin) values('${P}','${R.ana}',3,'12:30','14:00');
 insert into tareas(titulo,estado,vence,asignado_a,creado_por,sucursal_id) values('Hoy','por_hacer','${HOY}','${U.ana}','${U.admin}','${S.z}'),('Luego','por_hacer','2027-02-01','${U.ana}','${U.admin}',null),('De otro','por_hacer','${HOY}','${U.luis}','${U.admin}',null);`);
 await db.exec(mig);return db;
}
const guardar=(db,o)=>db.query('select guardar_resumen_diario($1,$2,$3,$4,$5)',[o.perfil??null,o.resp??null,o.activo??true,o.gerente??false,o.correo??null]);
const datos=async(db,...a)=>(await db.query('select resumen_diario_datos($1,$2,$3) j',[HOY,a[0]??null,a[1]??null])).rows[0].j;
const tomar=async(db,filas)=>(await db.query('select * from resumen_diario_tomar($1,$2)',[HOY,JSON.stringify(filas)])).rows;
const id=async(db,perfil)=>(await db.query('select id from resumen_diario_destinatarios where perfil_id=$1',[perfil])).rows[0].id;

test('datos: cada quien solo lo suyo y dentro del plazo; la gerencia, solo si hay un gerente',async()=>{
 const db=await preparar();await como(db,U.admin);
 assert.deepEqual((await datos(db)).personas,[],'nace apagado para todos');
 await guardar(db,{perfil:U.ana});await guardar(db,{resp:R.ext,correo:' Cesar@Obra.mx '});
 let j=await datos(db);assert.deepEqual(j.personas.map(p=>[p.nombre,p.para,p.externo]),[['Ana (op Z)','uf1@x.mx',false],['César','cesar@obra.mx',true]]);
 const [ana,cesar]=j.personas;
 assert.deepEqual(ana.items.map(i=>i.clave),['A1']);assert.deepEqual(ana.tareas.map(t=>[t.titulo,t.sucursal,t.vence]),[['Hoy','Zapopan-1',HOY]]);
 assert.equal(ana.visitas[0].hora_inicio,'12:30');assert.deepEqual(ana.proyectos,[P]);
 assert.deepEqual(cesar.items.map(i=>i.clave),['A5']);assert.deepEqual(cesar.tareas,[]);assert.deepEqual(j.gerencia,[]);
 assert.deepEqual([j.proyectos[0].sucursal,j.proyectos[0].desde,j.proyectos[0].terminados],['Tlaquepaque','2027-01-11',1]);
 await guardar(db,{perfil:U.admin,gerente:true});j=await datos(db);
 assert.deepEqual(j.gerencia.map(i=>[i.clave,i.responsable]),[['A1','Ana'],['A4','César']]);
 // Vista previa de alguien sin configurar, y alguien dado de baja deja de salir.
 assert.equal((await datos(db,U.luis)).personas[0].tareas[0].titulo,'De otro');
 await db.exec(`update perfiles set activo=false where id='${U.ana}'`);assert.equal((await datos(db)).personas.some(p=>p.nombre.startsWith('Ana')),false);
 // Si a la persona gerente le quitan el rol, pierde la vista.
 await db.exec(`update perfiles set rol='operacion' where id='${U.admin}'`);assert.deepEqual((await datos(db)).gerencia,[]);
});
test('ajustes: solo admin; correo obligatorio para externos; cada quien apaga el suyo',async()=>{
 const db=await preparar();await como(db,U.ana);
 await assert.rejects(guardar(db,{perfil:U.ana}),/Solo un administrador/);await assert.rejects(db.query('select silenciar_resumen_diario(true)'),/No tienes activado/);
 await como(db,U.admin);
 await assert.rejects(guardar(db,{perfil:U.ana,gerente:true}),/vista de gerente/);await assert.rejects(guardar(db,{perfil:U.baja}),/inactivo/);
 await assert.rejects(guardar(db,{resp:R.ext}),/Escribe el correo/);await assert.rejects(guardar(db,{resp:R.ext,correo:'x'}),/Revisa el correo/);
 await assert.rejects(guardar(db,{resp:R.ana,correo:'a@b.mx'}),/no es externo/);await assert.rejects(guardar(db,{}),/Elige a una persona/);
 await guardar(db,{perfil:U.ana});await como(db,U.ana);await db.query('select silenciar_resumen_diario(true)');
 await como(db,U.admin);await guardar(db,{perfil:U.ana});assert.deepEqual((await datos(db)).personas,[],'el admin no lo prende por ella');
 // RLS: Ana ve su renglón, no los demás ni los envíos.
 await guardar(db,{perfil:U.luis});await como(db,U.ana);await db.exec('set role authenticated');
 assert.equal((await db.query('select * from resumen_diario_destinatarios')).rows.length,1);assert.equal((await db.query('select * from resumen_diario_envios')).rows.length,0);
 await assert.rejects(db.query('select resumen_diario_datos($1)',[HOY]),/permission denied/);await db.exec('reset role');
});
test('envíos: no se repite lo enviado ni lo que está en camino; lo rechazado, hasta 3 intentos; lo vacío puede llenarse',async()=>{
 const db=await preparar();await como(db,U.admin);await guardar(db,{perfil:U.ana});await guardar(db,{perfil:U.luis});
 const a=await id(db,U.ana),l=await id(db,U.luis),f=(i,vacio=false)=>({id:i,para:'x@x.mx',vacio}),r=(e,ok)=>db.query('select resumen_diario_resultado($1,$2,$3)',[e,ok,ok?null:'550']);
 const uno=await tomar(db,[f(a),f(l,true)]);const env=uno.find(x=>x.destinatario_id===a).envio_id;
 assert.ok(env);assert.equal(uno.find(x=>x.destinatario_id===l).envio_id,null);
 assert.deepEqual(await tomar(db,[f(a)]),[]);
 await r(env,false);assert.equal((await tomar(db,[f(a)])).length,1);await r(env,false);assert.equal((await tomar(db,[f(a)])).length,1);await r(env,false);
 assert.deepEqual(await tomar(db,[f(a)]),[],'máximo 3');
 const [ll]=await tomar(db,[f(l)]);assert.ok(ll.envio_id);await r(ll.envio_id,true);assert.deepEqual(await tomar(db,[f(l)]),[]);
 await r(ll.envio_id,false);assert.equal((await db.query('select estado from resumen_diario_envios where id=$1',[ll.envio_id])).rows[0].estado,'enviado');
});
test('la prueba para producción pasa y no deja datos',async()=>{
 const db=await preparar();await assert.rejects(db.exec(load('supabase/pruebas/'+N)),/PRUEBAS OK/);
 assert.equal((await db.query('select count(*)::int n from resumen_diario_destinatarios')).rows[0].n,0);
});
