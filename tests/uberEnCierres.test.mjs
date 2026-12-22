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

test('gastos y gasolinas a bóveda: rechaza la reposición, mueve 11 gastos y es repetible; si falta uno no guarda nada',async()=>{
 const db=new PGlite(),extraer=(f,re)=>leer(f).match(re)[0];
 const editar=extraer('supabase/migrations/20261026155811_revision_octubre_cuentas.sql',/create or replace function public\.editar_anular_gasto_admin[\s\S]*?\nend \$\$;/);
 const confirmar=extraer('supabase/migrations/0016_salida_sucursal.sql',/create or replace function confirmar_movimiento[\s\S]*?\nend \$\$;/);
 await db.exec(`create schema auth;create table auth.users(id uuid,email text);
  create function auth.uid() returns uuid language sql as $$select (current_setting('request.jwt.claims',true)::json->>'sub')::uuid$$;
  create type tipo_movimiento as enum('retiro_boveda','salida_corporativo','reposicion_caja_chica');create type estado_movimiento as enum('pendiente','confirmado','rechazado');
  create type origen_gasto as enum('caja_chica','boveda','empleado');create type tipo_comprobante as enum('cfdi','nota','sin_comprobante');
  create table perfiles(id uuid primary key,rol text,activo bool,sucursal_id uuid);create table cajas(id uuid default gen_random_uuid(),sucursal_id uuid,tipo text);create table facturas(uuid uuid);
  create table movimientos(id uuid primary key default gen_random_uuid(),sucursal_id uuid,tipo tipo_movimiento,monto numeric,nota text,estado estado_movimiento,registrado_por uuid,confirmado_por uuid,confirmado_en timestamptz,creado_en timestamptz default now(),check(confirmado_por<>registrado_por));
  create table gastos_caja_chica(id uuid primary key default gen_random_uuid(),sucursal_id uuid,fecha date,fecha_capturada_original date,concepto text,proveedor text,monto numeric(12,2),origen origen_gasto,pagado_por uuid,comprobante tipo_comprobante default 'nota',uuid_cfdi text,cuenta_pl text default 'otros',informativo bool default false,
   anulado_en timestamptz,anulado_por uuid,motivo_anulacion text,repuesto_en timestamptz,reposicion_id uuid,version bigint default 1,creado_en timestamptz default now(),check((origen='empleado')=(pagado_por is not null)));
  create table gastos_historial(id uuid,gasto_id uuid,autor_id uuid,accion text,motivo text,solicitud jsonb,antes jsonb,despues jsonb);
  create function mi_rol() returns text language sql set search_path=public as $$select rol from perfiles where id=auth.uid()$$;create function mi_sucursal() returns uuid language sql as $$select null::uuid$$;create function hoy_mx() returns date language sql as $$select '2026-12-22'::date$$;
  create view saldos_cajas as select c.sucursal_id,c.tipo,case c.tipo when 'boveda' then 43611.52 else 4062 end-coalesce((select sum(monto) from gastos_caja_chica g where g.origen::text=c.tipo and anulado_en is null),0) saldo from cajas c;
  create function disponibilidad_boveda(s uuid) returns jsonb language sql set search_path=public as $$select jsonb_build_object('saldo',(select saldo from saldos_cajas where tipo='boveda'),'fondo',5000,'reservado',0,'salidas',(select sum(monto) from movimientos where tipo='salida_corporativo' and estado='pendiente'))$$;
  ${editar}${confirmar}
  insert into auth.users values('${A}','scervera@dodopizza.mx');insert into perfiles values('${A}','admin',true,null),('${J}','gerente',true,'${S}');insert into cajas(sucursal_id,tipo) values('${S}','boveda'),('${S}','caja_chica');
  insert into movimientos(id,sucursal_id,tipo,monto,nota,estado,registrado_por) values('7d0a5b1e-1422-4b3c-8e14-202612200014','${S}','salida_corporativo',30329.5,null,'pendiente','${A}'),
   (gen_random_uuid(),'${S}','retiro_boveda',12937,'JUEVES-LA-CALMA-20261217: x','rechazado','${J}'),(gen_random_uuid(),'${S}','reposicion_caja_chica',3120.5,null,'pendiente','${J}');
  insert into gastos_caja_chica(sucursal_id,fecha,concepto,monto,origen,pagado_por) select '${S}'::uuid,'2026-12-19'::date,'x',m,'caja_chica'::origen_gasto,null::uuid from unnest(array[14,28,30,42,2089.5]) m
   union all select '${S}'::uuid,f,'Gasolina - Ricardo',m,'empleado','${J}'::uuid from unnest(array['2026-11-19','2026-11-26','2026-12-02','2026-12-09','2026-12-15','2026-12-21']::date[],array[753.50,719.70,775.72,752.57,666.73,730.14]) x(f,m);`);
 const sql=leer('supabase/correcciones/2026-12-22_gastos_y_gasolinas_a_boveda_la_calma.sql'),repo=async()=>(await db.query(`select estado from movimientos where tipo='reposicion_caja_chica'`)).rows[0].estado;
 await db.exec(`update gastos_caja_chica set anulado_en=now() where monto=753.50`);
 await assert.rejects(db.exec(sql),/se esperaban 6/);assert.equal(await repo(),'pendiente');
 await db.exec(`update gastos_caja_chica set anulado_en=null where monto=753.50`);
 for(let i=0;i<2;i++){const r=(await db.exec(sql)).at(-1).rows;assert.equal(r.length,11);assert.ok(r.every(x=>x.origen==='boveda'));assert.equal(Number(r[0].boveda_app),37009.66);assert.equal(Number(r[0].caja_chica_app),4062);}
 assert.equal(await repo(),'rechazado');
});

test('sobrante de bóveda: exige la salida 014 confirmada, tolera retiros nuevos y es repetible',async()=>{
 const db=new PGlite(),tablaAjustes=leer('supabase/migrations/20261027235402_ajustes_conciliacion_boveda.sql').match(/create table public\.ajustes_boveda \([\s\S]*?\n\);/)[0];
 await db.exec(`create schema auth;create table auth.users(id uuid,email text);create function auth.uid() returns uuid language sql as $$select null::uuid$$;
  create table perfiles(id uuid primary key,rol text,activo bool);create table sucursales(id uuid primary key);create table cajas(sucursal_id uuid,tipo text);
  create table turnos(id uuid,fecha date);create table movimientos(id uuid default gen_random_uuid(),sucursal_id uuid,turno_id uuid,tipo text,monto numeric,estado text);
  create function registrar_recoleccion(uuid,uuid,date,date,numeric,text,text,boolean,boolean) returns uuid language sql as $$select null::uuid$$;
  ${tablaAjustes}
  create view saldos_cajas as select sucursal_id,tipo,37009.66-coalesce((select sum(monto) from movimientos where tipo='salida_corporativo' and estado='confirmado'),0)
   +coalesce((select sum(monto) from movimientos where tipo='retiro_boveda' and estado='confirmado'),0)-coalesce((select sum(importe) from ajustes_boveda),0) saldo from cajas;
  insert into auth.users values('${A}','scervera@dodopizza.mx');insert into perfiles values('${A}','admin',true);insert into sucursales values('${S}');insert into cajas values('${S}','boveda');
  insert into movimientos(id,sucursal_id,tipo,monto,estado) values('7d0a5b1e-1422-4b3c-8e14-202612200014','${S}','salida_corporativo',30329.5,'pendiente');`);
 const sql=leer('supabase/correcciones/2026-12-22_sobrante_boveda_la_calma.sql');
 await assert.rejects(db.exec(sql),/Julio todavía no confirma/);
 await db.exec(`update movimientos set estado='confirmado'`);
 await db.exec(`insert into turnos values('${J}','2026-12-22');insert into movimientos(sucursal_id,turno_id,tipo,monto,estado) values('${S}','${J}','retiro_boveda',1576,'confirmado')`);
 for(let i=0;i<2;i++){const r=(await db.exec(sql)).at(-1).rows;assert.equal(r.length,1);assert.equal(Number(r[0].boveda_app),8401);}
 await db.exec(`delete from ajustes_boveda;insert into movimientos(sucursal_id,tipo,monto,estado) values('${S}','retiro_boveda',10,'confirmado')`);
 await assert.rejects(db.exec(sql),/algo más cambió/);
});
