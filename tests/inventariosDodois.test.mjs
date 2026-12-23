import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {BASE,U,S,como} from './tareasBase.mjs';
const migracion=readFileSync(new URL('../supabase/migrations/20261202120000_inventarios_dodois.sql',import.meta.url),'utf8').replace(/^﻿/,'');
const INV='11f1ed34c6a92a1e85da0215d5bd9300',UNIT='11f187558e757f53b0570d952420b810';

async function nueva(){
 const db=new PGlite();
 await db.exec(BASE);
 // Como en 0025_pl_fase_1.sql: finanzas la ven admin y corporativo; solo admin la edita.
 await db.exec(`create function ve_finanzas() returns boolean language sql stable as $$select public.mi_rol() in ('admin','corporativo')$$;
  create function edita_finanzas() returns boolean language sql stable as $$select public.mi_rol()='admin'$$;
  grant execute on function ve_finanzas(),edita_finanzas() to authenticated;
  create table dodois_sincronizaciones(id bigserial primary key,tipo text not null check (tipo in ('ventas','recepciones')));
  alter table dodois_sincronizaciones drop constraint dodois_sincronizaciones_tipo_check;
  alter table dodois_sincronizaciones add constraint dodois_sincronizaciones_tipo_check check (tipo in ('ventas','recepciones','mermas'));`);
 await db.exec(migracion);
 await db.query(`insert into inventarios_dodo(id,sucursal_id,unit_id,plantilla,periodicidad,terminado_en,insumos,con_existencia,renglones)
  values($1,$2,$3,'Inventario Mensual','Month','2026-12-01T05:53:56',2,1,$4::jsonb)`,[INV,S.z,UNIT,JSON.stringify([{id:'a',nombre:'Mozzarella',unidad:'Kilogram',cantidad:12.5,correcciones:0}])]);
 return db;
}
const comoUsuario=async(db,id)=>{await como(db,id);await db.exec('set role authenticated');};
const deServicio=db=>db.exec('reset role');

test('inventarios: finanzas los ve; operación no; nadie de la app los escribe',async()=>{
 const db=await nueva();
 try{
  await comoUsuario(db,U.admin);
  assert.equal((await db.query('select count(*)::int n from inventarios_dodo')).rows[0].n,1);
  await assert.rejects(db.query(`insert into inventarios_dodo(id,sucursal_id,unit_id,terminado_en,insumos,con_existencia,renglones) values('${'b'.repeat(32)}','${S.z}','${UNIT}','2026-12-01',0,0,'[]')`),/permission denied/);
  await deServicio(db);await comoUsuario(db,U.gerente);
  assert.equal((await db.query('select count(*)::int n from inventarios_dodo')).rows[0].n,0);
 }finally{await deServicio(db);await db.close();}
});

test('inventarios: valida id, existencias y renglones',async()=>{
 const db=await nueva();
 try{
  const ins=(id,insumos,con,renglones='[]')=>db.query(`insert into inventarios_dodo(id,sucursal_id,unit_id,terminado_en,insumos,con_existencia,renglones) values($1,$2,$3,'2026-12-01',$4,$5,$6::jsonb)`,[id,S.z,UNIT,insumos,con,renglones]);
  await assert.rejects(ins('no-es-id',1,0),/check/);
  await assert.rejects(ins('c'.repeat(32),1,2),/check/);
  await assert.rejects(ins('c'.repeat(32),1,0,'{}'),/check/);
  await ins('c'.repeat(32),3,3);
 }finally{await db.close();}
});

test('avisos de inventario: solo admin los confirma, una vez por canal y con claves válidas',async()=>{
 const db=await nueva();
 try{
  const reg=(claves,canal='correo')=>db.query('select public.registrar_avisos_inventario($1::text[],$2) n',[claves,canal]);
  await comoUsuario(db,U.corp);
  await assert.rejects(reg([`inv:${INV}`]),/Solo administración/);
  await deServicio(db);await comoUsuario(db,U.admin);
  assert.equal((await reg([`inv:${INV}`,`inv:${INV}`,`falta:${S.z}:2026-11`])).rows[0].n,2);
  assert.equal((await reg([`inv:${INV}`])).rows[0].n,0);
  assert.equal((await reg([`inv:${INV}`],'chat')).rows[0].n,1);
  await assert.rejects(reg(['obligacion:x']),/check/);
  await assert.rejects(reg([`inv:${INV}`],'sms'),/Canal inválido/);
  assert.equal((await db.query('select count(*)::int n from inventarios_dodo_avisos')).rows[0].n,3);
 }finally{await deServicio(db);await db.close();}
});

test('la bitácora de sincronizaciones acepta corridas de inventarios',async()=>{
 const db=await nueva();
 try{
  await db.query(`insert into dodois_sincronizaciones(tipo) values('inventarios'),('mermas'),('ventas')`);
  await assert.rejects(db.query(`insert into dodois_sincronizaciones(tipo) values('otro')`),/check/);
 }finally{await db.close();}
});
