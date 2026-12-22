import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const ruta=p=>new URL('../supabase/'+p,import.meta.url);
const load=p=>readFileSync(ruta(p),'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
const v6=load('migrations/0006_ventas_costos.sql'),v7=load('migrations/0007_datos_brutos.sql');
const NUEVA='migrations/20261222180000_reimportar_dia_desemparejado.sql',PRUEBA=load('pruebas/20261222180000_reimportar_dia_desemparejado.sql');
/** Tabla tal como la crea su migración, con sus CHECK y llaves. */
const tabla=(sql,nombre)=>{const m=sql.match(new RegExp(`create table ${nombre} \\([\\s\\S]*?\\n\\);`));assert.ok(m,nombre);return m[0];};
const importar=v7.slice(v7.indexOf('create or replace function importar_datos_brutos('));
const BASE=`create role anon;create role authenticated;create schema auth;
create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
create type rol_usuario as enum('cajero','encargado','gerente','admin','corporativo');
create table perfiles(id uuid primary key,activo boolean not null default true,rol rol_usuario,debe_cambiar_contrasena boolean not null default false);
insert into perfiles(id,rol) values('00000000-0000-0000-0000-0000000000a1','admin');
create function public.mi_rol() returns public.rol_usuario language sql stable security definer set search_path='' as $$select rol from public.perfiles where id=auth.uid() and activo and not debe_cambiar_contrasena$$;
create function ve_compras() returns boolean language sql stable security definer set search_path=public as $$select coalesce(mi_rol()::text in ('admin','corporativo'),false)$$;
create table sucursales(id uuid primary key,nombre text);insert into sucursales values('00000000-0000-0000-0000-0000000000e1','Centro');
create table razones_sociales(rfc text primary key,razon_social text not null,activa boolean not null default true);insert into razones_sociales values('AAA010101AA1','EMPRESA');
create table razon_social_sucursales(rfc text not null references razones_sociales(rfc),sucursal_id uuid not null references sucursales(id),primary key(rfc,sucursal_id));
insert into razon_social_sucursales values('AAA010101AA1','00000000-0000-0000-0000-0000000000e1');
create type forma_pago as enum('transferencia','efectivo','tarjeta','cheque');
create table pagos(id uuid primary key,monto numeric(14,2),forma forma_pago,anulado_en timestamptz);
create table rappi_fin_importaciones(id uuid primary key,rfc text,reporte jsonb,sustituida_en timestamptz);
create table nomina_reales(id uuid primary key,anulada_en timestamptz);
create type categoria_producto as enum('pizza','snack','postre','bebida','otro');
${['productos_venta','importaciones_ventas','ventas_dia','ventas_dia_desglose','ventas_producto'].map(t=>tabla(v6,t)).join('\n')}
alter table importaciones_ventas add column formato text not null default 'ventas_productos',add column pedidos integer,alter column archivo_productos drop not null;
alter table importaciones_ventas add constraint importaciones_ventas_formato_check check(formato in('ventas_productos','datos_brutos','api'));
${['productos_codigos','pedidos','pedido_productos'].map(t=>tabla(v7,t)).join('\n')}
create sequence productos_venta_interno start 1000000;
${importar}`;
async function correr(prueba,migraciones){
 const db=new PGlite();
 try{
  await db.exec(BASE);
  for(const m of ['migrations/20261020230000_banca_banregio.sql','migrations/20261029200000_banca_conciliacion.sql',...migraciones])await db.exec(load(m));
  return await db.exec(prueba).then(()=>'terminó sin error',e=>e.message);
 }finally{await db.close();}
}

test('reimportar un día desemparejado: la prueba SQL de Sebastián termina en PRUEBAS OK',async()=>{
 assert.equal(await correr(PRUEBA,[NUEVA,NUEVA]),'PRUEBAS OK');
});

test('reimportar un día desemparejado: sin la corrección, el historial deshecho bloquea el día',async()=>{
 // La función anterior también rechazaba el día emparejado, pero con el texto de la llave foránea: se omite solo esa revisión.
 const revision=" if detalle not like '%emparejados en Banca: 2000-01-02%usa Deshacer%' then",sinTexto=PRUEBA.replace(revision,' if false then');
 assert.notEqual(sinTexto,PRUEBA);
 assert.match(await correr(sinTexto,[]),/^FALLÓ: no se pudo reimportar después de Deshacer: .*banca_conciliacion_documentos_ventas_dia_id_fkey/);
});

test('reimportar un día desemparejado: la migración solo cambia cómo se reemplaza el día',()=>{
 // El resto de la función debe seguir igual a 0007: catálogo, pedidos, productos y bitácora.
 const nueva=load(NUEVA),lineas=s=>s.split('\n').map(l=>l.trim()).filter(Boolean);
 const cuerpo=new Set(lineas(nueva.slice(nueva.indexOf('create or replace function importar_datos_brutos('))));
 assert.deepEqual(lineas(importar).filter(l=>!cuerpo.has(l)),[
  "delete from ventas_dia where sucursal_id = d.sucursal_id and fecha = d.fecha;   -- el desglose se va en cascada",
 ]);
});
