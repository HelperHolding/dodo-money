import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^﻿/,'');
const migracion=load('supabase/migrations/20261208120000_inventario_costos.sql');
const pruebas=load('supabase/pruebas/20261208120000_inventario_costos.sql');

// Stubs como en Supabase: rol es enum en perfiles; ve_compras/edita_compras como en 0011 (por mi_rol).
const BASE=`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
 create type rol_usuario as enum('operacion','encargado','gerente','admin','corporativo');
 create table public.perfiles(id uuid primary key,activo boolean not null default true,rol rol_usuario not null);
 insert into public.perfiles values('00000000-0000-0000-0000-0000000000a1',true,'admin'),('00000000-0000-0000-0000-0000000000c1',true,'corporativo'),('00000000-0000-0000-0000-0000000000e1',true,'encargado');
 create function public.mi_rol() returns rol_usuario language sql stable as $$select rol from public.perfiles where id=auth.uid() and activo$$;
 create function public.ve_compras() returns boolean language sql stable security definer set search_path=public as $$select coalesce(public.mi_rol()::text in ('admin','corporativo'),false)$$;
 create function public.edita_compras() returns boolean language sql stable security definer set search_path=public as $$select coalesce(public.mi_rol()::text='admin',false)$$;`;

const nueva=async()=>{const db=new PGlite();await db.exec(BASE);await db.exec(migracion);return db;};
const como=(db,id)=>db.query(`select set_config('request.jwt.claims',$1,false)`,[JSON.stringify({sub:id,role:'authenticated'})]);

test('costos de inventario: la prueba SQL de Sebastián termina en PRUEBAS OK',async()=>{
 const db=await nueva();
 try{await assert.rejects(db.exec(pruebas),e=>{assert.match(e.message,/^PRUEBAS OK$/);return true;});}
 finally{await db.close();}
});

test('costos de inventario: encargado no captura; fecha fuera de rango se rechaza',async()=>{
 const db=await nueva();
 try{
  await como(db,'00000000-0000-0000-0000-0000000000e1');
  await assert.rejects(db.query("select fijar_costo_inventario('11f19a1d8c26e9b680cb86a4d4cfbff0','Parmesano','kg',10,'2026-11-01',null)"),/Solo administración/);
  await como(db,'00000000-0000-0000-0000-0000000000a1');
  await assert.rejects(db.query("select fijar_costo_inventario('11f19a1d8c26e9b680cb86a4d4cfbff0','Parmesano','kg',10,'2023-12-31',null)"),/Fecha inválida/);
  await assert.rejects(db.query("select fijar_costo_inventario('11f19a1d8c26e9b680cb86a4d4cfbff0','  ','kg',10,'2026-11-01',null)"),/Falta el nombre/);
  await db.query("select fijar_costo_inventario('11f19a1d8c26e9b680cb86a4d4cfbff0','Parmesano','kg',348.66,'2026-11-01','Factura')");
  const {rows}=await db.query("select unidad,costo::text,nota from inventario_costos where nombre='Parmesano'");
  assert.deepEqual(rows,[{unidad:'kg',costo:'348.660000',nota:'Factura'}]);
 }finally{await db.close();}
});
