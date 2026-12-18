import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
const migracion=load('supabase/migrations/20261218150000_nomina_aguinaldo.sql');
const pruebasSql=load('supabase/pruebas/20261218150000_nomina_aguinaldo.sql');

const ADMIN='00000000-0000-0000-0000-0000000000a1',CORP='00000000-0000-0000-0000-0000000000c1',OPER='00000000-0000-0000-0000-0000000000d1';
const BRANDON='00000000-0000-0000-0000-0000000000e1',GAEL='00000000-0000-0000-0000-0000000000e2';
const HELPER='HCM260306B93',SITRU='CMS230321FI8',INACTIVA='PHM2603064RA';
const C1='aguinaldo/2026/00000000-0000-0000-0000-000000000101.pdf',C2='aguinaldo/2026/00000000-0000-0000-0000-000000000102.pdf';
// Stubs con el comportamiento real: mi_rol (0004), ve_finanzas = admin|corporativo, edita_finanzas = admin (0030).
const BASE=`create role anon;create role authenticated;create schema auth;create schema storage;
 create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
 grant usage on schema auth to authenticated;grant usage on schema storage to authenticated;
 create table storage.buckets(id text primary key,name text not null,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid);
 alter table storage.objects enable row level security;
 create type rol_usuario as enum('admin','corporativo','operacion');
 create table perfiles(id uuid primary key,activo boolean,rol rol_usuario,nombre text);
 insert into perfiles values('${ADMIN}',true,'admin','Admin'),('${CORP}',true,'corporativo','Corporativo'),('${OPER}',true,'operacion','Operación');
 create function mi_rol() returns rol_usuario language sql stable security definer set search_path=public as $$select rol from perfiles where id=auth.uid() and activo$$;
 create function ve_finanzas() returns boolean language sql stable security definer set search_path=public as $$select coalesce(mi_rol()::text in ('admin','corporativo'),false)$$;
 create function edita_finanzas() returns boolean language sql stable security definer set search_path=public as $$select coalesce(mi_rol()::text='admin',false)$$;
 create function hoy_mx() returns date language sql stable as $$select date '2026-12-18'$$;
 create table sucursales(id uuid primary key default gen_random_uuid(),nombre text not null);
 create table personal(id uuid primary key default gen_random_uuid(),sucursal_id uuid references sucursales(id),codigo text not null);
 insert into personal(id,codigo) values('${BRANDON}','001'),('${GAEL}','003');
 create table razones_sociales(rfc text primary key,razon_social text not null,activa boolean not null default true,principal boolean not null default false);
 insert into razones_sociales values('${HELPER}','HELPER',true,true),('${SITRU}','SITRU',true,false),('${INACTIVA}','PIZZA',false,false);
 grant select on perfiles to authenticated;`;
const preparar=async db=>{await db.exec(BASE);await db.exec(migracion);await db.query(`insert into storage.objects(bucket_id,name) values('nomina-comprobantes',$1),('nomina-comprobantes',$2)`,[C1,C2]);};
const como=(db,id)=>db.exec(`select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',false)`);
const rechaza=(p,re)=>assert.rejects(p,e=>{assert.match(e.message,re);return true;});
const pago=(db,o={})=>{const v={concepto:'aguinaldo',anio:2026,personal:BRANDON,empresa:HELPER,monto:2457.6,fecha:'2026-12-18',referencia:'058-18/12/2026/18-145AUWIJ81',comprobante:C1,...o};
 return db.query(`select public.registrar_pago_nomina($1,$2,$3,$4,$5,$6,$7,$8) id`,[v.concepto,v.anio,v.personal,v.empresa,v.monto,v.fecha,v.referencia,v.comprobante]).then(r=>r.rows[0].id);};
const activos=async db=>(await db.query(`select personal_id,monto::float8 monto,referencia from nomina_pagos where anulado_en is null order by referencia`)).rows;

test('aguinaldo: solo administración registra; queda ligado a Personal y a la razón social',async()=>{
 const db=new PGlite();
 try{
  await preparar(db);
  await como(db,OPER);await rechaza(pago(db),/Solo administración/);
  await como(db,CORP);await rechaza(pago(db),/Solo administración/);
  await como(db,ADMIN);
  const id=await pago(db);
  const r=(await db.query(`select concepto,anio,personal_id,empresa_rfc,monto::float8 monto,fecha::text,referencia,comprobante_ruta,creado_por from nomina_pagos where id=$1`,[id])).rows[0];
  assert.deepEqual(r,{concepto:'aguinaldo',anio:2026,personal_id:BRANDON,empresa_rfc:HELPER,monto:2457.6,fecha:'2026-12-18',referencia:'058-18/12/2026/18-145AUWIJ81',comprobante_ruta:C1,creado_por:ADMIN});
 }finally{await db.close();}
});

test('aguinaldo: datos inválidos se rechazan y no se guarda nada',async()=>{
 const db=new PGlite();
 try{
  await preparar(db);await como(db,ADMIN);
  await rechaza(pago(db,{concepto:'bono'}),/solo se registran pagos de aguinaldo/);
  await rechaza(pago(db,{personal:'00000000-0000-0000-0000-0000000000ff'}),/persona de Personal/);
  await rechaza(pago(db,{empresa:INACTIVA}),/razón social/);
  await rechaza(pago(db,{monto:0}),/monto/);
  await rechaza(pago(db,{monto:10.005}),/monto/);
  await rechaza(pago(db,{fecha:'2026-12-19'}),/futura/);
  await rechaza(pago(db,{fecha:'2025-12-31'}),/anterior al año/);
  await rechaza(pago(db,{referencia:'  '}),/clave de rastreo/);
  await rechaza(pago(db,{comprobante:'otra/2026/00000000-0000-0000-0000-000000000101.pdf'}),/Adjunta el comprobante/);
  await rechaza(pago(db,{comprobante:'aguinaldo/2026/00000000-0000-0000-0000-000000000199.pdf'}),/No se encontró el comprobante/);
  assert.deepEqual(await activos(db),[]);
 }finally{await db.close();}
});

test('aguinaldo: la misma referencia no se registra dos veces; anulada sí se puede repetir',async()=>{
 const db=new PGlite();
 try{
  await preparar(db);await como(db,ADMIN);
  const id=await pago(db);
  await rechaza(pago(db,{personal:GAEL,comprobante:C2,referencia:' 058-18/12/2026/18-145auwij81 '}),/ya está registrada/);
  // Con otra razón social la misma referencia es otra transferencia.
  await pago(db,{personal:GAEL,empresa:SITRU,comprobante:C2});
  await rechaza(db.query(`select public.anular_pago_nomina($1,'x')`,[id]),/motivo/);
  await como(db,CORP);await rechaza(db.query(`select public.anular_pago_nomina($1,'Se capturó mal el monto')`,[id]),/Solo administración/);
  await como(db,ADMIN);
  await db.query(`select public.anular_pago_nomina($1,'Se capturó mal el monto')`,[id]);
  await rechaza(db.query(`select public.anular_pago_nomina($1,'Otra vez anulado')`,[id]),/ya está anulado/);
  await pago(db,{monto:2457.0});
  assert.deepEqual((await activos(db)).map(r=>r.monto).sort(),[2457,2457.6]);
 }finally{await db.close();}
});

test('aguinaldo: corporativo consulta, operación no ve nada',async()=>{
 const db=new PGlite();
 try{
  await preparar(db);await como(db,ADMIN);await pago(db);
  await db.exec('set role authenticated');
  try{
   await como(db,CORP);assert.equal((await db.query(`select count(*)::int n from nomina_pagos`)).rows[0].n,1);
   await como(db,OPER);assert.equal((await db.query(`select count(*)::int n from nomina_pagos`)).rows[0].n,0);
   await rechaza(db.query(`insert into nomina_pagos(concepto,anio,personal_id,empresa_rfc,monto,fecha,referencia,comprobante_ruta,creado_por) values('aguinaldo',2026,'${BRANDON}','${HELPER}',1,'2026-12-18','x','${C2}','${ADMIN}')`),/permission denied/);
  }finally{await db.exec('reset role');}
 }finally{await db.close();}
});

test('aguinaldo: el script de pruebas para Supabase termina en PRUEBAS OK y no deja nada',async()=>{
 const db=new PGlite();
 try{
  await db.exec(BASE);await db.exec(migracion);
  await rechaza(db.exec(pruebasSql),/PRUEBAS OK/);
  assert.equal((await db.query(`select count(*)::int n from nomina_pagos`)).rows[0].n,0);
  assert.equal((await db.query(`select count(*)::int n from storage.objects`)).rows[0].n,0);
 }finally{await db.close();}
});
