import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const leer=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const base=leer('supabase/migrations/0001_control_efectivo.sql'),tabla=n=>base.match(new RegExp(`create table ${n} \\([\\s\\S]*?\\n\\);`))[0];
const S='260324e5-6f5a-44d8-9a75-f4a4ba3ed10e',A='11111111-1111-4111-8111-111111111111',J='22222222-2222-4222-8222-222222222222',VIEJA='f037ecac-c65f-40e7-9473-d77163851f4e';

test('migración: Uber entra a los totales del cierre y no cambia los anteriores',async()=>{
 const db=new PGlite();
 await db.exec(`create schema auth;create function auth.uid() returns uuid language sql as $$select null::uuid$$;
  create type momento_arqueo as enum('inicio','traspaso','cierre');
  create table perfiles(id uuid primary key);create table sucursales(id uuid primary key);create table turnos(id uuid primary key);create table uber_ordenes(id int);
  create function editar_anular_gasto_admin(uuid,uuid,bigint,text,jsonb,text) returns uuid language sql as $$select null::uuid$$;
  ${tabla('arqueos')}${tabla('cierres_dia')}
  insert into perfiles values('${A}');insert into sucursales values('${S}');
  insert into cierres_dia(sucursal_id,fecha,efectivo,rappi,iva,transacciones,cerrado_por) values('${S}','2026-12-01',1000,160,160,4,'${A}');`);
 const fila=async f=>(await db.query(`select venta_total::float t,venta_neta::float n,ticket_promedio::float p from cierres_dia where fecha='${f}'`)).rows[0];
 const antes=await fila('2026-12-01');
 await db.exec(leer('supabase/migrations/20261222120000_uber_en_cierres.sql'));
 assert.deepEqual(await fila('2026-12-01'),antes);
 await db.exec(`insert into cierres_dia(sucursal_id,fecha,efectivo,rappi,uber,iva,transacciones,cerrado_por) values('${S}','2026-12-02',1000,160,232,192,4,'${A}')`);
 assert.deepEqual(await fila('2026-12-02'),{t:1392,n:1200,p:300});
 await assert.rejects(db.exec(`update cierres_dia set uber=-1`));
});

test('corrección La Calma: cancela, sube fondos, registra 014 y quita el retiro doble; repetir no cambia nada',async()=>{
 const db=new PGlite();
 const registrar=leer('supabase/migrations/20261117180000_recolecciones_sin_cierres.sql').match(/CREATE FUNCTION public\.registrar_recoleccion[\s\S]*?\nend \$function\$;/)[0];
 await db.exec(`create schema auth;create table auth.users(id uuid,email text);
  create function auth.uid() returns uuid language sql as $$select (current_setting('request.jwt.claims',true)::json->>'sub')::uuid$$;
  create type tipo_movimiento as enum('retiro_boveda','salida_corporativo');create type estado_movimiento as enum('pendiente','confirmado','rechazado');
  create type momento_arqueo as enum('inicio','traspaso','cierre');create type tipo_turno as enum('matutino','vespertino');
  create table perfiles(id uuid primary key,rol text,activo bool);
  create table sucursales(id uuid primary key,fondo_boveda numeric,fondo_caja_chica numeric);
  create table turnos(id uuid primary key default gen_random_uuid(),sucursal_id uuid,fecha date,tipo tipo_turno,abierto_en timestamptz);
  create table cajas(id uuid primary key default gen_random_uuid(),sucursal_id uuid,tipo text);
  create table ventas_dia(sucursal_id uuid,fecha date,efectivo numeric);create table cierres_dia(id uuid,sucursal_id uuid,fecha date);
  ${tabla('movimientos')}${tabla('arqueos')}
  alter table movimientos add recoleccion_id uuid,add recepcion text;alter table arqueos add anulado_en timestamptz,add anulado_por uuid,add motivo_anulacion text;
  create table recolecciones_corporativo(id uuid,sucursal_id uuid,desde date,hasta date,expediente jsonb,creado_por uuid);
  create table recoleccion_cierres(recoleccion_id uuid,cierre_id uuid,liberado_en timestamptz);
  create function mi_rol() returns text language sql as $$select rol from perfiles where id=auth.uid()$$;create function mi_sucursal() returns uuid language sql as $$select null::uuid$$;
  create view saldos_cajas as select c.sucursal_id,c.tipo,29624.52::numeric
   +coalesce((select sum(monto) from movimientos where caja_destino_id=c.id and estado='confirmado'),0)-coalesce((select sum(monto) from movimientos where caja_origen_id=c.id and estado='confirmado'),0) saldo from cajas c;
  create function vista_recoleccion(s uuid,d date,h date) returns jsonb language plpgsql as $$begin
   if exists(select 1 from recolecciones_corporativo r join movimientos m on m.id=r.id where r.desde<=h and r.hasta>=d and m.estado<>'rechazado') then raise exception 'Ya hay una recolección de estas fechas';end if;
   return jsonb_build_object('sin_cierres',true,'historicos_por_revisar','[]'::jsonb,'cierres','[]'::jsonb,'maximo',(select saldo from saldos_cajas where tipo='boveda')-(select fondo_boveda from sucursales));end$$;
  ${registrar}
  insert into auth.users values('${A}','scervera@dodopizza.mx');insert into perfiles values('${A}','admin',true),('${J}','admin',true);
  insert into sucursales values('${S}',4500,3000);insert into cajas(sucursal_id,tipo) values('${S}','venta'),('${S}','boveda'),('${S}','corporativo');
  insert into ventas_dia values('${S}','2026-12-17',14447.60);
  insert into turnos(sucursal_id,fecha,tipo,abierto_en) values('${S}','2026-12-17','matutino','2026-12-17 22:12+00'),('${S}','2026-12-17','vespertino','2026-12-18 04:29+00');
  insert into arqueos(turno_id,momento,total_contado,fondo_inicial,ventas_efectivo,entrega_id) select id,'cierre',case tipo when 'matutino' then 13437 else 14487 end,500,case tipo when 'matutino' then 12937 else 14447.60 end,'${A}' from turnos;
  insert into movimientos(sucursal_id,turno_id,tipo,caja_origen_id,caja_destino_id,monto,estado,registrado_por) select '${S}',id,'retiro_boveda',(select id from cajas where tipo='venta'),(select id from cajas where tipo='boveda'),case tipo when 'matutino' then 12937 else 13987 end,'confirmado','${A}' from turnos;
  insert into movimientos(id,recoleccion_id,sucursal_id,tipo,caja_origen_id,caja_destino_id,monto,folio,nota,estado,registrado_por,confirmado_por) select '${VIEJA}','${VIEJA}','${S}','salida_corporativo',(select id from cajas where tipo='boveda'),(select id from cajas where tipo='corporativo'),36932,'012','venta del 14 al 21','confirmado','${A}','${J}';
  insert into recolecciones_corporativo values('${VIEJA}','${S}','2026-12-14','2026-12-20','{}','${A}');`);
 const saldo=async()=>(await db.query(`select saldo::float s from saldos_cajas where tipo='boveda'`)).rows[0].s;
 assert.equal(await saldo(),19616.52);
 const una=leer('supabase/correcciones/2026-12-22_recoleccion_14_20_dic_la_calma.sql'),dos=leer('supabase/correcciones/2026-12-22_jueves_17_doble_la_calma.sql');
 for(let i=0;i<2;i++){const r=(await db.exec(una)).at(-1).rows;assert.deepEqual(r.map(x=>[x.folio,Number(x.monto),x.estado]),[['012',36932,'rechazado'],['014',30329.5,'pendiente']]);assert.equal(Number(r[0].fondo_boveda),5000);assert.equal(Number(r[0].fondo_caja_chica),5000);assert.equal(await saldo(),56548.52);}
 for(let i=0;i<2;i++){const r=(await db.exec(dos)).at(-1).rows;assert.deepEqual(r.map(x=>[x.turno,x.anulado]),[['matutino',true],['vespertino',false]]);assert.equal(await saldo(),43611.52);}
 await db.exec(`update movimientos set estado='confirmado' where folio='014'`);assert.equal(await saldo(),13282.02);
});

test('corrección La Calma: si corporativo ya recibió, no guarda nada',()=>{
 assert.match(leer('supabase/correcciones/2026-12-22_recoleccion_14_20_dic_la_calma.sql'),/if m\.recepcion is not null then raise exception/);
});

test('formularios: Uber se captura y se guarda en el arqueo y en el cierre del día',()=>{
 assert.match(leer('app/(app)/arqueo/FormArqueo.tsx'),/\["uber", "Uber Eats"\]/);
 assert.match(leer('app/(app)/arqueo/actions.ts'),/uber_real:[\s\S]*uber_sistema:/);
 assert.match(leer('app/(app)/cierre/VentasCierre.tsx'),/name="uber"/);
 assert.match(leer('app/(app)/cierre/actions.ts'),/ivaDeVenta\(Math\.round\(\(efectivo \+ tarjeta \+ app \+ rappi \+ uber\)/);
});

test('Ventas contra el cierre: Uber cuenta junto con Rappi, como lo trae Dodo IS',async()=>{
 const {compararConCierre}=await import('../lib/ventas/calculos.ts');
 const v={total:1392,efectivo:1000,tarjeta:0,en_linea:392,iva:137.93,pedidos:4},c={sucursal_id:S,fecha:'2026-12-20',efectivo:1000,tarjeta:0,app:0,iva:192,transacciones:4};
 for(const r of [{rappi:160,uber:232},{rappi:392,uber:0},{rappi:392}])assert.ok(compararConCierre(v,{...c,...r}).every(f=>!f.alerta));
});
