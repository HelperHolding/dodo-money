import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^﻿/,'');
const migracion=load('supabase/migrations/20261210120000_facturas_moneda_extranjera.sql');
const pruebas=load('supabase/pruebas/20261210120000_facturas_moneda_extranjera.sql');
const extraer=(archivo,re)=>{const m=load(archivo).match(re);assert.ok(m,`no se encontró ${re} en ${archivo}`);return m[0];};
// La versión vigente de registrar_factura antes de esta migración (0068), con su rechazo de monedas distintas a MXN.
const registrarFactura=extraer('supabase/migrations/0068_razones_sociales_compras.sql',/create or replace function registrar_factura\([\s\S]*?end \$\$;/);
const pagado=extraer('supabase/migrations/0014_compras_pagos.sql',/create or replace function pagado_factura[\s\S]*?\$\$;/);

const A='00000000-0000-0000-0000-0000000000a1',C='00000000-0000-0000-0000-0000000000c1',RFC='HCM260306B93';
// Lo mínimo de Supabase y Compras, con el CHECK real de moneda (0013) y la vista facturas_saldo armada sobre f.*.
const BASE=`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
 create function public.hoy_mx() returns date language sql stable as $$ select (now() at time zone 'America/Mexico_City')::date $$;
 create table perfiles(id uuid primary key,activo boolean,rol text,nombre text);
 insert into perfiles(id,activo,rol,nombre) values('${A}',true,'admin','Julio'),('${C}',true,'corporativo','Halim');
 create function ve_compras() returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from public.perfiles where id=auth.uid() and rol in ('admin','corporativo'))$$;
 create function edita_compras() returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from public.perfiles where id=auth.uid() and rol='admin')$$;
 create function exigir_admin_compras() returns void language plpgsql security definer set search_path=public as $$begin if not public.edita_compras() then raise exception 'Solo administración.';end if;end$$;
 create type tipo_factura as enum('ingreso','egreso');
 create type estado_factura as enum('por_pagar','parcial','pagada','cancelada');
 create table sucursales(id uuid primary key default gen_random_uuid(),nombre text not null);
 create table razones_sociales(rfc text primary key,razon_social text not null,principal boolean not null default false,activa boolean not null default true);
 create table razon_social_sucursales(rfc text references razones_sociales(rfc),sucursal_id uuid references sucursales(id));
 insert into razones_sociales values('${RFC}','Master Sitru ensayo',true,true);
 create table proveedores(id uuid primary key default gen_random_uuid(),razon_social text not null,rfc text unique,regimen_fiscal text,sucursal_id uuid references sucursales(id),
  dias_credito integer not null default 0 check (dias_credito between 0 and 365));
 insert into proveedores(razon_social,rfc,regimen_fiscal,dias_credito) values('LOSEMEX','LSM980130267','601',30);
 create table facturas(id uuid primary key default gen_random_uuid(),uuid text unique,serie text,folio text,tipo tipo_factura not null,fecha_emision date not null,
  rfc_emisor text not null,nombre_emisor text not null,regimen_emisor text not null,rfc_receptor text not null references razones_sociales(rfc),
  metodo_pago text check (metodo_pago in ('PUE','PPD')),forma_pago text,moneda text not null default 'MXN' check (moneda = 'MXN'),
  subtotal numeric(14,2) not null,descuento numeric(14,2) not null default 0,iva numeric(14,2) not null default 0,retenciones numeric(14,2) not null default 0,
  retencion_iva numeric(14,2) not null default 0,retencion_isr numeric(14,2) not null default 0,total numeric(14,2) not null check (total>=0),
  proveedor_id uuid not null references proveedores(id),sucursal_id uuid references sucursales(id),uuid_relacionado text,vence_el date not null,
  estado estado_factura not null default 'por_pagar',xml_ruta text,pdf_ruta text,motivo_cancelacion text,
  origen text not null default 'cfdi' check (origen in ('cfdi','manual')),
  creado_en timestamptz not null default now(),
  check (estado <> 'cancelada' or coalesce(trim(motivo_cancelacion), '') <> ''),
  constraint facturas_cfdi_completo check (origen = 'manual' or (uuid is not null and xml_ruta is not null)));
 create table factura_conceptos(id bigserial primary key,factura_id uuid not null references facturas(id),descripcion text not null,cantidad numeric(14,4) not null,
  unidad text not null,valor_unitario numeric(14,4) not null,importe numeric(14,2) not null,cuenta_pl text);
 create table pagos(id uuid primary key default gen_random_uuid(),anulado_en timestamptz);
 create table pago_aplicaciones(id bigserial primary key,pago_id uuid not null references pagos(id),factura_id uuid not null references facturas(id),monto numeric(14,2) not null check (monto>0));
 ${pagado}
 create view facturas_saldo with (security_invoker=true) as select f.*, f.total - pagado_factura(f.id) as saldo from facturas f;
 ${registrarFactura}`;
const ADMIN=`select set_config('request.jwt.claims','{"sub":"${A}","role":"authenticated"}',false)`;

async function montar(){const db=new PGlite();await db.exec(BASE);await db.exec(migracion);await db.exec(ADMIN);return db;}

// Lo que leerCfdi entrega de la LSM 9122 (ver lib/compras/cfdi.test.ts): montos ya en pesos y el original aparte.
const LSM=(extra={})=>JSON.stringify({uuid:'5A5A5A5A-1111-4111-8111-000000009122',version:'4.0',tipo:'ingreso',serie:'LSM',folio:'9122',fecha:'2026-12-08',
 rfc_emisor:'LSM980130267',nombre_emisor:'LOSEMEX',regimen_emisor:'601',rfc_receptor:RFC,metodo_pago:'PPD',forma_pago:'99',
 moneda:'USD',tipo_cambio:19.9158,total_moneda:967.44,subtotal:16609.78,descuento:0,iva:2657.56,retenciones:0,retencion_iva:0,retencion_isr:0,total:19267.34,
 uuid_relacionado:null,uuids_relacionados:[],conceptos:[{descripcion:'MANGUERA GAS',cantidad:4,unidad:'H87',valor_unitario:4152.44,importe:16609.78}],...extra});
const registrar=(db,cfdi)=>db.query(`select registrar_factura($1::jsonb,false,'xml/lsm.xml',null) id`,[cfdi]).then(r=>r.rows[0].id);

test('moneda extranjera: la prueba SQL de Sebastián termina en PRUEBAS OK y revierte todo',async()=>{
 const db=await montar();
 try{
  await assert.rejects(db.exec(pruebas),e=>{assert.match(e.message,/^PRUEBAS OK — /);return true;});
  const {rows:[r]}=await db.query(`select (select count(*)::int from facturas) f,(select count(*)::int from factura_conceptos) c`);
  assert.deepEqual(r,{f:0,c:0});
 }finally{await db.close();}
});

test('moneda extranjera: LSM 9122 en USD queda por pagar en pesos con su original',async()=>{
 const db=await montar();
 try{
  const id=await registrar(db,LSM());
  const {rows:[f]}=await db.query(`select moneda,tipo_cambio::text,total_moneda::text,total::text,saldo::text,vence_el::text,estado from facturas_saldo where id=$1`,[id]);
  assert.deepEqual(f,{moneda:'USD',tipo_cambio:'19.915800',total_moneda:'967.44',total:'19267.34',saldo:'19267.34',vence_el:'2027-01-07',estado:'por_pagar'});
 }finally{await db.close();}
});

test('moneda extranjera: rechaza sin tipo de cambio, total sin convertir o moneda inválida',async()=>{
 const db=await montar();
 try{
  await assert.rejects(registrar(db,LSM({tipo_cambio:null})),/La factura está en USD y no trae tipo de cambio/);
  await assert.rejects(registrar(db,LSM({total:967.44})),/El total en pesos \(967.44\) no corresponde a USD 967.44 con tipo de cambio 19.9158/);
  await assert.rejects(registrar(db,LSM({total_moneda:null})),/El total en pesos/);
  await assert.rejects(registrar(db,LSM({moneda:'XXX'})),/La moneda de la factura \(XXX\) no es válida/);
  assert.equal((await db.query(`select count(*)::int n from facturas`)).rows[0].n,0);
 }finally{await db.close();}
});

test('moneda extranjera: una factura en pesos se registra igual que antes, aunque mande TC',async()=>{
 const db=await montar();
 try{
  const id=await registrar(db,LSM({moneda:'MXN',tipo_cambio:1,total_moneda:null,total:100,subtotal:100,iva:0}));
  const {rows:[f]}=await db.query(`select moneda,tipo_cambio::text,total_moneda,total::text from facturas where id=$1`,[id]);
  assert.deepEqual(f,{moneda:'MXN',tipo_cambio:'1.000000',total_moneda:null,total:'100.00'});
 }finally{await db.close();}
});

test('moneda extranjera: corporativo no registra y el CHECK viejo de MXN ya no existe',async()=>{
 const db=await montar();
 try{
  await db.exec(`select set_config('request.jwt.claims','{"sub":"${C}","role":"authenticated"}',false)`);
  await assert.rejects(registrar(db,LSM()),/Solo administración/);
  const {rows}=await db.query(`select pg_get_constraintdef(oid) d from pg_constraint where conrelid='public.facturas'::regclass and contype='c' and pg_get_constraintdef(oid) like '%moneda%'`);
  assert.ok(rows.length>=2&&rows.every(r=>!/moneda = 'MXN'::text\)\)$/.test(r.d)),JSON.stringify(rows));
 }finally{await db.close();}
});
