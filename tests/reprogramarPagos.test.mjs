import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^﻿/,'').replace(/\r\n/g,'\n');
const correccion=load('supabase/correcciones/2026-12-18_reprogramar_pagos.sql');
const corte=correccion.indexOf('-- ============ BLOQUE 2');
const bloque1=correccion.slice(0,corte), bloque2=correccion.slice(corte);
// Las funciones reales de la app: programar_pago (0045) y programar_pago_detalle + historial (0046).
const m45=load('supabase/migrations/0045_programar_cualquier_dia.sql'), m46=load('supabase/migrations/0046_programacion_facturas.sql');
const tramo=(t,desde,hasta)=>{const i=t.indexOf(desde);assert.ok(i>=0&&t.indexOf(hasta,i)>i,desde);return t.slice(i,t.indexOf(hasta,i)+hasta.length);};
const programarPago=tramo(m45,'create or replace function programar_pago(','end $$;');
const historial=tramo(m46,'create table public.factura_programacion_historial','creado_en timestamptz not null default now()\n);');
const detalle=tramo(m46,'create function public.programar_pago_detalle(','end $$;');
// Notas internas reales (0053): la tabla con sus checks y agregar_compra_nota.
const m53=load('supabase/migrations/0053_notas_compras.sql');
const notas=tramo(m53,'create table public.compra_notas','check(num_nonnulls(factura_id,orden_id)=1)\n);')+tramo(m53,'create function public.agregar_compra_nota(','end $$;');

const A='00000000-0000-0000-0000-0000000000a1';
const BASE=`create role anon;create role authenticated;create schema auth;
 create table auth.users(id uuid primary key,email text);
 create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
 create type rol_usuario as enum('admin','corporativo','cajero');
 create table perfiles(id uuid primary key,nombre text,rol rol_usuario,activo boolean);
 insert into auth.users values('${A}','SCervera@dodopizza.mx'),('00000000-0000-0000-0000-0000000000a2','otro@dodopizza.mx');
 insert into perfiles values('${A}','Sebastián','admin',true),('00000000-0000-0000-0000-0000000000a2','Otro','admin',true);
 create function ve_compras() returns boolean language sql stable as $$select exists(select 1 from public.perfiles where id=auth.uid() and rol in ('admin','corporativo'))$$;
 create function edita_compras() returns boolean language sql stable as $$select exists(select 1 from public.perfiles where id=auth.uid() and rol='admin')$$;
 create function exigir_admin_compras() returns void language plpgsql as $$begin if not public.edita_compras() then raise exception 'Solo administración.';end if;end$$;
 create function hoy_mx() returns date language sql stable as $$select date '2026-12-18'$$;
 create type forma_pago as enum('transferencia','efectivo','tarjeta','cheque');
 create type estado_factura as enum('por_pagar','parcial','pagada','cancelada');
 create table proveedores(id uuid primary key default gen_random_uuid(),razon_social text not null,nombre_comercial text);
 create table facturas(id uuid primary key,tipo text not null default 'ingreso',estado estado_factura not null default 'por_pagar',serie text,folio text,uuid text,uuid_manual text,
  saldo_base numeric not null default 100,vence_el date not null default '2026-12-10',pago_programado_el date,pago_programado_forma forma_pago,proveedor_id uuid,
  revision_nota text,revisada_en timestamptz,creado_en timestamptz not null default '2026-12-01');
 -- Como neto_factura() real: sin usuario que vea Compras (SQL Editor) el saldo sale null.
 create view facturas_saldo as select f.*, case when public.ve_compras() then f.saldo_base end as saldo from facturas f;
 create table ordenes_compra(id uuid primary key);`;
const f=n=>`00000000-0000-0000-0000-0000000000f${n}`;
const DATOS=`insert into proveedores(razon_social) values('Proveedor Uno');
 insert into facturas(id,folio,pago_programado_el,pago_programado_forma,estado,revision_nota,revisada_en) values
  ('${f(1)}','F1',null,null,'por_pagar',null,null),
  ('${f(2)}','F2',null,null,'parcial',null,null),
  ('${f(3)}','F3','2026-12-18','cheque','por_pagar',null,null),
  ('${f(4)}','F4','2026-12-12','transferencia','por_pagar',null,null),
  ('${f(5)}','F5',null,null,'por_pagar',null,null),
  ('${f(6)}','F6',null,null,'por_pagar',null,null),
  ('${f(7)}','F7','2026-12-22','transferencia','por_pagar',null,null),
  ('${f(8)}','F8',null,null,'pagada',null,null),
  ('${f(9)}','F9',null,null,'por_pagar','Autorizado, se programa pago 23-12-26','2026-12-11'),
  ('${f(0)}','F0',null,null,'por_pagar',null,null);
 insert into compra_notas(factura_id,texto,creado_en,usuario_id) values
  ('${f(1)}','Pago 19/12 acordado','2026-12-05','${A}'),('${f(1)}','Se programa el pago para el 22/12/2026','2026-12-10','${A}'),
  ('${f(2)}','Pago 5/01 por transferencia','2026-12-15','${A}'),
  ('${f(3)}','Programado para el 30 de diciembre en efectivo','2026-12-12','${A}'),
  ('${f(5)}','pago el 15/12','2026-12-08','${A}'),
  ('${f(6)}','Se paga cuando llegue el material','2026-12-08','${A}'),
  ('${f(7)}','pago 22/12','2026-12-08','${A}'),
  ('${f(8)}','pago 22/12','2026-12-08','${A}'),
  ('${f(0)}','El material llega el 20/12','2026-12-08','${A}');`;

async function preparar(){
 const db=new PGlite();
 await db.exec(BASE);await db.exec(programarPago);await db.exec(historial);await db.exec(detalle);await db.exec(notas);await db.exec(DATOS);
 return db;
}
// Como el SQL Editor: corre el bloque completo y muestra el resultado de la última consulta.
const revisar=async db=>(await db.exec(bloque1)).at(-1).rows.map(r=>({folio:r.factura,accion:r.accion,propuesta:r.fecha_propuesta?.toISOString().slice(0,10)??null,forma:r.forma_propuesta,aplicar:Number(r.filas_aplicar)}));
// Si falla, el SQL Editor revierte la transacción; aquí se hace a mano para seguir usando la base.
// Sustituye los valores del 18/12 por los de cada caso de prueba.
const aplicar=(db,esperado,manual='')=>db.exec(bloque2.replace('v_esperado integer := 0','v_esperado integer := '+esperado)
 .replace(/insert into reprogramar_manual values[\s\S]*?\n\ndo \$\$/,()=>(manual?`insert into reprogramar_manual values ${manual};`:'')+'\n\ndo $$'))
 .catch(async e=>{await db.exec('rollback');throw e;});

test('reprogramar pagos: el bloque 1 encuentra la fecha de la nota y separa lo que hay que decidir',async()=>{
 const db=await preparar();
 try{
  const filas=await revisar(db);
  const por=Object.fromEntries(filas.map(r=>[r.folio,r]));
  assert.deepEqual(Object.keys(por).sort(),['F1','F2','F3','F4','F5','F6','F9']);
  assert.deepEqual(por.F1,{folio:'F1',accion:'aplicar',propuesta:'2026-12-22',forma:'transferencia',aplicar:4}); // la nota más reciente manda
  assert.equal(por.F2.propuesta,'2027-01-05'); // sin año: el siguiente si quedaría en el pasado
  assert.deepEqual([por.F3.propuesta,por.F3.forma],['2026-12-30','cheque']); // conserva la forma ya programada
  assert.equal(por.F9.propuesta,'2026-12-23'); // también la nota de revisión
  for(const x of ['F4','F5','F6'])assert.deepEqual([por[x].accion,por[x].propuesta],['decidir',null]);
 }finally{await db.close();}
});

test('reprogramar pagos: el bloque 2 exige el conteo, programa con la función de la app y deja historial',async()=>{
 const db=await preparar();
 try{
  await assert.rejects(aplicar(db,3),/Hay 4 facturas para reprogramar desde la nota y esperabas 3/);
  assert.equal((await db.query(`select count(*)::int n from factura_programacion_historial`)).rows[0].n,0);
  await aplicar(db,4,`('${f(4)}','2026-12-26','transferencia',null)`);
  const r=(await db.query(`select folio,pago_programado_el::text fecha,pago_programado_forma::text forma from facturas where folio in ('F1','F2','F3','F4','F9') order by folio`)).rows;
  assert.deepEqual(r,[{folio:'F1',fecha:'2026-12-22',forma:'transferencia'},{folio:'F2',fecha:'2027-01-05',forma:'transferencia'},
   {folio:'F3',fecha:'2026-12-30',forma:'cheque'},{folio:'F4',fecha:'2026-12-26',forma:'transferencia'},{folio:'F9',fecha:'2026-12-23',forma:'transferencia'}]);
  const h=(await db.query(`select count(*)::int n,count(*) filter(where usuario_id='${A}')::int de_sebastian from factura_programacion_historial`)).rows[0];
  assert.deepEqual(h,{n:5,de_sebastian:5});
  assert.deepEqual((await revisar(db)).map(x=>x.folio).sort(),['F5','F6']); // solo queda lo que hay que decidir
  await aplicar(db,0); // idempotente: una segunda corrida no cambia nada
  assert.equal((await db.query(`select count(*)::int n from factura_programacion_historial`)).rows[0].n,5);
 }finally{await db.close();}
});

test('reprogramar pagos: una fecha de manual que ya pasó la rechaza la función de la app',async()=>{
 const db=await preparar();
 try{
  await assert.rejects(aplicar(db,4,`('${f(5)}','2026-12-15','transferencia',null)`),/fecha que ya pasó/);
  assert.equal((await db.query(`select count(*)::int n from factura_programacion_historial`)).rows[0].n,0);
 }finally{await db.close();}
});

test('reprogramar pagos: los valores del 18/12 tal cual reprograman las 6 facturas al 23/12 con sus notas',async()=>{
 const db=await preparar();
 try{
  const ids=[...correccion.matchAll(/^ \('([0-9a-f-]{36})', '2026-12-23'/gm)].map(m=>m[1]);
  assert.equal(ids.length,6);
  await db.exec(`insert into facturas(id,folio,pago_programado_el,pago_programado_forma) values ${ids.map((id,i)=>`('${id}','R${i}','2026-12-0${i%2?2:4}','transferencia')`).join(',')}`);
  await db.exec(`delete from compra_notas;update facturas set revision_nota=null;`); // sin otras notas: el bloque 1 da 0 «aplicar», como en producción
  await db.exec(bloque2);
  const r=(await db.query(`select pago_programado_el::text fecha,pago_programado_forma::text forma,count(*)::int n from facturas where id = any($1) group by 1,2 order by 2`,[ids])).rows;
  assert.deepEqual(r,[{fecha:'2026-12-23',forma:'tarjeta',n:1},{fecha:'2026-12-23',forma:'transferencia',n:5}]);
  const notas=(await db.query(`select texto from compra_notas where factura_id = any($1) and usuario_id='${A}' order by texto`,[ids])).rows.map(x=>x.texto);
  assert.equal(notas.length,3);assert.match(notas.join('|'),/PayWise/);assert.match(notas.join('|'),/factura del 40 %/);
  assert.equal((await db.query(`select count(*)::int n from factura_programacion_historial where factura_id = any($1)`,[ids])).rows[0].n,6);
 }finally{await db.close();}
});

test('reprogramar pagos: en otro proyecto (perfiles con user_id) el bloque 2 se detiene con un mensaje claro',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create schema auth;create table auth.users(id uuid primary key,email text);create table perfiles(user_id uuid,nombre text,rol text,activo boolean);
   create table facturas(id uuid primary key);create function hoy_mx() returns date language sql as $$select current_date$$;`);
  await assert.rejects(db.exec(bloque2),/Este no es el proyecto de dodo-money/);
 }finally{await db.close();}
});
