import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^\uFEFF/,'');
const migracion=load('supabase/migrations/20261218120000_uber_eats.sql');
const pruebas=load('supabase/pruebas/20261218120000_uber_eats.sql');

// Lo mínimo de Supabase y de Ventas que usa la migración, copiado de 0001, 0004, 0006, 0012, 0025, 0048 y 20261127160000.
const BASE=`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
 create type rol_usuario as enum ('cajero','encargado','gerente','admin','corporativo');
 create table sucursales(id uuid primary key default gen_random_uuid(),nombre text not null);
 insert into sucursales(id,nombre) values('00000000-0000-0000-0000-0000000000b1','Zapopan-1 La Calma'),('00000000-0000-0000-0000-0000000000b2','Guadalajara-1 López Mateos');
 create table perfiles(id uuid primary key,rol rol_usuario not null,activo boolean not null default true,debe_cambiar_contrasena boolean not null default false,sucursal_id uuid references sucursales(id));
 insert into perfiles values('00000000-0000-0000-0000-0000000000a1','admin',true,false,null),('00000000-0000-0000-0000-0000000000c1','corporativo',true,false,null),
  ('00000000-0000-0000-0000-0000000000d1','gerente',true,false,'00000000-0000-0000-0000-0000000000b2');
 create table productos_venta(dodo_id integer primary key,nombre text not null);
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
 grant usage on schema public to authenticated,anon;grant select on perfiles,sucursales to authenticated;`;

async function preparar(){const db=new PGlite();await db.exec(BASE);await db.exec(migracion);return db;}
const como=(db,id)=>db.exec(`set role authenticated;select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',false);`);

test('Uber Eats: la prueba SQL de la migración termina en PRUEBAS OK',async()=>{
 const db=await preparar();
 try{await assert.rejects(db.exec(pruebas),e=>{assert.match(e.message,/^PRUEBAS OK$/);return true;});}
 finally{await db.close();}
});

test('Uber Eats: un gerente solo lee los pedidos de su sucursal',async()=>{
 const db=await preparar();
 try{
  await db.exec(`select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000a1"}',false);
   select importar_uber('00000000-0000-0000-0000-0000000000b1','{"id":"99999999-0000-4000-8000-0000000000aa","nombre":"La Calma"}','portal-uber-x.json',repeat('a',64),
    jsonb_build_array(jsonb_build_object('uber_id','99999999-0000-4000-8000-000000000001','pedido','5CE5C','fecha',hoy_mx(),'hora','20:45','estado','Finalizado','subtotal',428,'promo_restaurante',131.6,
     'comision',63.02,'cargo_oferta',9.99,'ajuste_marketing',65.8,'retencion_iva',19.33,'retencion_isr',8.09,'otros',0,'neto',261.77,'conceptos','{}'::jsonb)),
    jsonb_build_array(jsonb_build_object('uber_id','99999999-0000-4000-8000-000000000001','linea',1,'nombre','Cheeseburger','opciones','30 cm','cantidad',1,'importe',279,'clave',repeat('b',64)),
     jsonb_build_object('uber_id','99999999-0000-4000-8000-000000000001','linea',2,'nombre','Pepperoni','opciones','35 cm','cantidad',1,'importe',149,'clave',repeat('c',64))));`);
  await como(db,'00000000-0000-0000-0000-0000000000d1');
  assert.equal((await db.query('select count(*)::int n from uber_ordenes')).rows[0].n,0);
  assert.equal((await db.query('select count(*)::int n from uber_lineas')).rows[0].n,0);
  await db.exec('reset role');await como(db,'00000000-0000-0000-0000-0000000000c1');
  assert.equal((await db.query('select count(*)::int n from uber_lineas')).rows[0].n,2);
  await assert.rejects(db.exec(`update uber_ordenes set sumar=false`),/permission denied/);
 }finally{await db.close();}
});
