import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^\uFEFF/,'');
const uber=load('supabase/migrations/20261218120000_uber_eats.sql');
const menu=load('supabase/migrations/20261217120000_menu_dodo.sql');
const migracion=load('supabase/migrations/20261218150000_menu_uber.sql');
const pruebas=load('supabase/pruebas/20261218150000_menu_uber.sql');

// Lo mínimo de Supabase, de Ventas y de Rappi que usan las migraciones de Uber Eats y Menú Dodo, con los CHECK y enums reales
// (copiado de tests/uberEats.test.mjs y tests/menuDodo.test.mjs; aquí perfiles.rol es el enum rol_usuario como en producción).
const BASE=`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
 create type rol_usuario as enum ('cajero','encargado','gerente','admin','corporativo');
 create table sucursales(id uuid primary key default gen_random_uuid(),nombre text not null unique);
 insert into sucursales(id,nombre) values('00000000-0000-0000-0000-0000000000b1','Zapopan-1 La Calma'),('00000000-0000-0000-0000-0000000000b2','Guadalajara-1 López Mateos');
 create table perfiles(id uuid primary key,rol rol_usuario not null,activo boolean not null default true,debe_cambiar_contrasena boolean not null default false,sucursal_id uuid references sucursales(id));
 insert into perfiles values('00000000-0000-0000-0000-0000000000a1','admin',true,false,null),('00000000-0000-0000-0000-0000000000c1','corporativo',true,false,null),
  ('00000000-0000-0000-0000-0000000000d1','gerente',true,false,'00000000-0000-0000-0000-0000000000b2');
 create type categoria_producto as enum ('pizza','snack','postre','bebida','otro');
 create table productos_venta(dodo_id integer primary key,nombre text not null,categoria categoria_producto,
  tamano text check (tamano in ('pequeno','mediano','grande')),creado_en timestamptz not null default now());
 create function public.mi_rol() returns public.rol_usuario language sql stable security definer set search_path='' as $$select rol from public.perfiles where id=auth.uid() and activo and not debe_cambiar_contrasena$$;
 create function public.mi_sucursal() returns uuid language sql stable security definer set search_path='' as $$select sucursal_id from public.perfiles where id=auth.uid() and activo and not debe_cambiar_contrasena$$;
 create function ve_todas_las_sucursales() returns boolean language sql stable security definer set search_path=public as $$select coalesce(mi_rol()::text in ('admin','corporativo'),false)$$;
 create function ve_ventas(p_sucursal uuid) returns boolean language sql stable security definer set search_path=public as $$select coalesce((p_sucursal=mi_sucursal() and mi_rol()::text in ('gerente','admin')) or ve_todas_las_sucursales(),false)$$;
 create function ve_catalogo_ventas() returns boolean language sql stable security definer set search_path=public as $$select coalesce(mi_rol()::text in ('gerente','admin','corporativo'),false)$$;
 create function edita_finanzas() returns boolean language sql stable security definer set search_path=public as $$select coalesce(mi_rol()::text='admin',false)$$;
 create function hoy_mx() returns date language sql stable as $$select (now() at time zone 'America/Mexico_City')::date$$;
 create function public.sucursales_ventas() returns uuid[] language sql stable security definer set search_path='' as $$
  select case when public.ve_todas_las_sucursales() then coalesce((select array_agg(s.id) from public.sucursales s),'{}'::uuid[])
   when public.mi_rol()::text in ('gerente','admin') and public.mi_sucursal() is not null then array[public.mi_sucursal()] else '{}'::uuid[] end$$;
 create table rappi_tiendas(id text primary key check(id ~ '^MX[0-9]+$'),sucursal_id uuid not null references sucursales(id));
 create table rappi_productos(id bigint generated always as identity primary key,clave text not null unique,nombre text not null,dodo_id integer references productos_venta(dodo_id));
 create table precios_rappi(id uuid primary key default gen_random_uuid(),dodo_id integer not null references productos_venta(dodo_id),
  precio numeric(10,2) not null,vigente_desde date not null,fuente text not null,registrado_por uuid,creado_en timestamptz not null default now(),unique(dodo_id,vigente_desde));
 create table pl_parametros(clave text not null,valor numeric not null,vigente_desde date not null,primary key(clave,vigente_desde),
  constraint pl_parametros_clave_check check (clave in ('regalias_pct','shared_services_pct','rappi_pct','dlocal_pct','oxxo_pct','oxxo_participacion','netpay_pct','amex_pct','amex_participacion')));
 create function normalizar_nombre_producto(p text) returns text language sql immutable set search_path='' as $f$
  select translate(regexp_replace(lower(trim(p)),'\\s+',' ','g'),'áéíóúüñ','aeiouun') $f$;
 grant usage on schema public to authenticated,anon;grant select on perfiles,sucursales to authenticated;`;

async function preparar(){const db=new PGlite();await db.exec(BASE);await db.exec(uber);await db.exec(menu);await db.exec(migracion);return db;}
const como=(db,id)=>db.exec(`set role authenticated;select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',false);`);

test('Menú Dodo y Uber: la prueba SQL de la migración termina en PRUEBAS OK',async()=>{
 const db=await preparar();
 try{await assert.rejects(db.exec(pruebas),e=>{assert.match(e.message,/^PRUEBAS OK$/);return true;});}
 finally{await db.close();}
});

test('Menú Dodo y Uber: solo el admin liga; corporativo y gerente leen la liga pero no la cambian',async()=>{
 const db=await preparar();
 try{
  await db.exec(`insert into productos_venta values(1,'Pepperoni Mediano','pizza','mediano');
   insert into uber_productos(clave,nombre) values(repeat('a',64),'Pepperoni · 35 cm');
   insert into menu_articulos(nombre,tipo,seccion,dodo_id) values('Pepperoni','producto','pizzas',1);`);
  const id=(await db.query(`select id from uber_productos`)).rows[0].id,art=(await db.query(`select id from menu_articulos`)).rows[0].id;
  const liga=`select ligar_productos_uber('[{"id":${id},"articulo_id":"${art}"}]'::jsonb)`;
  for(const quien of ['00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000d1']){
   await como(db,quien);
   await assert.rejects(db.query(liga),/Solo el admin liga productos de Uber\./);
   await assert.rejects(db.query(`update uber_productos set menu_articulo_id=null`),/permission denied/);
   await db.exec('reset role');
  }
  await como(db,'00000000-0000-0000-0000-0000000000a1');
  assert.equal((await db.query(liga)).rows[0].ligar_productos_uber,1);
  await db.exec('reset role');await como(db,'00000000-0000-0000-0000-0000000000c1');
  assert.equal((await db.query(`select menu_articulo_id::text a from uber_productos`)).rows[0].a,art);
  await db.exec('reset role');
  assert.equal((await db.query(`select has_function_privilege('anon','ligar_productos_uber(jsonb)','execute') ok`)).rows[0].ok,false);
 }finally{await db.close();}
});
