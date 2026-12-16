import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^\uFEFF/,'');
const u=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const CALMA=u(1),LOPEZ=u(2),O_CALMA=u(11),O_CALMA2=u(12),O_LOPEZ=u(13),O_OFICINA=u(14),O_158=u(15),F=u(21),F_SITRU=u(22),F_LOPEZ=u(23);
const G131816='63deafeb-3c9c-4254-8d34-48a7a6a4bca5',SIGMA='3c88db23-29ff-458d-b197-7e30289e008a';

// Lo mínimo de compras. Como en 0068, facturas rechaza una sucursal que su razón social no admite.
async function base({g131816=true}={}){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;
 create table sucursales(id uuid primary key,nombre text not null);
 insert into sucursales values('${CALMA}','Zapopan-1 La Calma'),('${LOPEZ}','Guadalajara-1 López Mateos');
 create table ordenes_compra(id uuid primary key,folio text,sucursal_id uuid references sucursales);
 insert into ordenes_compra values('${O_CALMA}','OC-1','${CALMA}'),('${O_CALMA2}','OC-2','${CALMA}'),('${O_LOPEZ}','OC-3','${LOPEZ}'),('${O_OFICINA}','OC-4',null),('${O_158}','OC-0158','${CALMA}');
 create table facturas(id uuid primary key,folio text,rfc_receptor text not null,estado text not null default 'por_pagar',sucursal_id uuid references sucursales);
 insert into facturas(id,folio,rfc_receptor,sucursal_id) values('${F}','A1','HELPER',null),('${F_SITRU}','A2','SITRU',null),('${F_LOPEZ}','A3','HELPER','${LOPEZ}'),('${SIGMA}','8562790815','HELPER',null);
 create table factura_ordenes(factura_id uuid references facturas on delete cascade,orden_id uuid references ordenes_compra,primary key(factura_id,orden_id));
 create function public.razon_admite_sucursal(p_rfc text,p_sucursal uuid) returns boolean language sql stable as $$select p_rfc='HELPER' or p_sucursal='${LOPEZ}'$$;
 create function validar() returns trigger language plpgsql as $$begin
  if new.sucursal_id is distinct from old.sucursal_id and not public.razon_admite_sucursal(new.rfc_receptor,new.sucursal_id) then raise exception 'La razón social no está activa o no corresponde a esta sucursal.';end if;return new;end$$;
 create trigger z_razon_documento before update on facturas for each row execute function validar();
 insert into factura_ordenes values('${SIGMA}','${O_CALMA}');`);
 if(g131816)await db.exec(`insert into facturas(id,folio,rfc_receptor) values('${G131816}','131816','HELPER');insert into factura_ordenes values('${G131816}','${O_158}');`);
 await db.exec(load('supabase/migrations/20261216120000_factura_toma_sucursal_orden.sql'));
 return db;
}
const destino=async(db,id)=>(await db.query('select sucursal_id from facturas where id=$1',[id])).rows[0].sucursal_id;
const ligar=(db,f,...o)=>db.query('insert into factura_ordenes(factura_id,orden_id) select $1,unnest($2::uuid[])',[f,o]);
const caso=(nombre,fn,op)=>test(nombre,async()=>{const db=await base(op);try{await fn(db);}finally{await db.close();}});

caso('una factura en Oficina toma la sucursal de su orden al ligarse',async db=>{
 await ligar(db,F,O_CALMA);assert.equal(await destino(db,F),CALMA);
});
caso('varias órdenes de la misma sucursal en una sola liga',async db=>{
 await ligar(db,F,O_CALMA,O_CALMA2);assert.equal(await destino(db,F),CALMA);
});
caso('órdenes de sucursales distintas: no adivina y sigue en Oficina',async db=>{
 await ligar(db,F,O_CALMA,O_LOPEZ);assert.equal(await destino(db,F),null);
});
caso('una orden de Oficina entre las ligadas la deja en Oficina',async db=>{
 await ligar(db,F,O_CALMA,O_OFICINA);assert.equal(await destino(db,F),null);
});
caso('no cambia una sucursal que ya estaba elegida',async db=>{
 await ligar(db,F_LOPEZ,O_CALMA);assert.equal(await destino(db,F_LOPEZ),LOPEZ);
});
caso('si la razón social no admite la sucursal, la liga se guarda y el destino no cambia',async db=>{
 await ligar(db,F_SITRU,O_CALMA);assert.equal(await destino(db,F_SITRU),null);
 assert.equal((await db.query('select 1 from factura_ordenes where factura_id=$1',[F_SITRU])).rows.length,1);
});
caso('la migración corrige G131816 y no toca la factura de Sigma por aclarar',async db=>{
 assert.equal(await destino(db,G131816),CALMA);assert.equal(await destino(db,SIGMA),null);
});
caso('sin G131816 (base vacía) la migración corre igual',async db=>{
 await ligar(db,F,O_CALMA);assert.equal(await destino(db,F),CALMA);
},{g131816:false});
caso('nadie puede llamar la función directamente',async db=>{
 const {rows}=await db.query(`select has_function_privilege('authenticated','public.factura_toma_sucursal_orden()','execute') x`);assert.equal(rows[0].x,false);
});
caso('la prueba para producción termina en PRUEBAS OK y revierte todo',async db=>{
 await db.exec(`alter table facturas add tipo text not null default 'ingreso',add serie text,add creado_en timestamptz not null default now();
 alter table ordenes_compra add rfc_receptor text not null default 'HELPER';
 create table factura_recepciones(factura_id uuid,anulada_en timestamptz);`);
 await assert.rejects(db.exec(load('supabase/pruebas/20261216120000_factura_toma_sucursal_orden.sql')),/PRUEBAS OK — .*siguen en Oficina con orden de sucursal: 8562790815/);
 assert.equal(await destino(db,G131816),CALMA);
});
