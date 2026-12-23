// HD-28: registrar_complemento con PDF y datos por factura, y adjuntar_pdf_complemento.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
const N='20261223130000_complemento_en_factura.sql',mig=load('supabase/migrations/'+N),prueba=load('supabase/pruebas/'+N);
const s14=load('supabase/migrations/0014_compras_pagos.sql');
const tabla=n=>{const i=s14.indexOf(`create table ${n} (`);return s14.slice(i,s14.indexOf('\n);',i)+3);};
const ADMIN='00000000-0000-0000-0000-0000000000a1',CORP='00000000-0000-0000-0000-0000000000c1',F='6F2D9A2B-1C3E-4F5A-8B7C-9D0E1F2A3B4C',U='CCCCCCCC-DDDD-EEEE-FFFF-000000000000';
async function preparar(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
 create table perfiles(id uuid primary key,rol text,activo boolean default true,debe_cambiar_contrasena boolean default false);insert into perfiles values('${ADMIN}','admin'),('${CORP}','corporativo');
 create function exigir_admin_compras() returns void language plpgsql security definer set search_path='' as $$begin if not exists(select 1 from public.perfiles where id=auth.uid() and rol='admin') then raise exception 'Solo un administrador.';end if;end$$;
 create table razones_sociales(rfc text primary key,activa boolean);insert into razones_sociales values('DPM010203XY9',true),('OTR010203XY9',false);
 create table proveedores(id uuid primary key default gen_random_uuid(),rfc text unique);insert into proveedores(rfc) values('LBA010203AB1');
 create table facturas(id uuid primary key default gen_random_uuid(),uuid text unique,metodo_pago text,tipo text,estado text,rfc_receptor text,rfc_emisor text);
 insert into facturas(uuid,metodo_pago,tipo,estado,rfc_receptor,rfc_emisor) values('${F}','PPD','ingreso','parcial','DPM010203XY9','LBA010203AB1');
 ${tabla('complementos_pago')}${tabla('complemento_facturas')}alter table complementos_pago add rfc_receptor text;
 create function cubierto_por_complementos(p_id uuid) returns numeric language sql stable as $$select coalesce((select sum(cf.monto_pagado) from public.complemento_facturas cf join public.facturas f on f.uuid=cf.factura_uuid where f.id=p_id),0)$$;`);
 // La función anterior, para probar que se reemplaza y no se duplica.
 const s68=load('supabase/migrations/0068_razones_sociales_compras.sql'),i=s68.search(/create (or replace )?function public\.registrar_complemento\(/);
 await db.exec(s68.slice(i,s68.indexOf('$$;',s68.indexOf('$$',i)+2)+3));
 await db.exec(mig);await db.exec(mig);return db;
}
const como=(db,id)=>db.query(`select set_config('request.jwt.claims',$1,false)`,[JSON.stringify({sub:id})]);
const datos=(x={})=>({uuid:U.toLowerCase(),fecha:'2026-12-11',rfc_emisor:'LBA010203AB1',nombre_emisor:'LACTEOS',rfc_receptor:'DPM010203XY9',monto:1000,
 documentos:[{uuid:F.toLowerCase(),monto_pagado:1000,parcialidad:1,saldo_insoluto:80,fecha_pago:'2026-12-11',forma_pago:'03'}],...x});
const registrar=async(db,d)=>(await db.query('select registrar_complemento($1,$2) id',[JSON.stringify(d),`complementos/${U}.xml`])).rows[0].id;

test('guarda saldo, fecha y forma por factura, y el PDF solo si es de ese complemento',async()=>{
 const db=await preparar();await como(db,ADMIN);
 await assert.rejects(registrar(db,datos({pdf_ruta:'complementos/OTRO/a.pdf'})),/El PDF no corresponde/);
 const id=await registrar(db,datos({pdf_ruta:`complementos/${U}/a.pdf`}));
 const c=(await db.query('select uuid,pdf_ruta,pdf_por from complementos_pago where id=$1',[id])).rows[0];
 assert.deepEqual(c,{uuid:U,pdf_ruta:`complementos/${U}/a.pdf`,pdf_por:ADMIN});
 const f=(await db.query('select factura_uuid,monto_pagado::float m,saldo_insoluto::float s,fecha_pago::text f,forma_pago from complemento_facturas')).rows;
 assert.deepEqual(f,[{factura_uuid:F,m:1000,s:80,f:'2026-12-11',forma_pago:'03'}]);
 await assert.rejects(registrar(db,datos()),/ya se registró/);
});
test('el PDF se agrega después; solo admin y solo razones activas',async()=>{
 const db=await preparar();await como(db,CORP);
 await assert.rejects(registrar(db,datos()),/Solo un administrador/);
 await como(db,ADMIN);await assert.rejects(registrar(db,datos({rfc_receptor:'OTR010203XY9'})),/razón social activa/);
 const id=await registrar(db,datos()),pdf=r=>db.query('select adjuntar_pdf_complemento($1,$2)',[id,r]);
 await assert.rejects(pdf('pagos/x.pdf'),/no corresponde/);await assert.rejects(pdf(null),/no corresponde/);
 await como(db,CORP);await assert.rejects(pdf(`complementos/${U}/b.pdf`),/Solo un administrador/);
 await como(db,ADMIN);await pdf(`complementos/${U}/b.pdf`);
 assert.equal((await db.query('select pdf_ruta from complementos_pago')).rows[0].pdf_ruta,`complementos/${U}/b.pdf`);
});
test('la prueba para producción pasa y no deja datos',async()=>{
 const db=await preparar();
 await assert.rejects(db.exec(prueba),/PRUEBAS OK/);
 assert.equal((await db.query('select count(*)::int n from complementos_pago')).rows[0].n,0);
});
