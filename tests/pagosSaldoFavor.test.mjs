import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {construir,load,mov,ser,M,A,C,P,P2,S,S2} from './apoyo/baseBanca.mjs';
const NUEVA='20261223120000_pagos_saldo_favor.sql',E='AAA010101AA1',E2='BBB010101BB1';
let copia;
const volcado=()=>copia??=construir().then(async db=>{try{
 // Un pago anterior a la migración: debe quedar con $0.00 a favor.
 await db.exec(`insert into pagos(id,proveedor_id,fecha,monto,forma) values('00000000-0000-0000-0000-0000000000f0','${P2}','2026-12-01',50,'transferencia')`);
 await db.exec(load(M+NUEVA));return await db.dumpDataDir('none');}finally{await db.close();}});
const probar=(n,fn)=>test('saldo a favor: '+n,async()=>{const db=new PGlite({loadDataDir:await volcado()});try{await ser(db,A);await fn(db);}finally{await db.close();}});
const uno=async(db,q,p)=>(await db.query(q,p)).rows[0];
const fac=async(db,total,{prov=P,rfc=E,metodo=null}={})=>(await uno(db,`insert into facturas(uuid,xml_ruta,tipo,fecha_emision,rfc_emisor,nombre_emisor,regimen_emisor,rfc_receptor,subtotal,total,proveedor_id,vence_el,cuenta_pl,sucursal_id,metodo_pago)
 values(gen_random_uuid()::text,'x','ingreso','2026-12-01','R','N','601',$1,$2,$2,$3,'2026-12-10','renta',$4,$5) returning id`,[rfc,total,prov,rfc===E2?S2:null,metodo])).id;
let n=0;
const datos=(x={})=>({solicitud:crypto.randomUUID(),proveedor:P,empresa:E,fecha:'2026-12-11',monto:1000,a_favor:1000,origen:'transferencia',referencia:'REF-'+(++n),comprobante:'pagos/x.pdf',aplicaciones:[],motivo_anticipo:'Anticipo de obra',...x});
const pagar=async(db,x)=>(await uno(db,'select registrar_pago_con_saldo($1) id',[JSON.stringify(datos(x))])).id;
const recon=async(db,x={})=>(await uno(db,'select registrar_saldo_reconocido($1) id',[JSON.stringify({solicitud:crypto.randomUUID(),proveedor:P,empresa:E,fecha:'2026-12-10',monto:400,motivo:'Bonificación',referencia:'NC-'+(++n),documento:'saldos/x.pdf',...x})])).id;
const aplicar=async(db,origen,id,f,monto,{sol=crypto.randomUUID(),fecha='2026-12-12'}={})=>(await uno(db,'select aplicar_saldo($1,$2,$3,$4,$5,$6) id',[sol,origen,id,f,monto,fecha])).id;
const saldo=async(db,id)=>(await uno(db,'select original,aplicado,disponible from saldos_favor where id=$1',[id]));
const estado=async(db,f)=>(await uno(db,'select estado::text e,saldo_factura(id) s from facturas where id=$1',[f]));

probar('lo anterior queda sin saldo a favor',async db=>{
 assert.equal((await uno(db,`select a_favor from pagos`)).a_favor,'0.00');
 assert.equal((await uno(db,'select count(*)::int n from saldos_favor')).n,0);
});
probar('anticipo: sin factura, todo a favor, con cuenta de la razón social',async db=>{
 const id=await pagar(db),p=await uno(db,'select monto,a_favor,rfc_pagador,cuenta_origen,origen_fondos,motivo_anticipo from pagos where id=$1',[id]);
 assert.deepEqual(p,{monto:'1000.00',a_favor:'1000.00',rfc_pagador:E,cuenta_origen:'Banregio ••1234',origen_fondos:'transferencia',motivo_anticipo:'Anticipo de obra'});
 assert.equal((await uno(db,'select anticipo from saldos_favor where id=$1',[id])).anticipo,true);
});
probar('pago de más: liquida la factura y deja la diferencia',async db=>{
 const f=await fac(db,950),id=await pagar(db,{a_favor:50,aplicaciones:[{factura_id:f,monto:950}],motivo_anticipo:''});
 assert.equal((await estado(db,f)).e,'pagada');assert.equal((await saldo(db,id)).disponible,'50.00');
});
probar('pago de más: no deja saldo si una factura queda debiendo, ni si no suma',async db=>{
 const f=await fac(db,950);
 await assert.rejects(pagar(db,{a_favor:100,aplicaciones:[{factura_id:f,monto:900}]}),/primero liquida/i);
 await assert.rejects(pagar(db,{a_favor:40,aplicaciones:[{factura_id:f,monto:950}]}),/no suma/);
 await assert.rejects(pagar(db,{a_favor:0,aplicaciones:[{factura_id:f,monto:950}],monto:950}),/a favor/);
 assert.equal((await uno(db,'select count(*)::int n from pagos')).n,1);
});
probar('anticipo: exige motivo, comprobante, referencia y origen de banco',async db=>{
 await assert.rejects(pagar(db,{motivo_anticipo:'x'}),/motivo/i);
 await assert.rejects(pagar(db,{comprobante:''}),/comprobante/);
 await assert.rejects(pagar(db,{referencia:'a'}),/referencia/);
 for(const origen of ['boveda_acumulado','ventas',null])await assert.rejects(pagar(db,{origen}),/transferencia o tarjeta/);
 await assert.rejects(pagar(db,{fecha:'2026-12-09'}),/día de pago/);
});
probar('anticipo: la orden es del mismo proveedor y razón social, confirmada o cerrada',async db=>{
 const o=async(prov,rfc,e)=>(await uno(db,`insert into ordenes_compra(folio,proveedor_id,rfc_receptor,estado) values($1,$2,$3,$4) returning id`,['OC-'+(++n),prov,rfc,e])).id;
 for(const x of [await o(P2,E,'confirmada'),await o(P,E2,'confirmada'),await o(P,E,'borrador')])await assert.rejects(pagar(db,{orden:x}),/orden/i);
 const buena=await o(P,E,'confirmada'),id=await pagar(db,{orden:buena});
 assert.equal((await uno(db,'select orden_id from saldos_favor where id=$1',[id])).orden_id,buena);
});
probar('repetir la solicitud no duplica; otros datos con la misma se rechazan',async db=>{
 const x=datos(),r=y=>uno(db,'select registrar_pago_con_saldo($1) id',[JSON.stringify(y)]);
 const a=await r(x);assert.deepEqual(await r({...x,comprobante:'pagos/otro.pdf'}),a);
 await assert.rejects(r({...x,monto:900,a_favor:900}),/otro pago/);
});
probar('reintentar un registro ya anulado no responde como éxito',async db=>{
 const x=datos(),r=()=>uno(db,'select registrar_pago_con_saldo($1) id',[JSON.stringify(x)]);
 await uno(db,'select anular_pago($1,$2)',[(await r()).id,'Se registró mal']);
 await assert.rejects(r(),/Ese pago ya se anuló/);
 const y={solicitud:crypto.randomUUID(),referencia:'NC-ANULADA'},id=await recon(db,y);
 assert.equal(await recon(db,{...y,motivo:' Bonificación '}),id);
 await assert.rejects(recon(db,{...y,motivo:'Otro motivo'}),/otros datos/);
 await uno(db,'select anular_saldo_reconocido($1,$2)',[id,'Error de captura']);
 await assert.rejects(recon(db,y),/Ese saldo ya se anuló/);
});
probar('avisa del pago que Banca ya registró y de la referencia repetida',async db=>{
 const x=datos({referencia:'MISMA'});await uno(db,'select registrar_pago_con_saldo($1)',[JSON.stringify(x)]);
 await assert.rejects(pagar(db,{referencia:'misma',monto:10,a_favor:10}),/referencia ya está/);
 await assert.rejects(pagar(db,{}),/hace .* min/);
 // Un cargo de la cuenta categorizado en Banca ya es un pago: pide confirmar y explicar por qué es otro.
 const m=await mov(db,777,{fecha:'2026-12-11'});
 await uno(db,'select categorizar_banca($1,$2,$3)',[crypto.randomUUID(),[m],JSON.stringify({categoria:'gasto',proveedor:P,cuenta_pl:'servicios',concepto:'Recibo de luz',iva:0})]);
 const otro={monto:777,a_favor:777};
 await assert.rejects(pagar(db,otro),e=>e.hint==='otro_pago'&&/Banca ya registró/.test(e.message));
 await assert.rejects(pagar(db,{...otro,otro_pago:true}),/nota/);
 await assert.rejects(pagar(db,{...otro,otro_pago:true,nota_otro_pago:' no '}),/nota/);
 assert.ok(await pagar(db,{...otro,otro_pago:true,nota_otro_pago:'Segunda entrega'}));
});
probar('el candado de 10 minutos compara también las facturas y sus montos',async db=>{
 const f=await fac(db,100),g=await fac(db,100),h=await fac(db,60),i=await fac(db,40),x=a=>({monto:150,a_favor:50,aplicaciones:a});
 assert.ok(await pagar(db,x([{factura_id:f,monto:100}])));
 assert.ok(await pagar(db,x([{factura_id:g,monto:100}])),'otra factura es otro pago');
 assert.ok(await pagar(db,x([{factura_id:h,monto:60},{factura_id:i,monto:40}])));
 // El mismo pago con otra solicitud y otra referencia: ni en otro orden, ni aunque la factura vuelva a deber.
 await assert.rejects(pagar(db,x([{factura_id:g,monto:100}])),/hace .* min/);
 await assert.rejects(pagar(db,x([{factura_id:i,monto:40},{factura_id:h,monto:60}])),/hace .* min/);
 // Mismas facturas con otro reparto no es el mismo pago: la rechaza el saldo, no el candado.
 await assert.rejects(pagar(db,x([{factura_id:h,monto:40},{factura_id:i,monto:60}])),e=>!/hace .* min/.test(e.message));
});
probar('aplica por partes, no excede el saldo ni la factura y quitar lo devuelve',async db=>{
 const id=await pagar(db),f=await fac(db,600),g=await fac(db,900);
 await assert.rejects(aplicar(db,'pago',id,f,600.01),/debe \$600\.00/);
 const a=await aplicar(db,'pago',id,f,600);
 assert.deepEqual(await estado(db,f),{e:'pagada',s:'0.00'});
 await assert.rejects(aplicar(db,'pago',id,g,500),/solo tiene \$400\.00/);
 await aplicar(db,'pago',id,g,400);assert.deepEqual(await estado(db,g),{e:'parcial',s:'500.00'});
 await assert.rejects(uno(db,'select quitar_saldo_aplicado($1,$2)',[a,'x']),/motivo/i);
 await uno(db,'select quitar_saldo_aplicado($1,$2)',[a,'Factura equivocada']);
 assert.deepEqual(await estado(db,f),{e:'por_pagar',s:'600.00'});assert.equal((await saldo(db,id)).disponible,'600.00');
 await assert.rejects(uno(db,'select quitar_saldo_aplicado($1,$2)',[a,'Otra vez']),/ya se quitó/);
});
probar('aplicar: reenvío, otra razón social, otro proveedor, fecha y factura sin revisar',async db=>{
 const id=await pagar(db),f=await fac(db,300),sol=crypto.randomUUID();
 const a=await aplicar(db,'pago',id,f,100,{sol});assert.equal(await aplicar(db,'pago',id,f,100,{sol}),a);
 assert.equal((await saldo(db,id)).aplicado,'100.00');
 await assert.rejects(aplicar(db,'pago',id,f,50,{sol}),/otros datos/);
 await assert.rejects(aplicar(db,'pago',id,await fac(db,300,{rfc:E2}),10),/razón social/);
 await assert.rejects(aplicar(db,'pago',id,await fac(db,300,{prov:P2}),10),/proveedor/);
 await assert.rejects(aplicar(db,'pago',id,f,10,{fecha:'2026-12-10'}),/fecha/i);
 await assert.rejects(aplicar(db,'pago',id,f,10,{fecha:'2999-01-01'}),/fecha/i);
 await db.query(`insert into reservas_boveda(sucursal_id,factura_id,monto,motivo,fecha_pago) values($1,$2,10,'Reserva','2026-12-12')`,[S,f]);
 await assert.rejects(aplicar(db,'pago',id,f,10),/reserva/);
 // Factura que no cuadra con su orden: primero se revisa.
 const g=await fac(db,300);
 await db.exec("create or replace function cotejo_factura(p_id uuid) returns text language sql stable as $$select 'diferencia'$$");
 await assert.rejects(aplicar(db,'pago',id,g,10),/revisada/);
 await db.query('update facturas set revisada=true where id=$1',[g]);
 await aplicar(db,'pago',id,g,10);assert.equal((await estado(db,g)).s,'290.00');
});
probar('anular el pago devuelve a por pagar todas las facturas que cubrió',async db=>{
 const f=await fac(db,900),g=await fac(db,100),id=await pagar(db,{a_favor:100,aplicaciones:[{factura_id:f,monto:900}]});
 await aplicar(db,'pago',id,g,100);assert.equal((await estado(db,g)).e,'pagada');
 await uno(db,'select anular_pago($1,$2)',[id,'Se registró dos veces']);
 assert.equal((await estado(db,f)).e,'por_pagar');assert.equal((await estado(db,g)).e,'por_pagar');
 assert.equal(await saldo(db,id),undefined);
 assert.match((await uno(db,'select motivo_quitar m from saldo_aplicaciones')).m,/Pago anulado: Se registró/);
 // Candados en el orden de sustituir_factura_manual: facturas y después sus aplicaciones.
 const src=(await uno(db,`select prosrc s from pg_proc where oid='anular_pago'::regproc`)).s;
 const donde=['from pagos where id=p_id for update','from banca_conciliacion_documentos','order by id for update','update saldo_aplicaciones','actualizar_estado_factura'].map(x=>src.indexOf(x));
 assert.ok(donde.every((x,i)=>x>=0&&(!i||x>donde[i-1])),JSON.stringify(donde));
});
probar('saldo reconocido: no crea pago, se aplica, y no se anula mientras esté aplicado',async db=>{
 const id=await recon(db),f=await fac(db,404.91,{metodo:'PPD'});
 assert.equal((await uno(db,'select count(*)::int n from pagos')).n,1);
 const a=await aplicar(db,'reconocido',id,f,400);
 assert.equal((await uno(db,'select falta_complemento($1) x',[f])).x,true);
 await assert.rejects(uno(db,'select anular_saldo_reconocido($1,$2)',[id,'Error de captura']),/quita/i);
 await uno(db,'select quitar_saldo_aplicado($1,$2)',[a,'Error de captura']);
 await uno(db,'select anular_saldo_reconocido($1,$2)',[id,'Error de captura']);
 assert.equal(await saldo(db,id),undefined);
});
probar('saldo reconocido: documento obligatorio y referencia sin repetir',async db=>{
 await assert.rejects(recon(db,{documento:''}),/documento/);
 await recon(db,{referencia:'NC-UNICA'});await assert.rejects(recon(db,{referencia:' nc-unica '}),/ya está registrada/);
});
probar('la factura con saldo aplicado no se cancela y su CFDI hereda el saldo',async db=>{
 const id=await pagar(db),f=await fac(db,100);await aplicar(db,'pago',id,f,100);
 await assert.rejects(uno(db,'select cancelar_factura($1,$2)',[f,'Prueba']),/saldo aplicado/);
 const m=(await uno(db,`insert into facturas(origen,folio,tipo,fecha_emision,rfc_emisor,nombre_emisor,regimen_emisor,rfc_receptor,subtotal,total,proveedor_id,vence_el,cuenta_pl) values('manual','G-1','ingreso','2026-12-01','R','N','601','${E}',80,80,'${P}','2026-12-10','renta') returning id`)).id;
 const a=await aplicar(db,'pago',id,m,80),cfdi=await fac(db,80);
 await uno(db,'select sustituir_factura_manual($1,$2)',[cfdi,m]);
 assert.equal((await uno(db,'select factura_id from saldo_aplicaciones where id=$1',[a])).factura_id,cfdi);
 assert.equal((await estado(db,cfdi)).e,'pagada');
});
probar('inversiones: el saldo aplicado cuenta como pagado',async db=>{
 const id=await pagar(db),f=await fac(db,116),pr=crypto.randomUUID();await db.query('update facturas set subtotal=100,iva=16 where id=$1',[f]);
 await db.query(`insert into capex_asignaciones(factura_id,proyecto_id,categoria,monto) values($1,$2,'obra_civil',100)`,[f,pr]);
 await aplicar(db,'pago',id,f,58);
 assert.deepEqual(await uno(db,'select pagado,pagado_con_iva from capex_resumen where proyecto_id=$1',[pr]),{pagado:'50.00',pagado_con_iva:'58.00'});
});
probar('no se corrige la sucursal de una orden cuya factura tiene saldo aplicado',async db=>{
 const id=await pagar(db),f=await fac(db,100),o=(await uno(db,`insert into ordenes_compra(folio,proveedor_id,rfc_receptor,estado) values('OC-X',$1,$2,'confirmada') returning id`,[P,E])).id;
 await db.exec('create table orden_renglones(id uuid,orden_id uuid);create table recepciones_dodo(orden_renglon_id uuid);create table recepciones_app(id uuid,orden_renglon_id uuid,conciliada_en timestamptz)');
 await aplicar(db,'pago',id,f,50);await db.query('insert into factura_ordenes values($1,$2)',[f,o]);
 await assert.rejects(uno(db,'select corregir_sucursal_orden($1,$2,null,$3,$4)',[crypto.randomUUID(),o,S,'Sucursal equivocada']),/saldo a favor aplicado/);
});
probar('permisos: corporativo consulta y no escribe; nadie escribe directo',async db=>{
 const id=await pagar(db),f=await fac(db,100),a=await aplicar(db,'pago',id,await fac(db,100),10),r=await recon(db);await ser(db,C);
 await assert.rejects(pagar(db),/Corporativo/);await assert.rejects(recon(db),/Corporativo/);
 await assert.rejects(aplicar(db,'pago',id,f,10),/Corporativo/);
 await assert.rejects(uno(db,'select quitar_saldo_aplicado($1,$2)',[a,'Sin permiso']),/Corporativo/);
 await assert.rejects(uno(db,'select anular_saldo_reconocido($1,$2)',[r,'Sin permiso']),/Corporativo/);
 await db.exec('set role authenticated');
 assert.equal((await saldo(db,id)).disponible,'990.00');
 await assert.rejects(db.exec('delete from saldo_aplicaciones'),/permission denied/);
 for(const f of ['registrar_pago_favor(uuid,date,numeric,text,text,text,text,jsonb,text,numeric)','validar_orden_anticipo(uuid,uuid,text)'])
  assert.equal((await uno(db,`select has_function_privilege('authenticated','public.${f}','execute') x`)).x,false);
});

const cat=async(db,m,d)=>(await uno(db,'select categorizar_banca($1,$2,$3) id',[crypto.randomUUID(),[m],JSON.stringify(d)])).id;
const buscar=async(db,f={},p=1)=>(await uno(db,'select buscar_pagos($1,$2) r',[JSON.stringify(f),p])).r;
probar('Banca: anticipo crea el pago emparejado y Deshacer libera las facturas',async db=>{
 await db.query(`update proveedores set cuenta_pl='renta' where id=$1`,[P]);
 const m=await mov(db,500);
 await assert.rejects(cat(db,m,{categoria:'anticipo',proveedor:P,motivo_anticipo:'x'}),/motivo/i);
 const k=await cat(db,m,{categoria:'anticipo',proveedor:P,motivo_anticipo:'Anticipo de obra'});
 const c=await uno(db,'select tipo,concepto,pago_creado_id p,factura_creada_id f from banca_conciliaciones where id=$1',[k]);
 assert.deepEqual([c.tipo,c.concepto,c.f],['anticipo','renta',null]);assert.equal((await saldo(db,c.p)).disponible,'500.00');
 const f=await fac(db,500);await aplicar(db,'pago',c.p,f,500,{fecha:'2026-12-15'});
 await uno(db,'select anular_conciliacion($1,$2)',[k,'Era otro proveedor']);
 assert.equal((await estado(db,f)).e,'por_pagar');
});
probar('Banca: un cargo mayor que la factura deja la diferencia solo si se pide',async db=>{
 const f=await fac(db,950),m=await mov(db,1000),d={categoria:'pago_factura',proveedor:P,aplicaciones:[{factura_id:f,monto:950}]};
 await assert.rejects(cat(db,m,d),/no suma/);
 const k=await cat(db,m,{...d,a_favor:50}),p=(await uno(db,'select pago_creado_id p from banca_conciliaciones where id=$1',[k])).p;
 assert.equal((await saldo(db,p)).disponible,'50.00');assert.equal((await estado(db,f)).e,'pagada');
});
probar('buscar_pagos: texto literal, monto, folio y filtros',async db=>{
 await db.query(`update proveedores set razon_social='QUESERÍA 100%_"A"' where id=$1`,[P]);
 const f=await fac(db,1250.5);await db.query(`update facturas set serie='F',folio='778' where id=$1`,[f]);
 const id=await pagar(db,{monto:1300,a_favor:49.5,aplicaciones:[{factura_id:f,monto:1250.5}],referencia:'RASTREO-9'});
 for(const q of ['queseria 100%_"a"','rastreo-9','f778','$1,300.00','1300'])assert.deepEqual((await buscar(db,{q})).filas.map(x=>x.id),[id],q);
 for(const q of ['%%%','___','130'])assert.equal((await buscar(db,{q})).total,0,q);
 const x=(await buscar(db,{estado:'saldo'})).filas[0];
 assert.equal(x.disponible,49.5);assert.equal(x.facturas[0].folio,'778');assert.equal(x.emparejado,null);
 assert.equal((await buscar(db,{desde:'2026-12-12'})).total,0);assert.equal((await buscar(db,{empresa:E2})).total,0);
});
probar('buscar_pagos: el total del filtro excluye anulados y la página fuera de rango se corrige',async db=>{
 const a=await pagar(db),b=await pagar(db,{monto:10,a_favor:10});await uno(db,'select anular_pago($1,$2)',[b,'Prueba de anular']);
 const r=await buscar(db,{},99);
 assert.deepEqual([r.total,r.suma,r.pagina],[3,1050,1]);assert.equal(r.filas.find(x=>x.id===b).anulado,true);assert.ok(r.filas.some(x=>x.id===a));
 assert.deepEqual((await buscar(db,{estado:'anulados'})).filas.map(x=>x.id),[b]);
});
probar('buscar_pagos: sin emparejar solo cuenta desde que hay movimientos de esa cuenta',async db=>{
 await mov(db,1,{fecha:'2026-12-05'});const id=await pagar(db);
 assert.deepEqual((await buscar(db,{estado:'sin_emparejar'})).filas.map(x=>x.id),[id]);
});
probar('buscar_pagos: el folio aplicado después se encuentra, con o sin acentos',async db=>{
 const id=await pagar(db),f=await fac(db,100);await db.query(`update facturas set serie='Ñ',folio='901' where id=$1`,[f]);
 assert.equal((await buscar(db,{q:'n901'})).total,0);
 const a=await aplicar(db,'pago',id,f,100);
 for(const q of ['n901','Ñ901'])assert.deepEqual((await buscar(db,{q})).filas.map(x=>x.id),[id],q);
 await uno(db,'select quitar_saldo_aplicado($1,$2)',[a,'Factura equivocada']);
 assert.equal((await buscar(db,{q:'n901'})).total,0);
});
probar('buscar_pagos: el folio se busca desde las aplicaciones del pago, sin recorrer todas las facturas por cada uno',async db=>{
 const N=600;
 await db.exec(`insert into facturas(uuid,xml_ruta,tipo,fecha_emision,rfc_emisor,nombre_emisor,regimen_emisor,rfc_receptor,subtotal,total,proveedor_id,vence_el,folio)
  select 'vol-'||i,'x','ingreso','2026-12-01','R','N','601','${E}',1,1,'${P}','2026-12-10','V'||i from generate_series(1,${N}) i;
  insert into pagos(proveedor_id,fecha,monto,forma,referencia) select '${P}','2026-12-11',1,'transferencia','vol-'||i from generate_series(1,${N}) i;
  insert into pago_aplicaciones(pago_id,factura_id,monto) select p.id,f.id,1 from pagos p join facturas f on f.uuid=p.referencia;
  analyze;`);
 // Se cuentan las filas de facturas leídas, no el tiempo: la forma cuadrática lee cerca de N×N.
 await db.exec('begin;set local role authenticated');
 const leidas=async()=>(await uno(db,`select (seq_tup_read+coalesce(idx_tup_fetch,0))::int n from pg_stat_xact_user_tables where relname='facturas'`)).n;
 // La cuenta trae lo leído al preparar los datos: solo vale la diferencia.
 const antes=await leidas();
 assert.equal((await buscar(db,{q:'sin coincidencias'})).total,0);
 const total=await leidas()-antes;
 await db.exec('rollback');
 assert.ok(total>0&&total<=N*3,'filas de facturas leídas: '+total);
});
probar('buscar_pagos: sin emparejar excluye lo anterior al primer movimiento y lo ya emparejado',async db=>{
 await mov(db,1,{fecha:'2026-12-05'});
 const antes=await pagar(db,{fecha:'2026-12-04'}),suelto=await pagar(db,{monto:10,a_favor:10});
 const k=await cat(db,await mov(db,500),{categoria:'anticipo',proveedor:P,motivo_anticipo:'Anticipo de obra'});
 const ligado=(await uno(db,'select pago_creado_id p from banca_conciliaciones where id=$1',[k])).p;
 assert.deepEqual((await buscar(db,{estado:'sin_emparejar'})).filas.map(x=>x.id),[suelto]);
 const por=Object.fromEntries((await buscar(db)).filas.map(x=>[x.id,x.emparejado]));
 assert.deepEqual([por[antes],por[suelto],por[ligado]],[null,false,true]);
});
probar('buscar_pagos: con más de 50 filas pagina en orden y sin repetir',async db=>{
 await db.exec(`insert into pagos(proveedor_id,fecha,monto,forma) select '${P}',date '2026-10-01'+i,1,'transferencia' from generate_series(1,54) i`);
 const uno_=await buscar(db),dos=await buscar(db,{},2),todas=[...uno_.filas,...dos.filas];
 assert.deepEqual([uno_.total,uno_.filas.length,dos.pagina,dos.filas.length,dos.suma],[55,50,2,5,104]);
 assert.equal(new Set(todas.map(x=>x.id)).size,55);
 const fechas=todas.map(x=>x.fecha);assert.deepEqual(fechas,[...fechas].sort().reverse());
});
probar('buscar_pagos: corporativo consulta con los permisos de la app',async db=>{
 const f=await fac(db,100),id=await pagar(db,{a_favor:900,aplicaciones:[{factura_id:f,monto:100}]});await mov(db,1,{fecha:'2026-12-05'});
 await ser(db,C);await db.exec('set role authenticated');
 const r=await buscar(db,{proveedor:P});
 assert.deepEqual(r.filas.map(x=>[x.id,x.disponible,x.emparejado,x.facturas.length]),[[id,900,false,1]]);
 assert.equal((await buscar(db,{estado:'saldo'})).total,1);assert.equal((await buscar(db,{estado:'sin_emparejar'})).total,1);
});
probar('Banca: el anticipo guarda su orden y rechaza la de otra razón social',async db=>{
 const o=async(rfc)=>(await uno(db,`insert into ordenes_compra(folio,proveedor_id,rfc_receptor,estado) values($1,$2,$3,'confirmada') returning id`,['OC-'+(++n),P,rfc])).id;
 const m=await mov(db,500),d={categoria:'anticipo',proveedor:P,motivo_anticipo:'Anticipo de obra'};
 await assert.rejects(cat(db,m,{...d,orden:await o(E2)}),/orden debe estar/);
 const buena=await o(E),k=await cat(db,m,{...d,orden:buena});
 assert.equal((await uno(db,'select p.orden_id from banca_conciliaciones z join pagos p on p.id=z.pago_creado_id where z.id=$1',[k])).orden_id,buena);
});

const PRUEBA=()=>load('supabase/pruebas/'+NUEVA);
// El bloque siempre termina en error para revertirse: su mensaje es el resultado.
const correr=db=>db.exec(PRUEBA()).then(()=>'sin error',e=>e.message);
const conteos=db=>uno(db,`select ${['pagos','pago_aplicaciones','proveedor_saldos','saldo_aplicaciones','proveedores','facturas','factura_conceptos','banca_cuentas','banca_importaciones','banca_movimientos','banca_conciliaciones'].map(t=>`(select count(*)::int from ${t}) ${t}`).join(',')}`);
probar('la prueba SQL de Sebastián termina en PRUEBAS OK y no deja datos',async db=>{
 const antes=await conteos(db);
 assert.match(await correr(db),/^PRUEBAS OK/);
 assert.deepEqual(await conteos(db),antes);
});
test('saldo a favor: la prueba SQL sin la migración lo dice',async()=>{
 const db=await construir();try{assert.match(await correr(db),/falta la migración/)}finally{await db.close()}
});
