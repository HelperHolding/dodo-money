import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const migracion=readFileSync(new URL('../supabase/migrations/20261202140000_shared_services.sql',import.meta.url),'utf8').replace(/^﻿/,'');

test('Shared Services: el parámetro se acepta y queda en 2.5 % desde noviembre; repetir la migración no duplica',async()=>{
 const db=new PGlite();
 try{
  // Igual que 0025_pl_fase_1.sql.
  await db.exec(`create table pl_parametros(id uuid primary key default gen_random_uuid(),
   clave text not null check (clave in ('regalias_pct','rappi_pct','dlocal_pct','oxxo_pct','oxxo_participacion','netpay_pct','amex_pct','amex_participacion')),
   valor numeric(8,5) not null check (valor>=0 and valor<=1),vigente_desde date not null,unique(clave,vigente_desde));
   insert into pl_parametros(clave,valor,vigente_desde) values('regalias_pct',0.05,'2026-01-01');`);
  await db.exec(migracion);
  await db.exec(migracion);
  const r=(await db.query(`select clave,valor::text,vigente_desde::text from pl_parametros order by clave`)).rows;
  assert.deepEqual(r,[{clave:'regalias_pct',valor:'0.05000',vigente_desde:'2026-01-01'},{clave:'shared_services_pct',valor:'0.02500',vigente_desde:'2026-11-01'}]);
  await assert.rejects(db.query(`insert into pl_parametros(clave,valor,vigente_desde) values('otra',0.1,'2026-01-01')`),/check/);
 }finally{await db.close();}
});
