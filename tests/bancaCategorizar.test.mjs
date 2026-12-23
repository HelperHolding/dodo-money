import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {conceptoDeCuenta,cuentaDePago} from '../lib/banca/conciliacion.ts';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^﻿/,'').replace(/\r\n/g,'\n');
const M='supabase/migrations/';
const NUEVA='20261222120000_banca_categorizar.sql',migraciones=readdirSync(new URL('../'+M,import.meta.url)).filter(f=>f.endsWith('.sql')).sort().map(f=>[f,load(M+f)]);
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
create table proveedores(id uuid primary key,rfc text not null unique check(rfc ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$'),razon_social text not null,regimen_fiscal text not null default '601' check(regimen_fiscal ~ '^6[0-9]{2}$'),dias_credito integer not null default 0 check(dias_credito between 0 and 365),clabe text,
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
async function construir(previo){
 const db=new PGlite();await db.exec(BASE);for(const n of reales)await db.exec(real(n));
 // La base que envuelve 20261211120000, que se corre completa abajo.
 await db.exec(real('registrar_pago_simple','20261211'));
 await db.exec(TRIGGERS+`create view facturas_saldo with(security_invoker=true) as select f.*,saldo_factura(f.id) saldo,neto_factura(f.id) neto,pagado_factura(f.id) pagado,falta_complemento(f.id) falta_complemento from facturas f`);
 for(const m of ['20261211120000_pagos_razon_social.sql','20261020230000_banca_banregio.sql','20261029200000_banca_conciliacion.sql'])await db.exec(load(M+m));
 await db.exec(`update razones_sociales set cuenta_banco='Banregio',cuenta_terminacion='1234';
 insert into banca_cuentas values('${CTA}','banregio','999999991234','058999999999991234','AAA010101AA1','MXN','X','${A}',now()),('${CTA2}','banregio','888888885678','058888888888885678','BBB010101BB1','MXN','Y','${A}',now());
 insert into banca_importaciones values('${IMP}','${CTA}','p.xlsx',repeat('a',64),'{}','2026-12-01','2026-12-20','2026-12-01','2026-12-20',0,0,0,0,1,1,0,null,'${A}',now());`);
 await ser(db,A);const antes=previo&&await previo(db);
 await db.exec(load(M+NUEVA));db.antes=antes;return db;
}
// La base se construye una vez; cada prueba abre su propia copia.
let copia;
const volcado=()=>copia??=construir().then(async db=>{try{return await db.dumpDataDir('none');}finally{await db.close();}});
async function nueva(previo){
 if(previo)return construir(previo);
 const db=new PGlite({loadDataDir:await volcado()});await ser(db,A);return db;
}
const ser=(db,id)=>db.query(`select set_config('request.jwt.claims',$1,false)`,[JSON.stringify({sub:id})]);
let fila=0;
const mov=async(db,cargo,{fecha='2026-12-15',abono=0,ref='_',cta=CTA}={})=>(await db.query(`insert into banca_movimientos(cuenta_id,fecha,fila_origen,descripcion,referencia,clasificacion,cargo,abono,saldo,huella,importacion_id) values('${cta}',$1,$2::int,'MOV',$3,'',$4,$5,0,$2::int::text,'${IMP}') returning id`,[fecha,++fila,ref,cargo,abono])).rows[0].id;
const fac=async(db,total,{prov=P,rfc='AAA010101AA1',cuenta='renta'}={})=>(await db.query(`insert into facturas(uuid,xml_ruta,tipo,fecha_emision,rfc_emisor,nombre_emisor,regimen_emisor,rfc_receptor,subtotal,total,proveedor_id,vence_el,cuenta_pl,sucursal_id) values(gen_random_uuid()::text,'x','ingreso','2026-12-01','R','N','601',$1,$2,$2,$3,'2026-12-10',$4,$5) returning id`,[rfc,total,prov,cuenta,rfc==='BBB010101BB1'?S2:null])).rows[0].id;
const cat=async(db,movs,datos,sol=crypto.randomUUID())=>(await db.query('select categorizar_banca($1,$2,$3) id',[sol,movs,JSON.stringify(datos)])).rows[0].id;
const uno=async(db,q,p)=>(await db.query(q,p)).rows[0];
const cuenta=async(db,t)=>Number((await uno(db,`select count(*) n from ${t}`)).n);
const pago=(f,monto,extra={})=>({categoria:'pago_factura',proveedor:P,aplicaciones:[{factura_id:f,monto}],...extra});
const gasto=(extra={})=>({categoria:'gasto',proveedor:P,cuenta_pl:'servicios',concepto:'Recibo de luz',iva:0,...extra});
const probar=(nombre,fn,previo)=>test('categorizar: '+nombre,async()=>{const db=await nueva(previo);try{await fn(db);}finally{await db.close();}});

probar('un cargo paga la factura con datos del movimiento',async db=>{
 const f=await fac(db,1000),m=await mov(db,1000,{ref:'48213'}),k=await cat(db,[m],pago(f,1000));
 const x=await uno(db,`select c.*,p.monto,p.fecha::text f,p.referencia,p.cuenta_origen,p.rfc_pagador,p.origen_fondos,p.motivo_fuera_de_dia from banca_conciliaciones c join pagos p on p.id=c.pago_creado_id where c.id=$1`,[k]);
 assert.deepEqual([x.tipo,x.concepto,x.diferencia,x.monto,x.f,x.referencia,x.cuenta_origen,x.rfc_pagador,x.origen_fondos,x.motivo_fuera_de_dia,x.factura_creada_id],
  ['pago_factura','renta','0.00','1000.00','2026-12-15','48213','Banregio ••1234','AAA010101AA1','transferencia','Movimiento bancario del 15/12/2026',null]);
 assert.equal((await uno(db,'select estado from facturas where id=$1',[f])).estado,'pagada');
});
probar('abono y varias facturas; la suma debe ser el cargo',async db=>{
 const a=await fac(db,600),b=await fac(db,1000),m=await mov(db,900);
 const datos=(y)=>({categoria:'pago_factura',proveedor:P,aplicaciones:[{factura_id:a,monto:600},{factura_id:b,monto:y}]});
 await assert.rejects(cat(db,[m],datos(200)),/no suma el monto/);
 await cat(db,[m],datos(300));
 assert.equal((await uno(db,'select estado,saldo_factura(id) s from facturas where id=$1',[b])).s,'700.00');
});
probar('rechaza otra razón social, otro proveedor, abonos y factura ya pagada, sin dejar nada a medias',async db=>{
 const m=await mov(db,100),ab=await mov(db,0,{abono:100}),ajena=await fac(db,100,{rfc:'BBB010101BB1'}),otro=await fac(db,100,{prov:P2}),f=await fac(db,100);
 await assert.rejects(cat(db,[m],pago(ajena,100)),/razón social de la cuenta/);
 await assert.rejects(cat(db,[m],pago(otro,100)),/mismo proveedor/);
 await assert.rejects(cat(db,[ab],pago(f,100)),/solo cargos/i);
 await cat(db,[await mov(db,100,{fecha:'2026-11-01'})],pago(f,100));
 await assert.rejects(cat(db,[m],pago(f,100)),/su saldo es/);
 assert.equal(await cuenta(db,'pagos'),1);assert.equal(await cuenta(db,'banca_conciliaciones'),1);
});
probar('comisión e IVA: un gasto de $10.00 y un pago de $11.60; guarda el proveedor del banco',async db=>{
 const c=await mov(db,10),i=await mov(db,1.6);
 await assert.rejects(cat(db,[c,i],{categoria:'comision_bancaria',movimiento_iva:i}),/proveedor del banco/);
 const k=await cat(db,[c,i],{categoria:'comision_bancaria',movimiento_iva:i,proveedor:BANCO,sucursal:S});
 const x=await uno(db,`select f.subtotal,f.iva,f.total,f.origen,f.estado,f.sucursal_id,q.cuenta_pl,p.monto,c.concepto from banca_conciliaciones c join facturas f on f.id=c.factura_creada_id join factura_conceptos q on q.factura_id=f.id join pagos p on p.id=c.pago_creado_id where c.id=$1`,[k]);
 assert.deepEqual(x,{subtotal:'10.00',iva:'1.60',total:'11.60',origen:'manual',estado:'pagada',sucursal_id:S,cuenta_pl:'otros',monto:'11.60',concepto:'comisiones_bancarias'});
 // Misma referencia «_» y mismo importe otro día: es otra comisión y no pide confirmación.
 await cat(db,[await mov(db,11.6,{fecha:'2026-12-16'})],{categoria:'comision_bancaria'});
 assert.equal(await cuenta(db,'pagos'),2);
});
probar('gasto sin factura: IVA y cuenta inválida',async db=>{
 const m=await mov(db,116);
 await assert.rejects(cat(db,[m],gasto({iva:116})),/IVA/);
 await assert.rejects(cat(db,[m],gasto({cuenta_pl:'inventada'})),/cuenta/);
 const k=await cat(db,[m],gasto({iva:16}));
 const x=await uno(db,'select f.subtotal,f.sucursal_id,c.concepto from banca_conciliaciones c join facturas f on f.id=c.factura_creada_id where c.id=$1',[k]);
 assert.deepEqual(x,{subtotal:'100.00',sucursal_id:null,concepto:'servicios'});
});
probar('pago parecido y factura parecida se confirman a propósito',async db=>{
 const m=await mov(db,500);
 await db.query(`insert into pagos(proveedor_id,fecha,monto,forma) values('${P}','2026-12-10',500,'transferencia')`);
 const e=await cat(db,[m],gasto()).catch(x=>x);assert.equal(e.hint,'otro_pago');
 await assert.rejects(cat(db,[m],gasto({otro_pago:true})),/nota/);
 await fac(db,500);
 const e2=await cat(db,[m],gasto({otro_pago:true,nota:'Segunda entrega'})).catch(x=>x);assert.equal(e2.hint,'no_es_factura');
 const k=await cat(db,[m],gasto({otro_pago:true,no_es_factura:true,nota:'Segunda entrega'}));
 assert.match((await uno(db,'select nota from banca_conciliaciones where id=$1',[k])).nota,/Segunda entrega.*otro pago.*no es la factura/i);
});
probar('fuera de 7 días o de otro proveedor no bloquea',async db=>{
 await db.query(`insert into pagos(proveedor_id,fecha,monto,forma) values('${P}','2026-12-07',500,'transferencia'),('${P}','2026-12-23',500,'transferencia'),('${P2}','2026-12-15',500,'transferencia')`);
 await cat(db,[await mov(db,500)],gasto());
});
probar('la misma solicitud no duplica; con otros datos se rechaza',async db=>{
 const m=await mov(db,50),sol=crypto.randomUUID(),k=await cat(db,[m],gasto(),sol);
 assert.equal(await cat(db,[m],gasto(),sol),k);assert.equal(await cuenta(db,'pagos'),1);
 await assert.rejects(cat(db,[m],gasto({concepto:'Otro recibo'}),sol),/otros datos/);
 await assert.rejects(cat(db,[m],gasto()),/ya está conciliado/);
});
probar('reserva de bóveda pendiente bloquea',async db=>{
 const f=await fac(db,80);await db.query(`insert into reservas_boveda(sucursal_id,factura_id,monto,motivo,fecha_pago) values('${S}',$1,80,'Pago en efectivo','2026-12-18')`,[f]);
 await assert.rejects(cat(db,[await mov(db,80)],pago(f,80)),/reserva/i);
 await db.query(`update reservas_boveda set anulado_en=now(),anulado_por='${A}',motivo_anulacion='Se paga por banco'`);
 await cat(db,[await mov(db,80)],pago(f,80));
});
probar('deshacer: pago, gasto, convertido a CFDI y emparejado',async db=>{
 const des=k=>db.query(`select anular_conciliacion($1,'Me equivoqué')`,[k]);
 const f=await fac(db,70),m=await mov(db,70),k=await cat(db,[m],pago(f,70));
 const pid=(await uno(db,'select pago_creado_id p from banca_conciliaciones where id=$1',[k])).p;
 await assert.rejects(db.query(`select anular_pago($1,'desde Compras')`,[pid]),/Banca/);
 await des(k);
 assert.equal((await uno(db,'select estado from facturas where id=$1',[f])).estado,'por_pagar');
 assert.ok((await uno(db,'select anulado_en a from pagos where id=$1',[pid])).a);
 assert.equal((await uno(db,'select count(*) n from banca_por_conciliar where id=$1',[m])).n,1);
 // La factura de $70 volvió a quedar pendiente: un gasto por el mismo monto debe confirmarse.
 const nuevo=gasto({no_es_factura:true}),g=await cat(db,[m],nuevo),gf=(await uno(db,'select factura_creada_id f from banca_conciliaciones where id=$1',[g])).f;await des(g);
 assert.equal((await uno(db,'select estado from facturas where id=$1',[gf])).estado,'cancelada');
 const h=await cat(db,[m],nuevo),hf=(await uno(db,'select factura_creada_id f from banca_conciliaciones where id=$1',[h])).f;
 await db.query(`update facturas set origen='cfdi',uuid='U1',xml_ruta='x' where id=$1`,[hf]);await des(h);
 assert.equal((await uno(db,'select estado from facturas where id=$1',[hf])).estado,'por_pagar');
 const p=(await uno(db,`insert into pagos(proveedor_id,fecha,monto,forma) values('${P2}','2026-12-15',70,'transferencia') returning id`)).id;
 const e=(await uno(db,`select conciliar_banca(gen_random_uuid(),array[$1::uuid],'pago_proveedor','proveedores',$2,'') id`,[m,JSON.stringify([{tipo:'pago',id:p}])])).id;await des(e);
 assert.equal((await uno(db,'select anulado_en a from pagos where id=$1',[p])).a,null);
});
probar('Compras avisa si Banca ya registró ese pago',async db=>{
 await cat(db,[await mov(db,90)],gasto());
 const f=await fac(db,90),d={solicitud:crypto.randomUUID(),proveedor:P,fecha:'2026-12-16',monto:90,origen:'transferencia',referencia:'SPEI 9001',comprobante:'pagos/c.pdf',motivo:'Entrega urgente',aplicaciones:[{factura_id:f,monto:90}]};
 const reg=x=>db.query('select registrar_pago_simple($1) id',[JSON.stringify(x)]);
 assert.equal((await reg(d).catch(x=>x)).hint,'otro_pago');
 await assert.rejects(reg({...d,otro_pago:true}),/nota/);
 const ok={...d,otro_pago:true,nota_otro_pago:'Otra entrega'};const {rows:[r]}=await reg(ok);assert.equal((await reg(ok)).rows[0].id,r.id);
 assert.equal((await uno(db,'select solicitud_datos s from pagos where id=$1',[r.id])).s.nota_otro_pago,'Otra entrega');
 const f2=await fac(db,90);
 await reg({...d,solicitud:crypto.randomUUID(),origen:'tarjeta',referencia:'TDC 9002',aplicaciones:[{factura_id:f2,monto:90}]});
});
probar('solo admin escribe',async db=>{
 const m=await mov(db,10);await ser(db,C);
 await assert.rejects(cat(db,[m],gasto()),/Solo administración/);
 const p=await uno(db,`select has_function_privilege('anon','categorizar_banca(uuid,uuid[],jsonb)','execute') a,has_function_privilege('authenticated','categorizar_banca(uuid,uuid[],jsonb)','execute') b,has_function_privilege('authenticated','registrar_pago_simple_razon(jsonb)','execute') c,
  has_function_privilege('anon','registrar_pago_simple(jsonb)','execute') d,has_function_privilege('authenticated','registrar_pago_simple(jsonb)','execute') e`);
 assert.deepEqual(p,{a:false,b:true,c:false,d:false,e:true});
});
probar('sucursal: la principal admite todas y Oficina; las demás, solo las suyas',async db=>{
 const g=(cta,sucursal,monto)=>mov(db,monto,{cta}).then(m=>cat(db,[m],gasto({sucursal})));
 await assert.rejects(g(CTA2,S,21),/sucursal no es de la razón social/);
 await assert.rejects(g(CTA2,'',22),/Elige la sucursal/);
 for(const [cta,suc,monto] of [[CTA2,S2,23],[CTA,S,24],[CTA,'',25]]){
  const k=await g(cta,suc,monto);
  assert.equal((await uno(db,'select f.sucursal_id s from banca_conciliaciones c join facturas f on f.id=c.factura_creada_id where c.id=$1',[k])).s,suc||null);
 }
});
probar('comisiones repetidas: misma referencia, importe y día se registran todas',async db=>{
 const com={categoria:'comision_bancaria',proveedor:BANCO};
 for(const ref of ['_','_','','0000001','0000001'])await cat(db,[await mov(db,11.6,{ref})],com);
 assert.equal(await cuenta(db,'pagos'),5);assert.equal(await cuenta(db,'banca_conciliaciones'),5);
 const {rows}=await db.query('select referencia r from pagos order by referencia');
 assert.equal(rows.filter(x=>x.r==='0000001').length,2);assert.equal(rows.filter(x=>/^Banregio 15\/12\/2026 · fila \d+$/.test(x.r)).length,3);
 assert.equal((await uno(db,`select count(distinct folio) n from facturas where origen='manual'`)).n,5);
});
probar('factura pagada con el panel abierto: mensaje claro y nada a medias',async db=>{
 const f=await fac(db,300),m=await mov(db,300);
 // Otra persona la paga desde Compras mientras el panel sigue abierto.
 await db.query('select registrar_pago_simple($1)',[JSON.stringify({solicitud:crypto.randomUUID(),proveedor:P,fecha:'2026-12-04',monto:300,origen:'transferencia',referencia:'SPEI 300',comprobante:'pagos/c.pdf',aplicaciones:[{factura_id:f,monto:300}]})]);
 await assert.rejects(cat(db,[m],pago(f,300)),/su saldo es 0/);
 assert.deepEqual([await cuenta(db,'pagos'),await cuenta(db,'pago_aplicaciones'),await cuenta(db,'banca_conciliaciones'),await cuenta(db,'banca_conciliacion_movimientos')],[1,1,0,0]);
 assert.equal((await uno(db,'select count(*) n from banca_por_conciliar where id=$1',[m])).n,1);
});
probar('un fallo a la mitad no deja documento, pago ni proveedor del banco',async db=>{
 const m=await mov(db,60);
 await db.exec(`create function falla() returns trigger language plpgsql as $$begin raise exception 'falla simulada';end$$;create trigger falla before insert on banca_conciliacion_documentos for each row execute function falla();`);
 await assert.rejects(cat(db,[m],{categoria:'comision_bancaria',proveedor:BANCO}),/falla simulada/);
 assert.deepEqual([await cuenta(db,'facturas'),await cuenta(db,'pagos'),await cuenta(db,'banca_conciliaciones')],[0,0,0]);
 assert.equal((await uno(db,'select proveedor_banco_id p from banca_cuentas where id=$1',[CTA])).p,null);
});
probar('montos con más de dos decimales no descuadran el pago',async db=>{
 const a=await fac(db,500),b=await fac(db,800),m=await mov(db,1000);
 await assert.rejects(cat(db,[m],{categoria:'pago_factura',proveedor:P,aplicaciones:[{factura_id:a,monto:333.335},{factura_id:b,monto:666.665}]}),/dos decimales/);
 await assert.rejects(cat(db,[m],{categoria:'pago_factura',proveedor:P,aplicaciones:[{factura_id:a,monto:500},{factura_id:a,monto:500}]}),/dos veces/);
 assert.equal(await cuenta(db,'pagos'),0);
});
probar('el concepto de flujo es el de la factura que recibe más dinero',async db=>{
 const a=await fac(db,900,{cuenta:'renta'}),b=await fac(db,400,{cuenta:'marketing_agregadores'}),m=await mov(db,500);
 const k=await cat(db,[m],{categoria:'pago_factura',proveedor:P,aplicaciones:[{factura_id:a,monto:100},{factura_id:b,monto:400}]});
 assert.equal((await uno(db,'select concepto c from banca_conciliaciones where id=$1',[k])).c,'marketing');
});
// [nombre, facturas por orden de id: {encabezado, renglones:[importe, cuenta], aplicado}, concepto esperado]
const CONCEPTOS_CASOS=[
 ['gasto manual sin cuenta en el encabezado',[{renglones:[[1000,'renta']],aplicado:1000}],'renta'],
 ['el renglón manda sobre el encabezado',[{encabezado:'servicios',renglones:[[1000,'renta']],aplicado:1000}],'renta'],
 ['el renglón mayor sin cuenta toma la del encabezado, como en el P&L',[{encabezado:'renta',renglones:[[100,'servicios'],[900,null]],aplicado:1000}],'renta'],
 ['manda el renglón de mayor monto, no el primero',[{renglones:[[300,'servicios'],[700,'inversiones']],aplicado:1000}],'capex'],
 ['sin renglones, el encabezado',[{encabezado:'regalias',renglones:[],aplicado:500}],'regalias'],
 ['un renglón en cero no cuenta',[{encabezado:'servicios',renglones:[[0,'renta']],aplicado:500}],'servicios'],
 ['nada clasificado',[{renglones:[[500,null]],aplicado:500}],'proveedores'],
 ['empate entre renglones: el primero capturado',[{renglones:[[500,'marketing'],[500,'renta']],aplicado:1000}],'marketing'],
 ['manda la factura que recibe más, no la más grande',[{renglones:[[9000,'renta']],aplicado:100},{renglones:[[400,'marketing_agregadores']],aplicado:400}],'marketing'],
 ['empate entre facturas: la de menor id',[{renglones:[[250,'servicios']],aplicado:250},{renglones:[[900,'renta']],aplicado:250}],'servicios'],
];
probar('el concepto de flujo sale del renglón, como en el P&L, e igual en la base y en pantalla',async db=>{
 for(const [nombre,facturas,esperado] of CONCEPTOS_CASOS){
  const ids=facturas.map(()=>crypto.randomUUID()).sort();
  for(const [i,f] of facturas.entries()){
   await db.query(`insert into facturas(id,origen,folio,tipo,fecha_emision,rfc_emisor,nombre_emisor,regimen_emisor,rfc_receptor,subtotal,total,proveedor_id,vence_el,cuenta_pl) values($1,'manual','M','ingreso','2026-12-01','R','N','601','AAA010101AA1',$2,$2,'${P}','2026-12-10',$3)`,
    [ids[i],f.renglones.reduce((t,[x])=>t+x,0)||f.aplicado,f.encabezado??null]);
   for(const [importe,cta] of f.renglones)await db.query(`insert into factura_conceptos(factura_id,descripcion,cantidad,unidad,valor_unitario,importe,cuenta_pl) values($1,'x',1,'',$2,$2,$3)`,[ids[i],importe,cta]);
  }
  const m=await mov(db,facturas.reduce((t,f)=>t+f.aplicado,0));
  const k=await cat(db,[m],{categoria:'pago_factura',proveedor:P,aplicaciones:facturas.map((f,i)=>({factura_id:ids[i],monto:f.aplicado})).reverse()});
  const {c,p}=await uno(db,'select concepto c,pago_creado_id p from banca_conciliaciones where id=$1',[k]);
  assert.equal(c,esperado,nombre);
  // Lo mismo que leen el panel y las sugerencias, en el orden contrario.
  const {rows}=await db.query(`select a.monto,a.factura_id,jsonb_build_object('cuenta_pl',f.cuenta_pl,'factura_conceptos',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'importe',q.importe,'cuenta_pl',q.cuenta_pl) order by q.id desc),'[]') from factura_conceptos q where q.factura_id=f.id)) facturas
   from pago_aplicaciones a join facturas f on f.id=a.factura_id where a.pago_id=$1 order by f.id desc`,[p]);
  assert.equal(conceptoDeCuenta(cuentaDePago(rows)),c,nombre);
  await db.query('select anular_conciliacion($1,$2)',[k,'Siguiente caso']);
 }
});
probar('la comisión cubre el mes del movimiento; el gasto sigue la regla del proveedor',async db=>{
 await db.query(`update proveedores set cubre_inicio='anteriores' where id in('${P}','${BANCO}')`);
 const cubre=async k=>uno(db,'select f.cubre_desde::text d,f.cubre_hasta::text h from banca_conciliaciones c join facturas f on f.id=c.factura_creada_id where c.id=$1',[k]);
 assert.deepEqual(await cubre(await cat(db,[await mov(db,10)],{categoria:'comision_bancaria',proveedor:BANCO})),{d:'2026-12-01',h:'2026-12-31'});
 assert.deepEqual(await cubre(await cat(db,[await mov(db,12,{fecha:'2026-02-28'})],{categoria:'comision_bancaria',proveedor:BANCO})),{d:'2026-02-01',h:'2026-02-28'});
 assert.deepEqual(await cubre(await cat(db,[await mov(db,11)],gasto())),{d:'2026-11-01',h:'2026-11-30'});
});
probar('comisión: valida cuál es el IVA y que sea del mismo día',async db=>{
 const c=await mov(db,10),i=await mov(db,1.6),i2=await mov(db,1.6,{fecha:'2026-12-16'}),com=x=>({categoria:'comision_bancaria',proveedor:BANCO,...x});
 await assert.rejects(cat(db,[c,i],com()),/cuál de los dos/);
 await assert.rejects(cat(db,[c,i],com({movimiento_iva:c})),/IVA no puede ser mayor/);
 await assert.rejects(cat(db,[c,i2],com({movimiento_iva:i2})),/mismo día/);
 await assert.rejects(cat(db,[c],com({movimiento_iva:i})),/IVA/);
 await assert.rejects(cat(db,[c,i],gasto()),/un solo movimiento/);
 await assert.rejects(cat(db,[c],com({proveedor:crypto.randomUUID()})),/Proveedor no encontrado/);
});
probar('un gasto sustituido por su CFDI se deshace y el CFDI queda por pagar',async db=>{
 const m=await mov(db,75),k=await cat(db,[m],gasto()),g=(await uno(db,'select factura_creada_id f from banca_conciliaciones where id=$1',[k])).f,c=await fac(db,75);
 await db.query('select sustituir_factura_manual($1,$2)',[c,g]);
 assert.equal((await uno(db,'select estado from facturas where id=$1',[c])).estado,'pagada');
 await db.query(`select anular_conciliacion($1,'Me equivoqué')`,[k]);
 assert.equal((await uno(db,'select estado from facturas where id=$1',[c])).estado,'por_pagar');
 assert.equal((await uno(db,'select motivo_cancelacion m from facturas where id=$1',[g])).m.startsWith('Sustituido por CFDI'),true);
});
probar('anular_pago conserva sus reglas para pagos que no son de Banca',async db=>{
 const f=await fac(db,40),d={solicitud:crypto.randomUUID(),proveedor:P,fecha:'2026-12-04',monto:40,origen:'transferencia',referencia:'SPEI 40',comprobante:'pagos/c.pdf',aplicaciones:[{factura_id:f,monto:40}]};
 const id=(await uno(db,'select registrar_pago_simple($1) id',[JSON.stringify(d)])).id,an=motivo=>db.query('select anular_pago($1,$2)',[id,motivo]);
 await assert.rejects(an('  '),/Escribe el motivo/);
 await ser(db,C);await assert.rejects(an('Error'),/Corporativo solo puede consultar/);await ser(db,A);
 await an(' Error ');const p=await uno(db,'select anulado_por,motivo_anulacion from pagos where id=$1',[id]);
 assert.deepEqual(p,{anulado_por:A,motivo_anulacion:'Error'});assert.equal((await uno(db,'select estado from facturas where id=$1',[f])).estado,'por_pagar');
 await assert.rejects(an('Otra vez'),/ya estaba anulado/);
});
probar('lo conciliado antes de la migración no cambia y se puede anular',async db=>{
 const {id,fila:antes,pago:p}=db.antes,{pago_creado_id,factura_creada_id,...ahora}=await uno(db,'select * from banca_conciliaciones where id=$1',[id]);
 assert.deepEqual(ahora,antes);assert.deepEqual([pago_creado_id,factura_creada_id],[null,null]);
 await assert.rejects(db.query(`select anular_pago($1,'desde Compras')`,[p]),/Banca/);
 await db.query(`select anular_conciliacion($1,'Me equivoqué')`,[id]);await db.query(`select anular_pago($1,'desde Compras')`,[p]);
},async db=>{
 const m=await mov(db,55),p=(await uno(db,`insert into pagos(proveedor_id,fecha,monto,forma) values('${P2}','2026-12-15',55,'transferencia') returning id`)).id;
 const {id}=await uno(db,`select conciliar_banca(gen_random_uuid(),array[$1::uuid],'pago_proveedor','proveedores',$2,'') id`,[m,JSON.stringify([{tipo:'pago',id:p}])]);
 return {id,pago:p,fila:await uno(db,'select * from banca_conciliaciones where id=$1',[id])};
});
probar('un pago parecido a 7 días exactos bloquea, antes y después',async db=>{
 for(const [monto,fecha] of [[501,'2026-12-08'],[502,'2026-12-22']]){
  await db.query(`insert into pagos(proveedor_id,fecha,monto,forma) values('${P}',$1,$2,'transferencia')`,[fecha,monto]);
  assert.equal((await cat(db,[await mov(db,monto)],gasto()).catch(x=>x)).hint,'otro_pago');
 }
 // En sentido contrario, desde Compras.
 await cat(db,[await mov(db,503)],gasto());const f=await fac(db,503);
 for(const fecha of ['2026-12-08','2026-12-22'])
  assert.equal((await db.query('select registrar_pago_simple($1)',[JSON.stringify({solicitud:crypto.randomUUID(),proveedor:P,fecha,monto:503,origen:'transferencia',aplicaciones:[{factura_id:f,monto:503}]})]).catch(x=>x)).hint,'otro_pago');
});
probar('deshacer: motivo de 5 a 1,000 caracteres y la solicitud deshecha no se repite',async db=>{
 const m=await mov(db,30),sol=crypto.randomUUID(),k=await cat(db,[m],gasto(),sol),des=x=>db.query('select anular_conciliacion($1,$2)',[k,x]);
 await assert.rejects(des('Mal.'),/5 a 1,000 caracteres/);await assert.rejects(des('x'.repeat(1001)),/5 a 1,000 caracteres/);
 assert.equal((await uno(db,'select anulada_en a from banca_conciliaciones where id=$1',[k])).a,null);
 await des('x'.repeat(1000));
 await assert.rejects(cat(db,[m],gasto(),sol),/ya se deshizo; vuelve a abrir el movimiento/);assert.equal(await cuenta(db,'pagos'),1);
});
probar('Compras y Banca toman el mismo candado por proveedor antes de buscar pagos parecidos',async db=>{
 const tiene=async()=>(await uno(db,`select count(*)::int n from pg_locks where locktype='advisory' and granted and objsubid=1 and ((classid::bigint<<32)|objid::bigint)=hashtextextended('pago-proveedor:${P}',0)`)).n;
 const f=await fac(db,61),m=await mov(db,60),d={solicitud:crypto.randomUUID(),proveedor:P.toUpperCase(),fecha:'2026-12-04',monto:61,origen:'transferencia',referencia:'SPEI 61',comprobante:'pagos/c.pdf',aplicaciones:[{factura_id:f,monto:61}]};
 for(const llamar of [()=>cat(db,[m],gasto()),()=>db.query('select registrar_pago_simple($1)',[JSON.stringify(d)])]){
  await db.query('begin');assert.equal(await tiene(),0);await llamar();assert.equal(await tiene(),1);await db.query('rollback');
 }
 const src=async n=>(await uno(db,`select prosrc s from pg_proc where oid=$1::regproc`,[n])).s,orden=(s,...xs)=>{const p=xs.map(x=>s.indexOf(x));assert.ok(p.every((x,i)=>x>=0&&(!i||x>p[i-1])),JSON.stringify(p));};
 orden(await src('categorizar_banca'),'for no key update',"'pago-proveedor:'",'from public.pagos p','from public.facturas f where f.id in');
 orden(await src('registrar_pago_simple'),"'pago-proveedor:'",'from public.pagos p','registrar_pago_simple_razon');
 orden(await src('anular_pago'),'from pagos where id=p_id for update','from banca_conciliacion_documentos','update pagos');
 // Sin proveedor no se pierde el mensaje de siempre.
 await assert.rejects(cat(db,[m],gasto({proveedor:null})),/Elige el proveedor/);
 await assert.rejects(db.query('select registrar_pago_simple($1)',[JSON.stringify({...d,proveedor:'',comprobante:''})]),/Adjunta el comprobante/);
});
const PRUEBA=()=>load('supabase/pruebas/20261222120000_banca_categorizar.sql');
const TOCADAS=['facturas','factura_conceptos','pagos','pago_aplicaciones','proveedores','banca_cuentas','banca_importaciones','banca_movimientos','banca_conciliaciones'];
const conteos=async db=>{const r={};for(const t of TOCADAS)r[t]=await cuenta(db,t);return r;};
const correr=db=>db.exec(PRUEBA()).then(()=>assert.fail('la prueba SQL debe terminar en error'),e=>e.message);
probar('la prueba SQL de Sebastián termina en PRUEBAS OK y no deja datos',async db=>{
 // Datos previos parecidos a los de la prueba: no deben estorbar.
 await fac(db,100);await fac(db,150);
 await db.query(`insert into pagos(proveedor_id,fecha,monto,forma) values('${P}',hoy_mx()-1,100,'transferencia'),('${BANCO}',hoy_mx()-1,11.6,'transferencia')`);
 await db.query(`update banca_cuentas set proveedor_banco_id='${BANCO}'`);
 const antes=await conteos(db);
 assert.equal(await correr(db),'PRUEBAS OK');
 assert.deepEqual(await conteos(db),antes);
 assert.equal((await uno(db,`select current_setting('request.jwt.claims') c`)).c,JSON.stringify({sub:A}));
});
probar('la prueba SQL lista la conciliación anterior que apunta a un pago anulado',async db=>{
 const m=await mov(db,55),p=(await uno(db,`insert into pagos(proveedor_id,fecha,monto,forma) values('${P2}','2026-12-15',55,'transferencia') returning id`)).id;
 await db.query(`select conciliar_banca(gen_random_uuid(),array[$1::uuid],'pago_proveedor','proveedores',$2,'')`,[m,JSON.stringify([{tipo:'pago',id:p}])]);
 // Antes de la migración Compras podía anularlo sin soltar el movimiento.
 await db.query(`update pagos set anulado_en=now(),anulado_por='${A}',motivo_anulacion='antes' where id=$1`,[p]);
 assert.equal(await correr(db),'PRUEBAS OK · Revisar conciliaciones con pago anulado: 15/12/2026 OTRO $55.00');
});
probar('la prueba SQL detecta una función descompuesta',async db=>{
 const antes=await conteos(db),original=(await uno(db,`select pg_get_functiondef('anular_pago(uuid,text)'::regprocedure) d`)).d;
 // Compras vuelve a poder anular un pago ligado al banco.
 await db.exec(real('anular_pago'));
 assert.match(await correr(db),/^FALLÓ: Compras anuló un pago ligado al banco · no dio error/);
 // Si falla por otra razón, el mensaje dice cuál.
 await db.exec(`create or replace function anular_pago(p_id uuid,p_motivo text) returns void language plpgsql as $$begin raise exception 'otra causa';end$$`);
 assert.match(await correr(db),/^FALLÓ: Compras anuló un pago ligado al banco · otra causa/);
 await db.exec(original);
 // Un error inesperado también dice en qué paso ocurrió.
 await db.exec(`create or replace function anular_conciliacion(p_id uuid,p_motivo text) returns void language plpgsql as $$begin raise exception 'se rompió';end$$`);
 assert.match(await correr(db),/^FALLÓ: 2\. .*se rompió/);
 assert.deepEqual(await conteos(db),antes);
});
probar('la prueba SQL detecta que se pierda el concepto por renglón o el mes de la comisión',async db=>{
 const original=(await uno(db,`select pg_get_functiondef('categorizar_banca(uuid,uuid[],jsonb)'::regprocedure) d`)).d;
 const romper=async(a,b)=>{assert.ok(original.includes(a),a);await db.exec(original.replace(a,()=>b));return correr(db)};
 assert.match(await romper('coalesce(r.cuenta_pl,f.cuenta_pl)','f.cuenta_pl'),/^FALLÓ: concepto de flujo proveedores/);
 assert.match(await romper("if categoria='comision_bancaria' then update public.facturas",'if false then update public.facturas'),/^FALLÓ: la comisión no cubre el mes/);
});
test('categorizar: la prueba SQL en otro proyecto lo dice, sin error técnico',async()=>{
 const db=new PGlite();try{assert.match(await correr(db),/^Este no es el proyecto de dodo-money/)}finally{await db.close()}
});
probar('la prueba SQL avisa qué dato falta',async db=>{
 await db.exec(`update perfiles set activo=false where id='${A}'`);
 assert.match(await correr(db),/^FALTAN DATOS:/);
});
