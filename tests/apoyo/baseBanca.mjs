// Base compartida de las pruebas de Banca y Pagos: tablas reales mínimas y las funciones tal como quedan en las migraciones.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8').replace(/^﻿/,'').replace(/\r\n/g,'\n');
const M='supabase/migrations/';
const NUEVA='20261222120000_banca_categorizar.sql',migraciones=readdirSync(new URL('../../'+M,import.meta.url)).filter(f=>f.endsWith('.sql')).sort().map(f=>[f,load(M+f)]);
/** Última definición de una función anterior a la migración `antes`, de su CREATE a su cierre `$$;`. */
const real=(nombre,antes=NUEVA)=>{const re=new RegExp(`create (or replace )?function (public\\.)?${nombre} *\\(`,'i');
 const s=migraciones.filter(([f,x])=>f<antes&&re.test(x)).at(-1)?.[1];assert.ok(s,nombre);
 const i=s.search(re),cuerpo=s.indexOf('$$',i),fin=s.indexOf('$$;',cuerpo+2);return s.slice(i,fin+3);};
const A='00000000-0000-0000-0000-0000000000a1',C='00000000-0000-0000-0000-0000000000c1',S='00000000-0000-0000-0000-0000000000e1',S2='00000000-0000-0000-0000-0000000000e2';
const P='00000000-0000-0000-0000-0000000000b1',P2='00000000-0000-0000-0000-0000000000b2',BANCO='00000000-0000-0000-0000-0000000000b9';
const CTA='00000000-0000-0000-0000-0000000000d1',IMP='00000000-0000-0000-0000-0000000000d2',CTA2='00000000-0000-0000-0000-0000000000d3';
const CUENTAS=`'repartidores','marketing_agregadores','marketing','renta','servicios','mantenimiento','consumibles_equipo','otros','insumos','inversiones','regalias'`;
// Tablas con los CHECK y columnas reales que toca el flujo. AAA es la principal: como en producción, no tiene ligas en razon_social_sucursales.
const BASE=`create role anon;create role authenticated;create schema auth;
create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
create type rol_usuario as enum('cajero','encargado','gerente','admin','corporativo','marketing','aperturas');create type forma_pago as enum('transferencia','efectivo','tarjeta','cheque');
create type estado_factura as enum('por_pagar','parcial','pagada','cancelada');create type tipo_factura as enum('ingreso','egreso');
create table perfiles(id uuid primary key,rol rol_usuario,activo boolean not null default true,debe_cambiar_contrasena boolean not null default false);insert into perfiles values('${A}','admin'),('${C}','corporativo');
create function es_dia_de_pago(p_fecha date) returns boolean language sql stable as $$select extract(isodow from p_fecha)=5$$;
create function reabrir_ordenes_incompletas(p uuid[]) returns void language sql as $$select$$;
create table sucursales(id uuid primary key,nombre text);insert into sucursales values('${S}','Centro'),('${S2}','De otra empresa');
create table razones_sociales(rfc text primary key check(rfc ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$'),razon_social text not null,activa boolean not null default true,principal boolean not null default false);
create unique index razon_principal on razones_sociales(principal) where principal;
insert into razones_sociales values('AAA010101AA1','EMPRESA',true,true),('BBB010101BB1','OTRA',true,false);
create table razones_sociales_historial(id bigint generated always as identity primary key,rfc text not null references razones_sociales,datos jsonb not null,usuario_id uuid not null references perfiles(id),creado_en timestamptz not null default now());
create table razon_social_sucursales(rfc text not null references razones_sociales(rfc),sucursal_id uuid not null references sucursales(id),primary key(rfc,sucursal_id));insert into razon_social_sucursales values('BBB010101BB1','${S2}');
create table proveedores(id uuid primary key,rfc text not null unique check(rfc ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$'),razon_social text not null,regimen_fiscal text not null default '601' check(regimen_fiscal ~ '^6[0-9]{2}$'),dias_credito integer not null default 0 check(dias_credito between 0 and 365),clabe text,activo boolean not null default true,nombre_comercial text,
 cuenta_pl text check(cuenta_pl in(${CUENTAS})),sucursal_id uuid references sucursales(id),cubre_meses smallint not null default 1 check(cubre_meses between 1 and 12),cubre_inicio text not null default 'emision' check(cubre_inicio in('anteriores','emision','siguiente')));
insert into proveedores(id,rfc,razon_social,dias_credito) values('${P}','PRO010101AA1','QUESOS',30),('${P2}','PRO020202AA1','OTRO',0),('${BANCO}','BAN010101AA1','BANCO',0);
create table facturas(id uuid primary key default gen_random_uuid(),origen text not null default 'cfdi' check(origen in('cfdi','manual')),uuid text unique,serie text,folio text,tipo tipo_factura not null,fecha_emision date not null,rfc_emisor text not null,nombre_emisor text not null,regimen_emisor text not null,rfc_receptor text not null references razones_sociales(rfc),
 metodo_pago text check(metodo_pago in('PUE','PPD')),subtotal numeric(14,2) not null,descuento numeric(14,2) not null default 0,iva numeric(14,2) not null default 0,retenciones numeric(14,2) not null default 0,retencion_iva numeric(14,2) not null default 0,retencion_isr numeric(14,2) not null default 0,total numeric(14,2) not null check(total>=0),
 proveedor_id uuid not null references proveedores(id),sucursal_id uuid references sucursales(id),uuid_relacionado text,vence_el date not null,xml_ruta text,pdf_ruta text,estado estado_factura not null default 'por_pagar',revisada boolean not null default false,cuenta_pl text check(cuenta_pl in(${CUENTAS})),
 motivo_cancelacion text,cancelada_por uuid references perfiles(id),cancelada_en timestamptz,sustituido_por uuid references facturas(id),cubre_desde date not null,cubre_hasta date not null,pago_programado_el date,pago_programado_forma forma_pago,recepcion_programada_el date,
 check(origen='manual' or (uuid is not null and xml_ruta is not null)),check(origen='cfdi' or coalesce(trim(folio),'')<>''),check(estado<>'cancelada' or coalesce(trim(motivo_cancelacion),'')<>''),
 check(cubre_desde<=cubre_hasta and extract(day from cubre_desde)=1 and cubre_hasta=(date_trunc('month',cubre_hasta)+interval '1 month - 1 day')::date));
create table factura_conceptos(id bigserial primary key,factura_id uuid not null references facturas(id),descripcion text not null,cantidad numeric(14,4) not null,unidad text not null,valor_unitario numeric(14,4) not null,importe numeric(14,2) not null,cuenta_pl text check(cuenta_pl in(${CUENTAS})));
create table reservas_boveda(id uuid primary key default gen_random_uuid(),sucursal_id uuid not null references sucursales(id),factura_id uuid not null references facturas(id),monto numeric(12,2) not null check(monto>0 and monto<1e10),motivo text not null check(length(trim(motivo)) between 5 and 1000),fecha_pago date not null,
 anulado_en timestamptz,anulado_por uuid references perfiles(id),motivo_anulacion text,check(anulado_en is null or length(trim(motivo_anulacion))>=5));
create table turnos(id uuid primary key,sucursal_id uuid,fecha date,cerrado_en timestamptz);
create table pagos(id uuid primary key default gen_random_uuid(),proveedor_id uuid not null references proveedores(id),fecha date not null,monto numeric(14,2) not null check(monto>0),forma forma_pago not null,cuenta_origen text,referencia text,comprobante_ruta text,creado_por uuid references perfiles(id) default auth.uid(),creado_en timestamptz not null default now(),
 anulado_por uuid references perfiles(id),anulado_en timestamptz,motivo_anulacion text,motivo_fuera_de_dia text,origen_fondos text check(origen_fondos in('transferencia','boveda','ventas','tarjeta','historico')),solicitud_id uuid unique,solicitud_datos jsonb,reserva_boveda_id uuid references reservas_boveda(id),turno_ventas_id uuid references turnos(id),
 origen_historico text,sucursal_historica_id uuid references sucursales(id),nota_regularizacion text,check(anulado_en is null or coalesce(trim(motivo_anulacion),'')<>''),
 constraint pago_historico_respaldo check((origen_fondos='historico' and origen_historico is not null and nota_regularizacion is not null and referencia is not null and origen_historico in('boveda','ventas','transferencia','tarjeta') and length(trim(nota_regularizacion)) between 10 and 1000 and length(trim(referencia)) between 3 and 200 and comprobante_ruta is not null and sucursal_historica_id is not null)
  or (origen_fondos is distinct from 'historico' and origen_historico is null and sucursal_historica_id is null and nota_regularizacion is null)));
create unique index pagos_historicos_referencia on pagos(proveedor_id,lower(trim(referencia))) where origen_fondos='historico' and anulado_en is null;
create view reservas_boveda_saldo with(security_invoker=true) as select r.*,greatest(0,r.monto-coalesce((select sum(p.monto) from pagos p where p.reserva_boveda_id=r.id and p.anulado_en is null),0)) as pendiente from reservas_boveda r;
create table pago_aplicaciones(id bigserial primary key,pago_id uuid not null references pagos(id),factura_id uuid not null references facturas(id),monto numeric(14,2) not null check(monto>0),unique(pago_id,factura_id));
create table complementos_pago(id uuid primary key,rfc_receptor text);create table complemento_facturas(complemento_id uuid,factura_uuid text,monto_pagado numeric);
create type estado_orden as enum('borrador','enviada','confirmada','cerrada','cancelada');
create table ordenes_compra(id uuid primary key default gen_random_uuid(),folio text not null unique,proveedor_id uuid not null references proveedores(id),
 sucursal_id uuid references sucursales(id),estado estado_orden not null default 'borrador',rfc_receptor text references razones_sociales(rfc));
create table orden_sucursal_correcciones(id uuid primary key,orden_id uuid not null references ordenes_compra(id),sucursal_anterior uuid references sucursales(id),sucursal_nueva uuid references sucursales(id),
 motivo text not null,facturas uuid[] not null,recepciones jsonb not null,usuario_id uuid not null references perfiles(id),creado_en timestamptz not null default now());
create table capex_presupuestos(id uuid primary key default gen_random_uuid(),proyecto_id uuid not null,revision integer not null,categoria text not null,monto numeric(16,2) not null);
create table capex_asignaciones(id uuid primary key default gen_random_uuid(),orden_id uuid references ordenes_compra(id),factura_id uuid references facturas(id),proyecto_id uuid not null,categoria text not null,
 monto numeric(16,2) not null check(monto>0),check(num_nonnulls(orden_id,factura_id)=1));
create table factura_ordenes(factura_id uuid not null references facturas(id),orden_id uuid not null,primary key(factura_id,orden_id));
create table factura_recepciones(id uuid primary key,factura_id uuid,anulada_en timestamptz);
create table factura_cancelaciones(factura_id uuid primary key references facturas(id),motivo text not null check(length(trim(motivo)) between 5 and 1000),anterior jsonb not null,ordenes uuid[] not null,usuario_id uuid not null default auth.uid() references perfiles(id),creado_en timestamptz not null default now());
create table factura_programacion_historial(factura_id uuid,tipo text check(tipo in('recepcion','pago')),fecha_anterior date,forma_anterior forma_pago);
create table ventas_dia(id uuid primary key,sucursal_id uuid,fecha date,tarjeta numeric);create table rappi_fin_importaciones(id uuid primary key,rfc text,reporte jsonb,sustituida_en timestamptz);create table nomina_reales(id uuid primary key,anulada_en timestamptz);
create function registrar_pago_ventas(p_datos jsonb) returns uuid language sql as $$select null::uuid$$;create function registrar_pago_boveda_acumulado(p_datos jsonb) returns uuid language sql as $$select null::uuid$$;`;
const reales=['mi_rol','ve_compras','edita_compras','hoy_mx','exigir_admin_compras','pagado_factura','neto_factura','saldo_factura','cubierto_por_complementos','falta_complemento','cotejo_factura',
 'actualizar_estado_factura','anular_pago','registrar_pago','cancelar_factura','registrar_gasto_manual','sustituir_factura_manual','razon_admite_sucursal','registrar_pago_con_origen',
 // Funciones de los triggers que se disparan al crear, pagar, anular o cancelar.
 'recalcular_por_nota','heredar_cuenta_factura','notas_siguen_factura','periodo_cubre','periodo_cubre_factura','notas_siguen_periodo','validar_razon_documento','proteger_recepcion_directa','devolver_pago_boveda','control_efectivo_ventas','proteger_respaldo_pago_historico'];
const TRIGGERS=`create trigger facturas_nota_credito after insert or update of estado on facturas for each row execute function recalcular_por_nota();
create trigger facturas_heredar_cuenta before insert on facturas for each row execute function heredar_cuenta_factura();
create trigger facturas_notas_siguen after insert or update of cuenta_pl,sucursal_id on facturas for each row execute function notas_siguen_factura();
create trigger facturas_periodo_cubre before insert on facturas for each row execute function periodo_cubre_factura();
create trigger facturas_notas_siguen_periodo after insert on facturas for each row execute function notas_siguen_periodo();
create trigger z_razon_documento before insert or update on facturas for each row execute function validar_razon_documento();
create trigger recepcion_directa_conceptos before insert or update or delete on factura_conceptos for each row execute function proteger_recepcion_directa();
create trigger recepcion_directa_factura before update on facturas for each row execute function proteger_recepcion_directa();
create trigger devolver_pago_boveda after update of anulado_en on pagos for each row execute function devolver_pago_boveda();
create trigger control_pagos_ventas_anulacion after update of anulado_en on pagos for each row execute function control_efectivo_ventas();
create trigger proteger_respaldo_pago_historico before update on pagos for each row execute function proteger_respaldo_pago_historico();`;
async function construir({previo,extra=''}={}){
 const db=new PGlite();await db.exec(BASE);await db.exec(extra);for(const n of reales)await db.exec(real(n));
 // La base que envuelve 20261211120000, que se corre completa abajo.
 await db.exec(real('registrar_pago_simple','20261211'));
 await db.exec(TRIGGERS+`create view facturas_saldo with(security_invoker=true) as select f.*,saldo_factura(f.id) saldo,neto_factura(f.id) neto,pagado_factura(f.id) pagado,falta_complemento(f.id) falta_complemento from facturas f`);
 for(const m of ['20261211120000_pagos_razon_social.sql','20261020230000_banca_banregio.sql','20261029200000_banca_conciliacion.sql'])await db.exec(load(M+m));
 await db.exec(`update razones_sociales set cuenta_banco='Banregio',cuenta_terminacion='1234';
 insert into banca_cuentas values('${CTA}','banregio','999999991234','058999999999991234','AAA010101AA1','MXN','X','${A}',now()),('${CTA2}','banregio','888888885678','058888888888885678','BBB010101BB1','MXN','Y','${A}',now());
 insert into banca_importaciones values('${IMP}','${CTA}','p.xlsx',repeat('a',64),'{}','2026-12-01','2026-12-20','2026-12-01','2026-12-20',0,0,0,0,1,1,0,null,'${A}',now());`);
 await ser(db,A);const antes=previo&&await previo(db);
 await db.exec(load(M+NUEVA));db.antes=antes;
 await db.exec('grant usage on schema public,auth to authenticated;grant select on all tables in schema public to authenticated;');return db;
}
const ser=(db,id)=>db.query(`select set_config('request.jwt.claims',$1,false)`,[JSON.stringify({sub:id})]);
let fila=0;
const mov=async(db,cargo,{fecha='2026-12-15',abono=0,ref='_',cta=CTA}={})=>(await db.query(`insert into banca_movimientos(cuenta_id,fecha,fila_origen,descripcion,referencia,clasificacion,cargo,abono,saldo,huella,importacion_id) values('${cta}',$1,$2::int,'MOV',$3,'',$4,$5,0,$2::int::text,'${IMP}') returning id`,[fecha,++fila,ref,cargo,abono])).rows[0].id;
export {load,real,M,A,C,S,S2,P,P2,BANCO,CTA,CTA2,IMP,construir,ser,mov};
