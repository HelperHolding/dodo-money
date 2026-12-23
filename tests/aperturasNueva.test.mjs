// HD-29 y HD-32: crear una apertura desde la app, vacía o con la lista base.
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
const visitas=load('supabase/migrations/20261130120000_aperturas_visitas.sql'),nueva=load('supabase/migrations/20261222233000_nueva_apertura.sql');
// Con la carga real de la primera apertura (521 registros).
const preparar=async()=>{const db=new PGlite();await db.exec(BASE);await db.exec(aperturas);await db.exec(load('supabase/cargas/0037_dodo_2.sql'));
 for(const m of previas)await db.exec(m);await db.exec(rol);await db.exec(resp);await db.exec('create role service_role');await db.exec(visitas);await db.exec(nueva);
 await db.exec("insert into sucursales(nombre) values('Zapopan-3 Belenes'),('Guadalajara-5 Oblatos')");return db;};
const como=(db,id)=>db.exec(`select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',false)`);
const rechaza=(p,re)=>assert.rejects(p,e=>{assert.match(e.message,re);return true;});
const suc=async(db,n)=>(await db.query('select id from sucursales where nombre=$1',[n])).rows[0].id;
const crear=async(db,s,{resp='Julio Verdeja',desde='2027-02-01',hasta='2027-02-05',pres=null,base=true}={})=>(await db.query('select public.crear_apertura_proyecto($1,$2,$3,$4,$5,$6) id',[s,resp,desde,hasta,pres,base])).rows[0].id;
const items=async(db,p)=>(await db.query('select * from apertura_items where proyecto_id=$1 order by clave',[p])).rows;

test('nueva apertura: la lista base trae solo actividades y validaciones originales, limpias',async()=>{
 const db=await preparar();
 try{await como(db,ADMIN);
  const lm=(await db.query('select id from apertura_proyectos')).rows[0].id;
  // En el origen hay avance, un nombre editado, un pendiente a mano y una división: nada de eso pasa a la nueva.
  const t1=(await items(db,lm)).find(i=>i.clave==='T-001');
  await db.query('select public.actualizar_apertura_item($1,$2,$3)',[t1.id,t1.revision,{estado:'completado',evidencia:'Contrato firmado',nombre:'Local de López Mateos',notas:'x',inicio:'2026-10-07',fin:'2026-10-11'}]);
  await db.query("select public.crear_apertura_item_completo($1,'actividad','P1',null,'Pendiente a mano',null,null,null,null)",[lm]);
  const t2=(await items(db,lm)).find(i=>i.clave==='T-002');
  await db.query('select public.dividir_apertura_item($1,$2)',[t2.id,JSON.stringify([{nombre:'A'},{nombre:'B'}])]);
  const p=await crear(db,await suc(db,'Zapopan-3 Belenes'));
  const n=await items(db,p);
  assert.equal(n.length,134);
  assert.deepEqual([...new Set(n.map(i=>i.tipo))].sort(),['actividad','tecnico']);
  assert.ok(n.every(i=>i.estado==='pendiente'&&i.fuente==='Lista base'&&[i.inicio,i.fin,i.responsable,i.responsable_id,i.precio,i.cantidad,i.evidencia,i.notas].every(x=>x===null)));
  assert.equal(n.find(i=>i.clave==='T-001').nombre,'Buscar local');
  // Una segunda apertura sale de la original, no de la copia; el origen no cambia.
  assert.equal((await items(db,await crear(db,await suc(db,'Guadalajara-5 Oblatos')))).length,134);
  assert.equal((await items(db,lm)).length,521+1+2);
  const h=(await db.query('select anterior,nuevo,usuario_id from apertura_proyecto_historial where proyecto_id=$1',[p])).rows;
  assert.equal(h.length,1);assert.equal(h[0].usuario_id,ADMIN);assert.equal(h[0].nuevo.objetivo_hasta,'2027-02-05');
 }finally{await db.close();}
});

test('nueva apertura: vacía, sin repetir sucursal, con datos válidos y solo administración',async()=>{
 const db=await preparar();
 try{const s=await suc(db,'Zapopan-3 Belenes');
  for(const u of [CORP,OPER,OPER2,INACT]){await como(db,u);await rechaza(crear(db,s),/Solo administración/);}
  await como(db,ADMIN);
  await rechaza(crear(db,null),/Elige una sucursal/);
  await rechaza(crear(db,s,{resp:'  '}),/Escribe el responsable/);
  await rechaza(crear(db,s,{desde:null}),/Pon las dos fechas/);
  await rechaza(crear(db,s,{hasta:'2027-01-31'}),/no puede ser anterior/);
  await rechaza(crear(db,s,{pres:-1}),/Presupuesto inválido/);
  assert.equal((await items(db,await crear(db,s,{base:false,pres:100}))).length,0);
  await rechaza(crear(db,s),/ya tiene un proyecto/);
 }finally{await db.close();}
});

test('nueva apertura: la prueba de producción da PRUEBAS OK y no deja nada',async()=>{
 const db=await preparar();
 try{await db.exec(nueva);
  await rechaza(db.exec(load('supabase/pruebas/20261222233000_nueva_apertura.sql')),/PRUEBAS OK — nueva apertura con 134/);
  assert.equal(Number((await db.query('select count(*) c from apertura_proyectos')).rows[0].c),1);
 }finally{await db.close();}
});

test('nueva apertura: el botón y la pantalla son solo de administración',()=>{
 assert.match(load('app/aperturas/page.tsx'),/puedeEditarCompras\(perfil\.rol\)&&<Link className="boton" href="\/aperturas\/nueva">Nueva apertura/);
 assert.match(load('app/aperturas/nueva/page.tsx'),/if\(!puedeEditarCompras\(perfil\.rol\)\)redirect\('\/aperturas'\)/);
});
