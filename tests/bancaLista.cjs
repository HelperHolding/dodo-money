/** Lecturas de la cuenta bancaria con un Supabase simulado: páginas que ya no existen, grupos, exactas y datos del panel. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const cache=new Map();
function load(file){if(cache.has(file))return cache.get(file).exports;const mod={exports:{}};cache.set(file,mod);
 const codigo=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const req=id=>{if(!id.startsWith('@/')&&!id.startsWith('.'))return require(id);const d=id.startsWith('@/')?path.resolve(id.slice(2)):path.resolve(path.dirname(file),id);return load(path.extname(d)?d:d+'.ts')};
 new Function('require','module','exports',codigo)(req,mod,mod.exports);return mod.exports}
const {leerLista,leerPanel}=load(path.resolve('app/banca/cuentas/[id]/datos.ts')),{leerConciliacion}=load(path.resolve('app/banca/sugerencias.ts')),{leerFiltros}=load(path.resolve('lib/banca/lista.ts')),{pendientesPorCuenta}=load(path.resolve('app/banca/datos.ts'));

/** Imita a PostgREST: filtros, orden, tope de 1000 renglones y 416 (PGRST103) si la página pedida ya no existe y hay conteo. */
function simular(tablas,{sin416=false,fallaEn,sinConteo=false}={}){
 const consultas=[],ver=(x,ruta)=>ruta.split('.').reduce((o,k)=>Array.isArray(o)?o[0]?.[k]:o?.[k],x),cmp=(a,b)=>a<b?-1:a>b?1:0;
 const from=tabla=>{let filas=[...(tablas[tabla]??[])],conteo=false,rango=null,uno=0;const orden=[],q={tabla,ors:[]};consultas.push(q);
  const filtro=f=>(...a)=>{filas=filas.filter(x=>f(ver(x,a[0]),a[1]));return b};
  const correr=()=>{if(fallaEn===tabla)return {data:null,count:null,error:{code:'42501',message:'permiso'}};
   filas.sort((a,z)=>{for(const [k,asc] of orden){const r=cmp(ver(a,k),ver(z,k));if(r)return asc?r:-r}return 0});
   const total=filas.length,[i,j]=rango??[0,999];q.rango=rango;
   if(conteo&&!sin416&&i>0&&i>=total)return {data:null,count:null,error:{code:'PGRST103',message:'Requested range not satisfiable'}};
   const data=filas.slice(i,Math.min(j+1,i+1000));
   return {data:uno?data[0]??null:data,count:conteo&&!sinConteo?total:null,error:null}};
  const b={select:(cols,o)=>{q.cols=cols;conteo=o?.count==='exact';return b},eq:filtro((v,x)=>v===x),gt:filtro((v,x)=>v>x),gte:filtro((v,x)=>v>=x),lte:filtro((v,x)=>v<=x),in:filtro((v,x)=>x.includes(v)),is:filtro((v,x)=>(v??null)===x),
   or:t=>{q.ors.push(t);const p=t.match(/ilike\."%(.*?)%"/)[1].toLowerCase();filas=filas.filter(x=>`${x.descripcion} ${x.referencia}`.toLowerCase().includes(p));return b},
   order:(k,o)=>{orden.push([k,o?.ascending!==false]);return b},range:(i,j)=>{rango=[i,j];return b},limit:n=>{rango=[0,n-1];return b},returns:()=>b,
   single:()=>{uno=1;return b},maybeSingle:()=>{uno=1;return b},then:(ok,mal)=>Promise.resolve().then(correr).then(ok,mal)};
  return b};
 return {db:{from},consultas};
}
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`,CTA={id:id(900),rfc:'AAA010101AA1'},CLABE='012345678901234567';
const mov=(n,x={})=>({id:id(n),cuenta_id:CTA.id,fecha:'2026-12-15',fila_origen:n,descripcion:`Movimiento ${n}`,referencia:'',cargo:10,abono:0,...x});
const muchos=n=>Array.from({length:n},(_,i)=>mov(i+1));
const base=(movs,x={})=>({banca_movimientos:movs,banca_por_conciliar:movs,...x});
const pago=(n,x={})=>({id:id(n),fecha:'2026-12-15',monto:10,forma:'transferencia',rfc_pagador:CTA.rfc,proveedores:{razon_social:'QUESOS',nombre_comercial:null,clabe:CLABE},pago_aplicaciones:[],...x});
const pantalla=(tablas,q={},o)=>{const s=simular(tablas,o);return leerLista(s.db,CTA,leerFiltros(q)).then(r=>({...r,consultas:s.consultas}))};

test('lista: si la última página se vació, muestra la última que existe (416 o respuesta vacía)',async()=>{
 for(const sin416 of [false,true]){const r=await pantalla(base(muchos(100)),{pagina:'3'},{sin416});
  assert.deepEqual([r.pagina,r.total,r.filas.length,r.filas[0].id,r.filas.at(-1).id],[2,100,50,id(50),id(1)])}
});
test('lista: una página muy lejana con una sola página de movimientos regresa a la primera',async()=>{
 const r=await pantalla(base(muchos(3)),{pagina:'9'});assert.deepEqual([r.pagina,r.total,r.filas.length],[1,3,3]);
});
test('lista: sin movimientos no falla ni ofrece confirmar',async()=>{
 const r=await pantalla(base([]),{pagina:'2'});assert.deepEqual([r.pagina,r.total,r.filas,r.exactas,r.rango],[1,0,[],0,null]);
});
test('lista: un error que no es de página se avisa, no se muestra vacío',async()=>{
 await assert.rejects(pantalla(base(muchos(1)),{pagina:'2'},{fallaEn:'banca_por_conciliar'}),/No se pudo consultar los movimientos/);
});
test('lista: comisión e IVA salen en un renglón aunque queden en páginas distintas',async()=>{
 const com=mov(1,{fila_origen:1,descripcion:'*Com. por SPEI',cargo:10}),iva=mov(2,{fila_origen:2,descripcion:'*IVA de Com. por SPEI',cargo:1.6});
 const movs=[com,iva,...Array.from({length:49},(_,i)=>mov(i+3))];
 for(const pagina of ['1','2']){const r=await pantalla(base(movs),{pagina}),x=r.filas.find(f=>f.movimientos.length===2);
  assert.deepEqual([x.id,x.descripcion,x.importe,x.estado],[com.id,com.descripcion,-11.6,'Reconocido'],pagina)}
});
test('lista: las exactas son las mismas que se confirman con el rango visible',async()=>{
 const spei=(n,fecha)=>mov(n,{fecha,descripcion:`SPEI. BANCO. ${CLABE}. Quesos ${n}`,cargo:n});
 const movs=[spei(1,'2026-12-10'),spei(2,'2026-12-12'),mov(3,{fecha:'2026-12-14'}),spei(4,'2026-12-20')];
 const tablas=base(movs,{pagos:[pago(11,{fecha:'2026-12-10',monto:1}),pago(12,{fecha:'2026-12-12',monto:2}),pago(14,{fecha:'2026-12-20',monto:4})]});
 const r=await pantalla(tablas,{hasta:'2026-12-15'});
 assert.deepEqual(r.rango,{desde:'2026-12-10',hasta:'2026-12-14'});assert.equal(r.exactas,2);
 const {sugerencias}=await leerConciliacion(simular(tablas).db,CTA,r.rango.desde,r.rango.hasta);
 assert.equal(sugerencias.filter(s=>s.exacta).length,r.exactas);
});
test('lista: distingue emparejado de categorizado y solo calcula sugerencias para lo libre',async()=>{
 const movs=[mov(1),mov(2)],liga=(m,tipo)=>({activa:true,movimiento_id:m.id,conciliacion_id:id(50),banca_conciliaciones:{tipo},banca_movimientos:m});
 const ligas=[liga(movs[0],'pago_proveedor'),liga(movs[1],'gasto')];
 const r=await pantalla({banca_movimientos:movs.map((m,i)=>({...m,banca_conciliacion_movimientos:[ligas[i]]})),banca_conciliacion_movimientos:ligas},{pestana:'categorizados'});
 assert.deepEqual(r.filas.map(f=>f.estado),['Categorizado','Emparejado']);assert.deepEqual([r.exactas,r.rango],[0,null]);
});
test('sugerencias: no ofrece pagos de otra razón social; los que no la tienen sí',async()=>{
 const d=await leerConciliacion(simular(base([mov(1)],{pagos:[pago(11),pago(12,{rfc_pagador:null}),pago(13,{rfc_pagador:'BBB010101BB1'})]})).db,CTA,'2026-12-15','2026-12-15');
 assert.deepEqual(d.pagos.map(p=>p.id),[id(11),id(12)]);
});
test('sugerencias: el concepto de un pago sale de la cuenta de su renglón, no solo del encabezado',async()=>{
 const aplicaciones=[{factura_id:id(20),monto:10,facturas:{cuenta_pl:null,factura_conceptos:[{id:1,importe:1000,cuenta_pl:'renta'}]}}];
 const s=simular(base([mov(1,{descripcion:`SPEI. BANCO. ${CLABE}. Quesos`})],{pagos:[pago(11,{pago_aplicaciones:aplicaciones})]})),d=await leerConciliacion(s.db,CTA,'2026-12-15','2026-12-15');
 assert.equal(d.sugerencias[0].concepto,'renta');assert.match(s.consultas.find(c=>c.tabla==='pagos').cols,/factura_id.*factura_conceptos\(id,importe,cuenta_pl\)/);
});
test('sugerencias: una venta, un pago o un lote ya emparejados no se ofrecen, sin leer las conciliaciones',async()=>{
 const dep=mov(1,{descripcion:'NET PAY',cargo:0,abono:100}),spei=mov(2,{descripcion:`SPEI. BANCO. ${CLABE}. Quesos`}),usado=x=>({activa:true,ventas_dia_id:null,pago_id:null,lote:null,...x});
 const venta=n=>({id:id(n),sucursal_id:id(802),fecha:'2026-12-14',tarjeta:100}),lotes=[{id:id(650),rfc:CTA.rfc,reporte:{movimientos:[{lote:'L1',neto:50},{lote:'L2',neto:60}]}}];
 const leer=async banca_conciliacion_documentos=>{const s=simular(base([dep,spei],{razon_social_sucursales:[{rfc:CTA.rfc,sucursal_id:id(802)}],ventas_dia:[venta(600)],pagos:[pago(11)],rappi_fin_importaciones:lotes,banca_conciliacion_documentos}));
  const d=await leerConciliacion(s.db,CTA,'2026-12-15','2026-12-15');return {...d,tablas:s.consultas.map(c=>c.tabla)}};
 const antes=await leer([]);assert.deepEqual(antes.sugerencias.flatMap(s=>s.documentos.map(x=>x.id)).sort(),[id(11),id(600)]);assert.equal(antes.lotes.length,2);
 const d=await leer([usado({ventas_dia_id:id(600)}),usado({pago_id:id(11)}),usado({lote:'L1'})]);
 assert.deepEqual([d.ventas,d.pagos,d.lotes.map(l=>l.lote)],[[],[],['L2']]);assert.ok(!d.sugerencias.some(s=>s.documentos.length));
 assert.equal((await leer([usado({pago_id:id(11),activa:false})])).pagos.length,1);
 for(const t of ['banca_conciliaciones','banca_conciliacion_movimientos'])assert.ok(!d.tablas.includes(t),t);
});

const S1={id:id(801),nombre:'Centro'},S2={id:id(802),nombre:'Zapopan'};
const razon=(x={})=>({rfc:CTA.rfc,razon_social:'EMPRESA',principal:false,activa:true,razon_social_sucursales:[{sucursal_id:S2.id,sucursales:{nombre:'Zapopan'}}],...x});
const panel=(tablas,movId=id(1),o)=>leerPanel(simular({banca_cuentas:[{id:CTA.id,proveedor_banco_id:null}],sucursales:[S2,S1],razones_sociales:[razon()],...tablas},o).db,CTA,movId);
test('panel: la principal admite todas las sucursales y Oficina; otra empresa, solo las suyas',async()=>{
 const p=await panel(base([mov(1)],{razones_sociales:[razon({principal:true,razon_social_sucursales:[]})]}));assert.deepEqual([p.sucursales,p.admiteOficina],[[S1,S2],true]);
 const o=await panel(base([mov(1)]));assert.deepEqual([o.sucursales,o.admiteOficina],[[S2],false]);
 const i=await panel(base([mov(1)],{razones_sociales:[razon({principal:true,activa:false})]}));assert.deepEqual([i.sucursales,i.admiteOficina],[[],false]);
});
test('panel: facturas pendientes y proveedores llegan completos aunque pasen de 1000',async()=>{
 const facturas_saldo=Array.from({length:1205},(_,i)=>({id:id(5000+i),proveedor_id:id(700),tipo:'ingreso',rfc_receptor:CTA.rfc,estado:'por_pagar',saldo:5,vence_el:'2026-12-20'}));
 const proveedores=Array.from({length:1001},(_,i)=>({id:id(7000+i),razon_social:'P',nombre_comercial:null,clabe:null}));
 const p=await panel(base([mov(1)],{facturas_saldo,proveedores}));
 assert.deepEqual([new Set(p.facturas.map(f=>f.id)).size,new Set(p.proveedores.map(f=>f.id)).size],[1205,1001]);
});
test('panel: al abrir la comisión de un depósito, los documentos posibles son los del depósito',async()=>{
 const dep=mov(1,{descripcion:'NET PAY',cargo:0,abono:100}),com=mov(2,{descripcion:'DOMI: COM VTAS',cargo:3});
 const p=await panel(base([dep,com],{razon_social_sucursales:[{rfc:CTA.rfc,sucursal_id:S2.id}],ventas_dia:[{id:id(600),sucursal_id:S2.id,fecha:'2026-12-14',tarjeta:100}]}),com.id);
 assert.deepEqual([p.elegido,p.movimientos.map(m=>m.id),p.candidatos.map(c=>c.clave)],[com.id,[dep.id,com.id],[`venta_dia:${id(600)}`]]);
 assert.equal(p.sugerencia.documentos[0].id,id(600));
});
test('panel: movimiento de otra cuenta o inexistente no se abre',async()=>{
 assert.equal(await panel(base([mov(1,{cuenta_id:id(901)})])),null);assert.equal(await panel(base([]),id(77)),null);
});
test('panel: lo ya registrado muestra todos sus movimientos en orden',async()=>{
 const movs=[mov(2),mov(1)],banca_conciliacion_movimientos=movs.map(m=>({activa:true,movimiento_id:m.id,conciliacion_id:id(50),banca_movimientos:m}));
 const p=await panel({banca_movimientos:movs,banca_conciliacion_movimientos,banca_conciliaciones:[{id:id(50),tipo:'comision_bancaria',banca_conciliacion_documentos:[]}]});
 assert.equal(p.tipo,'hecho');assert.deepEqual(p.movimientos.map(m=>m.id),[id(1),id(2)]);assert.equal(p.conciliacion.id,id(50));
});
test('conteo nulo sin error (404 vacío): se avisa, no se muestra como cero',async()=>{
 const tablas=base([mov(1),mov(2)]);assert.deepEqual([...await pendientesPorCuenta(simular(tablas).db,[CTA.id,id(901)])],[[CTA.id,2],[id(901),0]]);
 await assert.rejects(pendientesPorCuenta(simular(tablas,{sinConteo:true}).db,[CTA.id]),/No se pudo consultar los movimientos sin categorizar/);
 for(const pagina of ['1','2'])await assert.rejects(pantalla(tablas,{pagina},{sinConteo:true,sin416:true}),/No se pudo consultar los movimientos/);
});
test('panel: las ventas del mismo día dicen de qué sucursal son',async()=>{
 const p=await panel(base([mov(1,{descripcion:'DEPOSITO',cargo:0,abono:5})],{razon_social_sucursales:[S1,S2].map(s=>({rfc:CTA.rfc,sucursal_id:s.id})),ventas_dia:[S1,S2].map((s,i)=>({id:id(600+i),sucursal_id:s.id,fecha:'2026-12-14',tarjeta:100}))}));
 assert.deepEqual(p.candidatos.map(c=>c.texto),['Venta con tarjeta · Centro','Venta con tarjeta · Zapopan']);
});
test('panel: propone el proveedor de la CLABE, recuerda el del banco y dice cuáles están activos',async()=>{
 const p=await panel(base([mov(1,{descripcion:`SPEI. BANCO. ${CLABE}. Quesos`})],{banca_cuentas:[{id:CTA.id,proveedor_banco_id:id(702)}],
  proveedores:[{id:id(701),razon_social:'QUESOS SA',nombre_comercial:'Quesos',clabe:CLABE,activo:true},{id:id(702),razon_social:'BANCO',nombre_comercial:null,clabe:null,activo:false}]}));
 assert.deepEqual([p.proveedorSugerido,p.proveedorBanco],[id(701),id(702)]);
 assert.deepEqual(p.proveedores,[{id:id(702),nombre:'BANCO',activo:false},{id:id(701),nombre:'Quesos',activo:true}]);
});
test('panel: si falla la lectura de cualquier tabla se avisa, no se abre incompleto',async()=>{
 const libre=base([mov(1)],{pagos:[pago(11)],razon_social_sucursales:[{rfc:CTA.rfc,sucursal_id:S2.id}],ventas_dia:[{id:id(600),sucursal_id:S2.id,fecha:'2026-12-14',tarjeta:100}]});
 assert.equal((await panel(libre)).tipo,'libre');
 for(const fallaEn of ['banca_movimientos','banca_conciliacion_movimientos','banca_por_conciliar','razon_social_sucursales','rappi_fin_importaciones','pagos','ventas_dia','banca_conciliacion_documentos','proveedores','facturas_saldo','sucursales','razones_sociales','banca_cuentas'])
  await assert.rejects(panel(libre,id(1),{fallaEn}),/No se pud/,fallaEn);
 const hecho={banca_movimientos:[mov(1)],banca_conciliacion_movimientos:[{activa:true,movimiento_id:id(1),conciliacion_id:id(50),banca_movimientos:mov(1)}]};
 await assert.rejects(panel(hecho,id(1),{fallaEn:'banca_conciliaciones'}),/No se pudo consultar lo registrado/);
});
test('panel: las órdenes para un anticipo son las confirmadas o cerradas de la razón social, la más reciente primero',async()=>{
 const oc=(n,x={})=>({id:id(n),folio:`OC-${n}`,proveedor_id:id(700),rfc_receptor:CTA.rfc,estado:'confirmada',creado_en:`2026-12-${n}`,...x});
 const ordenes_compra=[oc(11),oc(13,{estado:'cerrada'}),oc(14,{estado:'borrador'}),oc(15,{rfc_receptor:'BBB010101BB1'}),oc(12)];
 const p=await panel(base([mov(1)],{ordenes_compra}));assert.deepEqual(p.ordenes.map(o=>o.folio),['OC-13','OC-12','OC-11']);
 const sin=await panel(base([mov(1)],{ordenes_compra}),id(1),{fallaEn:'ordenes_compra'});assert.deepEqual([sin.tipo,sin.ordenes],['libre',null]);
});
test('panel: lo registrado dice de qué facturas se liberaría saldo; si no se pudo leer, null',async()=>{
 const m=mov(1),ap=(n,folio,x={})=>({id:id(n),pago_id:id(60),monto:'5',quitada_en:null,factura:{id:id(n),serie:'F-',folio,uuid:null},...x}),directa=(n,folio,x={})=>({id:n,pago_id:id(60),factura:{id:id(n),serie:'F-',folio,uuid:null},...x});
 const tablas=pago_creado_id=>({banca_movimientos:[m],banca_conciliacion_movimientos:[{activa:true,movimiento_id:m.id,conciliacion_id:id(50),banca_movimientos:m}],banca_conciliaciones:[{id:id(50),tipo:'anticipo',pago_creado_id,banca_conciliacion_documentos:[]}],
  saldo_aplicaciones:[ap(1,'22'),ap(2,'22'),ap(3,'23',{quitada_en:'2026-12-16'}),ap(4,'24',{pago_id:id(61)}),ap(5,'25')],
  pago_aplicaciones:[directa(10,'10'),directa(11,'11'),directa(12,'12',{pago_id:id(61)})]});
 assert.deepEqual((await panel(tablas(id(60)))).liberadas,{pago:['F-10','F-11'],saldo:['F-22','F-25']});
 assert.deepEqual((await panel(tablas(null))).liberadas,{pago:[],saldo:[]});
 // El gasto creado se cancela, no recupera saldo; el CFDI que lo sustituyó sí.
 const gasto=tablas(id(60));gasto.banca_conciliaciones[0].factura_creada_id=id(10);assert.deepEqual((await panel(gasto)).liberadas.pago,['F-11']);
 const log=console.error;console.error=()=>{};
 try{for(const fallaEn of ['saldo_aplicaciones','pago_aplicaciones']){const p=await panel(tablas(id(60)),id(1),{fallaEn});assert.deepEqual([p.tipo,p.liberadas],['hecho',null],fallaEn);}}finally{console.error=log}
});

test('panel: lo disponible a favor se lee una vez, solo de la razón social de la cuenta; si falla, null y el panel abre',async()=>{
 const s=(n,prov,disponible,x={})=>({origen:'pago',id:id(n),proveedor_id:id(prov),rfc:CTA.rfc,fecha:'2026-12-01',original:disponible,aplicado:0,disponible,...x});
 const tablas=base([mov(1)],{banca_cuentas:[{id:CTA.id,proveedor_banco_id:null}],sucursales:[S2,S1],razones_sociales:[razon()],saldos_favor:[s(1,700,10.1),s(2,700,20.2),s(3,701,5),s(4,702,0),s(5,700,99,{rfc:'BBB010101BB1'})]});
 const m=simular(tablas),p=await leerPanel(m.db,CTA,id(1));
 assert.deepEqual(p.saldosFavor,{[id(700)]:30.3,[id(701)]:5});assert.equal(m.consultas.filter(c=>c.tabla==='saldos_favor').length,1);
 const log=console.error,vistos=[];console.error=(...a)=>vistos.push(a);
 try{const f=await panel(tablas,id(1),{fallaEn:'saldos_favor'});assert.deepEqual([f.tipo,f.saldosFavor],['libre',null]);assert.equal(vistos.length,1)}finally{console.error=log}
});
