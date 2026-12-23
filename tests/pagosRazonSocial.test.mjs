import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^﻿/,'');
const migracion=load('supabase/migrations/20261211120000_pagos_razon_social.sql');
const ADMIN='00000000-0000-0000-0000-0000000000a1';
const PROV='00000000-0000-0000-0000-0000000000b1';
const F_HELPER='00000000-0000-0000-0000-0000000000f1',F_HELPER2='00000000-0000-0000-0000-0000000000f2',F_SITRU='00000000-0000-0000-0000-0000000000f3';

// Lo mínimo de Supabase y de compras; registrar_pago_simple "base" solo crea el pago y sus aplicaciones.
async function base(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select '${ADMIN}'::uuid$$;
 create table perfiles(id uuid primary key);insert into perfiles values('${ADMIN}');
 create function public.exigir_admin_compras() returns void language sql as $$select$$;
 create table razones_sociales(rfc text primary key,razon_social text not null,principal boolean not null default false,activa boolean not null default true);
 create table razones_sociales_historial(id bigint generated always as identity primary key,rfc text not null references razones_sociales,datos jsonb not null,usuario_id uuid not null references perfiles(id),creado_en timestamptz not null default now());
 insert into razones_sociales values('HCM260306B93','HELPER COMERCIALIZADORA MASTER',true,true),('CMS230321FI8','COMERCIALIZADORA MASTER SITRU',false,true);
 create table facturas(id uuid primary key,rfc_receptor text not null);
 insert into facturas values('${F_HELPER}','HCM260306B93'),('${F_HELPER2}','HCM260306B93'),('${F_SITRU}','CMS230321FI8');
 create table pagos(id uuid primary key default gen_random_uuid(),proveedor_id uuid,fecha date,monto numeric,forma text,cuenta_origen text,referencia text,
  comprobante_ruta text,anulado_en timestamptz,solicitud_id uuid,solicitud_datos jsonb,creado_en timestamptz not null default now());
 create table pago_aplicaciones(id bigserial primary key,pago_id uuid references pagos(id),factura_id uuid references facturas(id),monto numeric);
 create function public.registrar_pago_simple(p_datos jsonb) returns uuid language plpgsql as $$declare v uuid;begin
  select id into v from public.pagos where solicitud_id=(p_datos->>'solicitud')::uuid;
  if found then return v;end if;
  insert into public.pagos(proveedor_id,fecha,monto,forma,cuenta_origen,referencia,comprobante_ruta,solicitud_id,solicitud_datos)
  values((p_datos->>'proveedor')::uuid,(p_datos->>'fecha')::date,(p_datos->>'monto')::numeric,p_datos->>'origen',p_datos->>'cuenta',p_datos->>'referencia',p_datos->>'comprobante',(p_datos->>'solicitud')::uuid,p_datos) returning id into v;
  insert into public.pago_aplicaciones(pago_id,factura_id,monto) select v,x.factura_id,x.monto from jsonb_to_recordset(p_datos->'aplicaciones') x(factura_id uuid,monto numeric);
  return v;end$$;
 create function public.registrar_pago(p_proveedor uuid,p_fecha date,p_monto numeric,p_forma text,p_cuenta text,p_referencia text,p_comprobante text,p_aplicaciones jsonb,p_motivo text default null) returns uuid language sql as $$select null::uuid$$;
 create function public.registrar_pago_con_origen(p_datos jsonb) returns uuid language sql as $$select null::uuid$$;
 create function public.registrar_pago_boveda_acumulado(p_datos jsonb) returns uuid language sql as $$select null::uuid$$;
 create function public.registrar_pago_ventas(p_datos jsonb) returns uuid language sql as $$select null::uuid$$;
 grant execute on all functions in schema public to authenticated;
 -- Un pago anterior a la migración con facturas de una sola razón social y otro mezclado.
 insert into pagos(id,proveedor_id,fecha,monto,forma) values('00000000-0000-0000-0000-0000000000c1','${PROV}','2026-12-01',10,'transferencia'),('00000000-0000-0000-0000-0000000000c2','${PROV}','2026-12-01',20,'transferencia');
 insert into pago_aplicaciones(pago_id,factura_id,monto) values('00000000-0000-0000-0000-0000000000c1','${F_HELPER}',10),('00000000-0000-0000-0000-0000000000c2','${F_HELPER}',10),('00000000-0000-0000-0000-0000000000c2','${F_SITRU}',10);`);
 await db.exec(migracion);
 return db;
}
const datos=(extra={})=>({historico:'false',origen:'transferencia',solicitud:crypto.randomUUID(),proveedor:PROV,fecha:'2026-12-11',monto:'100',
 referencia:'SPEI 123456',comprobante:'pagos/c.pdf',cuenta:'lo que mande el navegador',aplicaciones:[{factura_id:F_HELPER,monto:100}],...extra});
const registrar=(db,d)=>db.query('select public.registrar_pago_simple($1::jsonb) id',[JSON.stringify(d)]);
const conCuenta=db=>db.query(`select public.editar_cuenta_razon_social('HCM260306B93','BBVA','1234','Cuenta de pagos a proveedores')`);

test('pagos existentes: rfc_pagador solo cuando todas sus facturas son de la misma razón social',async()=>{
 const db=await base();
 try{
  const {rows}=await db.query('select id,rfc_pagador from pagos order by id');
  assert.equal(rows[0].rfc_pagador,'HCM260306B93');assert.equal(rows[1].rfc_pagador,null);
 }finally{await db.close();}
});

test('un pago no mezcla razones sociales',async()=>{
 const db=await base();
 try{
  await conCuenta(db);
  await assert.rejects(registrar(db,datos({monto:'200',aplicaciones:[{factura_id:F_HELPER,monto:100},{factura_id:F_SITRU,monto:100}]})),/Un pago solo puede llevar facturas de una misma razón social/);
 }finally{await db.close();}
});

test('sin cuenta configurada no se paga por transferencia, pero sí en efectivo',async()=>{
 const db=await base();
 try{
  await assert.rejects(registrar(db,datos()),/Configura la cuenta de HELPER COMERCIALIZADORA MASTER en Razones sociales/);
  const {rows:[{id}]}=await registrar(db,datos({origen:'boveda_acumulado',referencia:'',comprobante:'pagos/t.jpg'}));
  assert.equal((await db.query('select rfc_pagador from pagos where id=$1',[id])).rows[0].rfc_pagador,'HCM260306B93');
 }finally{await db.close();}
});

test('la cuenta sale de la razón social, no del navegador, y queda el rfc_pagador',async()=>{
 const db=await base();
 try{
  await conCuenta(db);
  const {rows:[{id}]}=await registrar(db,datos());
  const p=(await db.query('select cuenta_origen,rfc_pagador from pagos where id=$1',[id])).rows[0];
  assert.equal(p.cuenta_origen,'BBVA ••1234');assert.equal(p.rfc_pagador,'HCM260306B93');
  const h=(await db.query(`select datos from razones_sociales_historial where rfc='HCM260306B93'`)).rows[0].datos;
  assert.equal(h.evento,'cuenta');assert.equal(h.despues.terminacion,'1234');
 }finally{await db.close();}
});

test('transferencia sin comprobante o sin referencia se rechaza',async()=>{
 const db=await base();
 try{
  await conCuenta(db);
  await assert.rejects(registrar(db,datos({comprobante:null})),/Adjunta el comprobante de la transferencia o del cargo/);
  await assert.rejects(registrar(db,datos({referencia:' '})),/Escribe la referencia o clave de rastreo/);
 }finally{await db.close();}
});

test('referencia repetida del mismo proveedor se rechaza',async()=>{
 const db=await base();
 try{
  await conCuenta(db);
  await registrar(db,datos());
  await assert.rejects(registrar(db,datos({aplicaciones:[{factura_id:F_HELPER2,monto:100}],referencia:'spei 123456 '})),/Esa referencia ya está en el pago del 11\/12\/2026 a este proveedor/);
 }finally{await db.close();}
});

test('doble registro: mismo pago con otra solicitud en 10 min se rechaza; la misma solicitud devuelve el mismo pago',async()=>{
 const db=await base();
 try{
  await conCuenta(db);
  const d=datos();
  const {rows:[{id}]}=await registrar(db,d);
  assert.equal((await registrar(db,d)).rows[0].id,id);
  await assert.rejects(registrar(db,datos({referencia:'SPEI 999999'})),/Ya registraste este pago hace 1 min/);
 }finally{await db.close();}
});

test('editar la cuenta exige 4 dígitos y motivo',async()=>{
 const db=await base();
 try{
  await assert.rejects(db.query(`select public.editar_cuenta_razon_social('HCM260306B93','BBVA','12345','Cuenta nueva')`),/últimos 4 dígitos/);
  await assert.rejects(db.query(`select public.editar_cuenta_razon_social('HCM260306B93','BBVA','1234','no')`),/motivo/);
 }finally{await db.close();}
});

test('histórico por banco: la cuenta sale de la razón social si está configurada; si no, queda la capturada',async()=>{
 const db=await base();
 try{
  const h=(extra={})=>datos({historico:'true',origen:'tarjeta',fecha:'2026-12-01',...extra});
  const sin=(await registrar(db,h())).rows[0].id;
  assert.equal((await db.query('select cuenta_origen from pagos where id=$1',[sin])).rows[0].cuenta_origen,'lo que mande el navegador');
  await conCuenta(db);
  const con=(await registrar(db,h({aplicaciones:[{factura_id:F_HELPER2,monto:100}],referencia:'HIST 2'}))).rows[0].id;
  assert.equal((await db.query('select cuenta_origen from pagos where id=$1',[con])).rows[0].cuenta_origen,'BBVA ••1234');
  const ef=(await registrar(db,h({origen:'boveda_acumulado',cuenta:'x',aplicaciones:[{factura_id:F_SITRU,monto:100}],referencia:'HIST 3'}))).rows[0].id;
  assert.equal((await db.query('select cuenta_origen from pagos where id=$1',[ef])).rows[0].cuenta_origen,'x');
 }finally{await db.close();}
});

test('las funciones internas de pago no quedan ejecutables por authenticated',async()=>{
 const db=await base();
 try{
  const {rows:[r]}=await db.query(`select
   has_function_privilege('authenticated','public.registrar_pago(uuid,date,numeric,text,text,text,text,jsonb,text)','execute') a,
   has_function_privilege('authenticated','public.registrar_pago_con_origen(jsonb)','execute') b,
   has_function_privilege('authenticated','public.registrar_pago_boveda_acumulado(jsonb)','execute') c,
   has_function_privilege('authenticated','public.registrar_pago_ventas(jsonb)','execute') d,
   has_function_privilege('authenticated','public.registrar_pago_simple(jsonb)','execute') e`);
  assert.deepEqual([r.a,r.b,r.c,r.d,r.e],[false,false,false,false,true]);
 }finally{await db.close();}
});
