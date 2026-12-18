import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^﻿/,'');
const migracion=load('supabase/migrations/20261217120000_menu_dodo.sql');
const pruebas=load('supabase/pruebas/20261217120000_menu_dodo.sql');

// Lo mínimo de Supabase y de las tablas que toca la migración, con los CHECK reales.
// Las funciones de rol son security definer, como en producción, para que authenticated lea perfiles.
const BASE=`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
 create table sucursales(id uuid primary key default gen_random_uuid(),nombre text not null unique);
 insert into sucursales(id,nombre) values('00000000-0000-0000-0000-00000000005a','Zapopan-1 La Calma'),('00000000-0000-0000-0000-00000000005b','Guadalajara-1 López Mateos');
 create table perfiles(id uuid primary key,activo boolean,rol text,sucursal_id uuid);
 insert into perfiles values('00000000-0000-0000-0000-0000000000a1',true,'admin',null),('00000000-0000-0000-0000-0000000000c1',true,'corporativo',null),
  ('00000000-0000-0000-0000-0000000000e1',true,'gerente','00000000-0000-0000-0000-00000000005b');
 create function mi_rol() returns text language sql stable security definer as $$select rol from public.perfiles where id=auth.uid()$$;
 create function mi_sucursal() returns uuid language sql stable security definer as $$select sucursal_id from public.perfiles where id=auth.uid()$$;
 create function ve_todas_las_sucursales() returns boolean language sql stable security definer as $$select coalesce(public.mi_rol() in ('admin','corporativo'),false)$$;
 create function ve_ventas(p uuid) returns boolean language sql stable security definer as $$select coalesce((p=public.mi_sucursal() and public.mi_rol() in ('gerente','admin')) or public.ve_todas_las_sucursales(),false)$$;
 create function ve_catalogo_ventas() returns boolean language sql stable security definer as $$select coalesce(public.mi_rol() in ('gerente','admin','corporativo'),false)$$;
 create function edita_finanzas() returns boolean language sql stable security definer as $$select coalesce(public.mi_rol()='admin',false)$$;
 create type categoria_producto as enum ('pizza','snack','postre','bebida','otro');
 create table productos_venta(dodo_id integer primary key,nombre text not null,categoria categoria_producto,
  tamano text check (tamano in ('pequeno','mediano','grande')),creado_en timestamptz not null default now());
 insert into productos_venta values(1,'Pepperoni Mediano','pizza','mediano'),(2,'Coca-Cola 0,6 L','bebida',null),(3,'Dip BBQ Dip','otro',null);
 create table rappi_tiendas(id text primary key check(id ~ '^MX[0-9]+$'),sucursal_id uuid not null references sucursales(id));
 insert into rappi_tiendas values('MX1','00000000-0000-0000-0000-00000000005a');
 create table rappi_productos(id bigint generated always as identity primary key,clave text not null unique,nombre text not null,dodo_id integer references productos_venta(dodo_id));
 create table precios_rappi(id uuid primary key default gen_random_uuid(),dodo_id integer not null references productos_venta(dodo_id),
  precio numeric(10,2) not null,vigente_desde date not null,fuente text not null,registrado_por uuid,creado_en timestamptz not null default now(),unique(dodo_id,vigente_desde));
 insert into precios_rappi(dodo_id,precio,vigente_desde,fuente) values(1,159,'2026-10-29','Menú'),(1,165,'2026-12-01','Menú'),(2,41,'2026-10-29','Menú');
 create table pl_parametros(clave text not null,valor numeric not null,vigente_desde date not null,primary key(clave,vigente_desde),
  constraint pl_parametros_clave_check check (clave in ('regalias_pct','shared_services_pct','rappi_pct','dlocal_pct','oxxo_pct','oxxo_participacion','netpay_pct','amex_pct','amex_participacion')));
 create function normalizar_nombre_producto(p text) returns text language sql immutable set search_path='' as $f$
  select translate(regexp_replace(lower(trim(p)),'\\s+',' ','g'),'áéíóúüñ','aeiouun') $f$;`;

const como=async(db,id)=>db.exec(`select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',false);set role authenticated;`);
const nuevaBase=async()=>{const db=new PGlite();await db.exec(BASE);await db.exec(migracion);return db;};

test('menú Dodo: la prueba SQL de Sebastián termina en PRUEBAS OK',async()=>{
 const db=await nuevaBase();
 try{await assert.rejects(db.exec(pruebas),e=>{assert.match(e.message,/^PRUEBAS OK$/);return true;});}
 finally{await db.close();}
});

test('menú Dodo: copia la lista Rappi con su historial a la sucursal de la tienda Rappi',async()=>{
 const db=await nuevaBase();
 try{
  const r=(await db.query(`select a.dodo_id,p.precio::float precio,p.vigente_desde::text desde,p.sucursal_id::text s,p.canal,p.se_vende
   from menu_precios p join menu_articulos a on a.id=p.articulo_id order by 1,3`)).rows;
  assert.deepEqual(r,[
   {dodo_id:1,precio:159,desde:'2026-10-29',s:'00000000-0000-0000-0000-00000000005a',canal:'rappi',se_vende:true},
   {dodo_id:1,precio:165,desde:'2026-12-01',s:'00000000-0000-0000-0000-00000000005a',canal:'rappi',se_vende:true},
   {dodo_id:2,precio:41,desde:'2026-10-29',s:'00000000-0000-0000-0000-00000000005a',canal:'rappi',se_vende:true}]);
  assert.equal((await db.query(`select seccion from menu_articulos where dodo_id=2`)).rows[0].seccion,'bebidas');
 }finally{await db.close();}
});

test('menú Dodo: la app no escribe directo y precios_rappi queda de solo lectura',async()=>{
 const db=await nuevaBase();
 try{
  for(const t of ['menu_articulos','menu_combo_piezas','menu_precios','precios_rappi'])for(const p of ['insert','update','delete'])
   assert.equal((await db.query(`select has_table_privilege('authenticated','${t}','${p}') ok`)).rows[0].ok,false,`${t} ${p}`);
 }finally{await db.close();}
});

test('menú Dodo: el gerente solo ve precios de su sucursal',async()=>{
 const db=await nuevaBase();
 try{
  await db.exec(`insert into menu_precios(articulo_id,sucursal_id,canal,precio,se_vende,vigente_desde)
   select id,'00000000-0000-0000-0000-00000000005b','tienda',149,true,'2026-12-01' from menu_articulos where dodo_id=1`);
  await como(db,'00000000-0000-0000-0000-0000000000e1');
  const s=(await db.query(`select distinct sucursal_id::text s from menu_precios`)).rows.map(r=>r.s);
  assert.deepEqual(s,['00000000-0000-0000-0000-00000000005b']);
  await assert.rejects(db.query(`select guardar_menu_precios('2027-01-01','[]'::jsonb)`),/Solo el admin/);
 }finally{await db.close();}
});

test('Costeo ya no lee precios_rappi: usa el canal rappi de Menú Dodo',()=>{
 for(const f of ['app/ventas/costos/precios.ts','app/ventas/costos/productos/[id]/page.tsx']){
  const t=load(f);
  assert.doesNotMatch(t,/from\("precios_rappi"\)/,f);
  assert.match(t,/menu_precios/,f);
 }
});
