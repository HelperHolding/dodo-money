import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^﻿/,'');
const aperturas=load('supabase/migrations/0037_aperturas.sql');
// Lo que la migración de responsables toca y ya está en producción: categoría, por_cerrar, colores, planos y fotos.
const previas=['20261102120000_aperturas_categorias','20261103120000_aperturas_categoria_actividades','20261109200000_aperturas_colores',
 '20261125120000_aperturas_por_cerrar','20261125130000_aperturas_planos','20261125140000_aperturas_fotos'].map(n=>load(`supabase/migrations/${n}.sql`));
const rol=load('supabase/migrations/20261127155000_rol_aperturas.sql');
const resp=load('supabase/migrations/20261127160000_aperturas_responsables.sql');

const ADMIN='00000000-0000-0000-0000-0000000000a1',CORP='00000000-0000-0000-0000-0000000000c1',OPER='00000000-0000-0000-0000-0000000000d1',INACT='00000000-0000-0000-0000-0000000000e1';
const OPER2='00000000-0000-0000-0000-0000000000d2',APERT='00000000-0000-0000-0000-0000000000b1';
// Stubs fieles: rol_usuario es enum (0001/0008/marketing), mi_rol excluye inactivos y con cambio de contraseña pendiente (0048),
// ve_compras = admin|corporativo y edita_compras = admin (0011).
const BASE=`create role anon;create role authenticated;create schema auth;create schema storage;
 create table storage.buckets(id text primary key,name text not null,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid);
 alter table storage.objects enable row level security;
 create function storage.foldername(name text) returns text[] language sql immutable as $$select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1]$$;
 grant usage on schema storage to authenticated;grant select on storage.objects to authenticated;
 create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
 grant usage on schema auth to authenticated;
 create type rol_usuario as enum('admin','gerente','encargado','operacion','corporativo','marketing');
 create table perfiles(id uuid primary key,activo boolean not null default true,rol rol_usuario not null,nombre text,debe_cambiar_contrasena boolean not null default false,sucursal_id uuid);
 insert into perfiles values('${ADMIN}',true,'admin','Admin',false),('${CORP}',true,'corporativo','Corporativo',false),('${OPER}',true,'operacion','Operación',false),('${INACT}',false,'operacion','Inactivo',false),('${OPER2}',true,'gerente','Gerente',false);
 create function mi_rol() returns rol_usuario language sql stable security definer set search_path='' as $$select rol from public.perfiles where id=auth.uid() and activo and not debe_cambiar_contrasena$$;
 create function ve_compras() returns boolean language sql stable security definer set search_path=public as $$select coalesce(mi_rol()::text in ('admin','corporativo'),false)$$;
 create function edita_compras() returns boolean language sql stable security definer set search_path=public as $$select coalesce(mi_rol()::text='admin',false)$$;
 create table sucursales(id uuid primary key default gen_random_uuid(),nombre text not null);insert into sucursales(nombre) values('dodo-2');update perfiles set sucursal_id=(select id from sucursales limit 1) where rol::text not in ('corporativo','marketing');alter table perfiles add constraint perfiles_sin_sucursal check ((rol::text in ('corporativo','marketing'))=(sucursal_id is null));
 create table auth.users(id uuid primary key,email text);
 create table usuarios_historial(id uuid primary key default gen_random_uuid(),usuario_id uuid not null references perfiles(id),autor_id uuid not null references perfiles(id),motivo text not null,antes jsonb not null,despues jsonb not null,creado_en timestamptz not null default now());
 create table usuarios_invitaciones(id uuid primary key,correo text not null unique,nombre text not null,rol rol_usuario not null,sucursal_id uuid references sucursales(id),usuario_id uuid unique references perfiles(id),creado_por uuid not null references perfiles(id),creado_en timestamptz not null default now(),estado text not null default 'pendiente' check(estado in ('pendiente','enviada','aceptada','error')),envio_id uuid,envio_por uuid references perfiles(id),reservado_hasta timestamptz,enviada_en timestamptz,aceptada_en timestamptz,envios integer not null default 0,error_envio text);
 create table usuarios_invitaciones_historial(id uuid primary key default gen_random_uuid(),invitacion_id uuid not null references usuarios_invitaciones(id),autor_id uuid not null references perfiles(id),evento text not null,creado_en timestamptz not null default now());
 create table ordenes_compra(id uuid primary key,sucursal_id uuid);create table facturas(id uuid primary key,sucursal_id uuid);
 grant select on perfiles to authenticated;`;
const preparar=async db=>{await db.exec(BASE);await db.exec(aperturas);for(const m of previas)await db.exec(m);await db.exec(rol);
 await db.exec(resp);await db.exec(`insert into perfiles values('${APERT}',true,'aperturas','Solo aperturas',false)`);
 await db.exec(`insert into apertura_proyectos(id,sucursal_id,responsable,objetivo_desde,objetivo_hasta) select '00000000-0000-0000-0000-0000000000f2',id,'x','2026-01-01','2026-02-01' from sucursales;
  insert into apertura_items(id,proyecto_id,clave,tipo,etapa,nombre,fuente,original) values('00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-0000000000f2','T-001','actividad','P1','x','t','{}')`);};
const como=(db,id)=>db.exec(`select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',false)`);
const rechaza=(p,re)=>assert.rejects(p,e=>{assert.match(e.message,re);return true;});
const ITEM='00000000-0000-0000-0000-0000000000f3';
const guardar=(db,id,nombre,perfil,externo,activo=true)=>db.query(`select public.guardar_responsable_apertura($1,$2,$3,$4,$5) id`,[id,nombre,perfil,externo,activo]).then(r=>r.rows[0].id);
const sesion=async(db,id,fn)=>{await como(db,id);await db.exec('set role authenticated');try{return await fn();}finally{await db.exec('reset role');}};
const miResp=async db=>(await db.query(`select public.mi_responsable_id() r`)).rows[0].r;

const visitas=load('supabase/migrations/20261130120000_aperturas_visitas.sql');
const PROY='00000000-0000-0000-0000-0000000000f2';
// El rol de servicio existe en Supabase; en PGlite se crea para probar el grant.
const prepararV=async db=>{await preparar(db);await db.exec(`create role service_role`);await db.exec(visitas);};
const revision=async db=>(await db.query(`select revision from apertura_items where id='${ITEM}'`)).rows[0].revision;

test('horas: las dos o ninguna, fin después de inicio y con fecha',async()=>{
 const db=new PGlite();
 try{await prepararV(db);await como(db,ADMIN);
  await rechaza(db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{hora_inicio:'12:30'}]),/Pon las dos horas o ninguna/);
  await rechaza(db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{hora_inicio:'12:30',hora_fin:'14:00'}]),/necesita fecha/);
  await rechaza(db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{inicio:'2026-12-07',hora_inicio:'14:00',hora_fin:'12:30'}]),/después de la de inicio/);
  await db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{inicio:'2026-12-07',fin:'2026-12-07',hora_inicio:'12:30',hora_fin:'14:00'}]);
  const r=(await db.query(`select hora_inicio::text h1,hora_fin::text h2 from apertura_items where id='${ITEM}'`)).rows[0];
  assert.deepEqual(r,{h1:'12:30:00',h2:'14:00:00'});
  // Clave ausente conserva; vacío limpia las dos.
  await db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{notas:'x'}]);
  assert.equal((await db.query(`select hora_inicio::text h from apertura_items where id='${ITEM}'`)).rows[0].h,'12:30:00');
  await db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{hora_inicio:'',hora_fin:''}]);
  assert.equal((await db.query(`select hora_inicio from apertura_items where id='${ITEM}'`)).rows[0].hora_inicio,null);
 }finally{await db.close();}
});

test('horas: el responsable del registro puede cambiarlas; alta completa con horas',async()=>{
 const db=new PGlite();
 try{await prepararV(db);await como(db,ADMIN);
  const r=await guardar(db,null,'Diego Michel',OPER,false);
  await db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{responsable_id:r,inicio:'2026-12-07'}]);
  const rev=await revision(db);
  await sesion(db,OPER,()=>db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,rev,{hora_inicio:'12:30',hora_fin:'14:00'}]));
  assert.equal((await db.query(`select hora_fin::text h from apertura_items where id='${ITEM}'`)).rows[0].h,'14:00:00');
  await como(db,ADMIN);
  const id=(await db.query(`select public.crear_apertura_item_completo($1,'actividad','P1',null,'Con hora',null,$2,'2026-12-07','2026-12-07','09:00','10:00') id`,[PROY,r])).rows[0].id;
  assert.equal((await db.query(`select hora_inicio::text h from apertura_items where id=$1`,[id])).rows[0].h,'09:00:00');
  // La firma vieja de 9 parámetros sigue funcionando (defaults).
  await db.query(`select public.crear_apertura_item_completo($1,'actividad','P1',null,'Sin hora',null,null,null,null)`,[PROY]);
 }finally{await db.close();}
});

test('visitas: solo admin escribe; validaciones; el responsable lee solo las suyas',async()=>{
 const db=new PGlite();
 try{await prepararV(db);await como(db,ADMIN);
  const r=await guardar(db,null,'Diego Michel',OPER,false),otro=await guardar(db,null,'César',null,true);
  const guardarV=(rid,dia,h1,h2,id=null)=>db.query(`select public.guardar_visita_apertura($1,$2,$3,$4,$5,$6,null,null,true) id`,[id,PROY,rid,dia,h1,h2]).then(x=>x.rows[0].id);
  const v=await guardarV(r,1,'12:30','14:00');await guardarV(otro,3,'09:00','10:00');
  await rechaza(guardarV(r,1,'14:00','12:30'),/después de la de inicio/);
  await rechaza(guardarV(r,1,'12:30','15:00'),/Ya existe una visita/);
  await rechaza(guardarV(r,8,'12:30','14:00'),/Datos de la visita inválidos/);
  // Editar conserva el id.
  assert.equal(await guardarV(r,1,'12:00','14:00',v),v);
  for(const u of [CORP,OPER,APERT]){await como(db,u);await rechaza(guardarV(r,2,'08:00','09:00'),/Solo administración puede programar visitas/);await rechaza(db.query(`select public.borrar_visita_apertura($1)`,[v]),/Solo administración/);}
  // Sin escritura directa.
  await sesion(db,ADMIN,()=>rechaza(db.query(`insert into apertura_visitas(proyecto_id,responsable_id,dia_semana,hora_inicio,hora_fin) values($1,$2,2,'08:00','09:00')`,[PROY,r]),/permission denied|row-level security/));
  assert.equal(await sesion(db,OPER,async()=>(await db.query(`select count(*)::int n from apertura_visitas`)).rows[0].n),1);
  assert.equal(await sesion(db,CORP,async()=>(await db.query(`select count(*)::int n from apertura_visitas`)).rows[0].n),2);
  assert.equal(await sesion(db,OPER2,async()=>(await db.query(`select count(*)::int n from apertura_visitas`)).rows[0].n),0);
  await como(db,ADMIN);await db.query(`select public.borrar_visita_apertura($1)`,[v]);
  assert.equal((await db.query(`select count(*)::int n from apertura_visitas`)).rows[0].n,1);
 }finally{await db.close();}
});

test('enlace: token de 64 hex, estable, regenerable; null fuera del catálogo',async()=>{
 const db=new PGlite();
 try{await prepararV(db);await como(db,ADMIN);
  const r=await guardar(db,null,'Diego Michel',OPER,false);
  const t1=await sesion(db,OPER,async()=>(await db.query(`select public.mi_enlace_calendario() t`)).rows[0].t);
  assert.match(t1,/^[0-9a-f]{64}$/);
  assert.equal(await sesion(db,OPER,async()=>(await db.query(`select public.mi_enlace_calendario() t`)).rows[0].t),t1);
  assert.equal(await sesion(db,OPER2,async()=>(await db.query(`select public.mi_enlace_calendario() t`)).rows[0].t),null);
  await como(db,ADMIN);
  assert.equal((await db.query(`select public.enlace_calendario_responsable($1) t`,[r])).rows[0].t,t1);
  const t2=(await db.query(`select public.enlace_calendario_responsable($1,true) t`,[r])).rows[0].t;
  assert.notEqual(t2,t1);assert.match(t2,/^[0-9a-f]{64}$/);
  await como(db,CORP);await rechaza(db.query(`select public.enlace_calendario_responsable($1)`,[r]),/Solo administración/);
 }finally{await db.close();}
});

test('el token no es legible: tabla cerrada y sin columna en apertura_responsables',async()=>{
 const db=new PGlite();
 try{await prepararV(db);await como(db,ADMIN);
  await guardar(db,null,'Diego Michel',OPER,false);
  await sesion(db,OPER,async()=>{await db.query(`select public.mi_enlace_calendario()`);});
  for(const u of [OPER,OPER2,ADMIN])await sesion(db,u,()=>rechaza(db.query(`select * from apertura_calendario_tokens`),/permission denied/));
  assert.equal((await db.query(`select count(*)::int n from information_schema.columns where table_name='apertura_responsables' and column_name='token_calendario'`)).rows[0].n,0);
  await sesion(db,OPER,()=>rechaza(db.query(`select token_calendario from apertura_responsables`),/column .* does not exist/));
 }finally{await db.close();}
});

test('visitas: el encime se revisa entre todas las obras del mismo responsable',async()=>{
 const db=new PGlite();
 try{await prepararV(db);await como(db,ADMIN);
  const r=await guardar(db,null,'Diego Michel',OPER,false);
  const P2='00000000-0000-0000-0000-0000000000f4';
  await db.query(`insert into sucursales(nombre) values('otra')`);
  await db.query(`insert into apertura_proyectos(id,sucursal_id,responsable,objetivo_desde,objetivo_hasta) select $1,id,'y','2026-01-01','2026-02-01' from sucursales where nombre='otra'`,[P2]);
  await db.query(`select public.guardar_visita_apertura(null,$1,$2,1::smallint,'12:30','14:00',null,null,true)`,[PROY,r]);
  await rechaza(db.query(`select public.guardar_visita_apertura(null,$1,$2,1::smallint,'13:00','15:00',null,null,true)`,[P2,r]),/Ya existe una visita de esta persona ese día a esa hora\./);
  await db.query(`select public.guardar_visita_apertura(null,$1,$2,2::smallint,'13:00','15:00',null,null,true)`,[P2,r]);
 }finally{await db.close();}
});

test('calendario_ics_datos: solo service_role, sin dinero, sin cerrados, null con token desconocido o responsable inactivo',async()=>{
 const db=new PGlite();
 try{await prepararV(db);await como(db,ADMIN);
  const r=await guardar(db,null,'Diego Michel',null,true);
  await db.query(`update apertura_items set responsable_id=$1,inicio='2026-12-07',fin='2026-12-14',precio=987654.32 where id=$2`,[r,ITEM]);
  await db.query(`select public.crear_apertura_item_completo($1,'actividad','P1',null,'Cerrado',null,$2,'2026-12-01','2026-12-01')`,[PROY,r]);
  await db.query(`update apertura_items set estado='completado',evidencia='hecho' where nombre='Cerrado'`);
  await db.query(`select public.guardar_visita_apertura(null,$1,$2,1::smallint,'12:30','14:00',null,null,true)`,[PROY,r]);
  const t=(await db.query(`select public.enlace_calendario_responsable($1) t`,[r])).rows[0].t;
  await sesion(db,ADMIN,()=>rechaza(db.query(`select public.calendario_ics_datos($1)`,[t]),/permission denied/));
  await db.exec('set role service_role');
  const d=(await db.query(`select public.calendario_ics_datos($1) d`,[t])).rows[0].d;
  assert.equal(d.responsable,'Diego Michel');assert.equal(d.visitas.length,1);assert.equal(d.visitas[0].dia_semana,1);
  assert.deepEqual(d.items.map(i=>i.nombre),['x']);assert.ok(!JSON.stringify(d).includes('987654.32'));assert.ok(!('precio' in d.items[0]));
  assert.equal((await db.query(`select public.calendario_ics_datos('0'||repeat('a',63)) d`)).rows[0].d,null);
  await db.exec('reset role');
  await db.query(`update apertura_responsables set activo=false where id=$1`,[r]);
  await db.exec('set role service_role');
  assert.equal((await db.query(`select public.calendario_ics_datos($1) d`,[t])).rows[0].d,null);
  await db.exec('reset role');
 }finally{await db.close();}
});

test('ningún update ni delete de la migración va sin where',()=>{
 const sinComentarios=visitas.replace(/--.*$/gm,'');
 for(const m of sinComentarios.matchAll(/\b(update|delete from)\s+public\.\w+[^;]*;/gi))assert.match(m[0],/\bwhere\b/i,m[0]);
});

test('la prueba de producción termina en PRUEBAS OK',async()=>{
 const db=new PGlite();
 try{await prepararV(db);
  await rechaza(db.exec(load('supabase/pruebas/20261130120000_aperturas_visitas.sql')),/PRUEBAS OK/);
  assert.equal((await db.query(`select count(*)::int n from apertura_visitas`)).rows[0].n,0);
 }finally{await db.close();}
});
