/** Saldo a favor en pantalla: aplicar, quitar, registrar y anular; factura, pago y proveedor. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
function cargar(archivo,dobles={},cache=new Map()){
 if(cache.has(archivo))return cache.get(archivo).exports;
 const mod={exports:{}};cache.set(archivo,mod);
 const codigo=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const req=id=>{if(dobles[id])return dobles[id];if(id==='next/link')return {__esModule:true,default:p=>React.createElement('a',p)};
  if(id.startsWith('@/')||id.startsWith('.')){let d=id.startsWith('@/')?path.resolve(id.slice(2)):path.resolve(path.dirname(archivo),id);if(!path.extname(d))d+=fs.existsSync(d+'.tsx')?'.tsx':'.ts';return cargar(d,dobles,cache)}return require(id)};
 new Function('require','module','exports',codigo)(req,mod,mod.exports);return mod.exports;
}
const U=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
class Salto extends Error{constructor(a){super('NEXT_REDIRECT');this.a=a}}
const navegacion={redirect:a=>{throw new Salto(a)},notFound:()=>{throw new Salto('404')}};
/** Supabase mínimo: cada tabla responde lo que se le indique; en `consultas` queda qué se pidió y con qué filtros. */
const base=(tablas,mas={},consultas=[])=>({...mas,from:t=>{const r=tablas[t]??{data:[],error:null},pasos=[],b=new Proxy({},{get:(_,k)=>k==='then'?(ok,no)=>Promise.resolve(r).then(ok,no):(...a)=>{pasos.push([k,...a]);return b}});consultas.push({tabla:t,pasos});return b}});
const filtros=(consultas,tabla)=>consultas.filter(c=>c.tabla===tabla).map(c=>c.pasos.filter(([k])=>['eq','neq','gt','is','in'].includes(k)));
const bien=data=>({data,error:null}),mal={data:null,error:{message:'x',code:'42501'}};
const html=e=>renderToStaticMarkup(e).replaceAll('&amp;','&');
const sinAcciones={'./acciones':{aplicarSaldo(){},quitarSaldo(){},registrarReconocido(){},anularReconocido(){}}};

const saldo=(n,x={})=>({origen:'pago',id:U(n),proveedor_id:U(20),rfc:'AAA010101AAA',fecha:'2026-12-01',original:200,aplicado:0,disponible:200,orden_id:null,motivo:null,referencia:`REF-${n}`,anticipo:true,...x});
const S1=x=>saldo(1,x),S2=x=>saldo(2,x);
const aplicada=(n,x={})=>({id:U(100+n),monto:60,fecha:'2026-12-10',creado_en:'2026-12-10T18:00:00Z',quitada_en:null,motivo_quitar:null,pago_id:U(5),saldo_id:null,factura:{id:U(200+n),serie:null,folio:'22',uuid:null},creador:{nombre:'Ana'},quitador:null,...x});
/** La fila como la entrega `leerAplicaciones`, que ya trae los nombres sueltos. */
const hecha=(n,x)=>{const a=aplicada(n,x);return {...a,creador:a.creador?.nombre??null,quitador:a.quitador?.nombre??null}};
const PDF=()=>new File(['x'],'nc.pdf',{type:'application/pdf'});
const RECON={solicitud:U(1),proveedor:U(20),empresa:'AAA010101AAA',fecha:'2026-12-10',monto:'500',motivo:'Devolución de cajas',referencia:'NC-1',documento:PDF(),volver_a:`/compras/proveedores/${U(20)}`};

/** El bloque de la pestaña Pagos de la factura. */
function verFactura({saldo:debe=80,estado='por_pagar',tipo='ingreso',rol='admin',saldos=[],ordenes=[]}={}){
 const {SaldoEnFactura}=cargar('app/compras/saldos/AplicarSaldo.tsx',sinAcciones);
 return html(React.createElement(SaldoEnFactura,{factura:{id:U(3),tipo,estado,saldo:debe},proveedor:'PROVEEDOR',saldos,ordenes,rol,hoy:'2026-12-22'}));
}
async function verPago({a_favor=0,aplicaciones=[],despues=[],rol='admin',pago={},disponible,banca=bien(null),tablas={},consultas=[]}={}){
 const p={id:U(5),fecha:'2026-12-01',monto:1000,forma:'transferencia',cuenta_origen:null,referencia:'REF',comprobante_ruta:null,rfc_pagador:'AAA010101AAA',proveedor_id:U(20),anulado_en:null,motivo_anulacion:null,motivo_fuera_de_dia:null,proveedores:{razon_social:'PROVEEDOR',nombre_comercial:null},origen_historico:null,nota_regularizacion:null,creado_en:'2026-12-01T18:00:00Z',nota_boveda:null,origen_fondos:'transferencia',reserva_boveda_id:null,a_favor,orden_id:null,motivo_anticipo:null,ordenes_compra:null,...pago};
 const resta=disponible??a_favor-despues.filter(a=>!a.quitada_en).reduce((s,a)=>s+a.monto,0);
 const supabase=base({pagos:bien(p),banca_conciliacion_documentos:banca,
  pago_aplicaciones:bien(aplicaciones.map((a,i)=>({id:i,monto:a.monto,facturas:{id:U(300+i),serie:null,folio:a.folio,uuid:null}}))),
  saldo_aplicaciones:bien(despues.map((a,i)=>aplicada(i,{monto:a.monto,quitada_en:a.quitada_en??null,motivo_quitar:a.motivo_quitar??null,factura:{id:U(200+i),serie:null,folio:a.folio,uuid:null}}))),
  /* La vista no incluye pagos anulados. */
  saldos_favor:bien(a_favor&&!p.anulado_en?[saldo(5,{original:a_favor,aplicado:a_favor-resta,disponible:resta,fecha:p.fecha})]:[]),
  facturas_saldo:bien([{id:U(400),serie:null,folio:'77',uuid:null,saldo:25,vence_el:'2026-12-20'}]),...tablas},{},consultas);
 const Pagina=cargar('app/compras/pagos/[id]/page.tsx',{...sinAcciones,'next/navigation':navegacion,'../acciones':{anularPago(){}},'@/lib/contexto':{obtenerPerfil:async()=>({supabase,perfil:{rol}})}}).default;
 return html(await Pagina({params:Promise.resolve({id:U(5)}),searchParams:Promise.resolve({})}));
}
async function accion(nombre,campos,error=null,{rol='admin',subida=null}={}){
 const rpcs=[],borrados=[],subidos=[],revalidados=[];
 const supabase={rpc:async(n,a)=>{rpcs.push([n,a]);return {data:null,error}},storage:{from:()=>({upload:async r=>{if(!subida)subidos.push(r);return {error:subida}},remove:async r=>{borrados.push(...r);return {error:null}}})}};
 const acciones=cargar('app/compras/saldos/acciones.ts',{'next/cache':{revalidatePath:r=>revalidados.push(r)},'next/navigation':navegacion,'@/lib/contexto':{obtenerPerfil:async()=>({supabase,perfil:{rol}})}});
 const fd=new FormData();
 for(const [k,v] of Object.entries(campos))if(v!==null)fd.set(k,v);
 let destino=null;const original=console.error;console.error=()=>{};
 try{await acciones[nombre](fd)}catch(e){if(!(e instanceof Salto))throw e;destino=e.a}finally{console.error=original}
 return {rpc:rpcs[0],destino:destino&&decodeURIComponent(destino),borrados,subidos,revalidados};
}

// ─── Factura ───
test('factura: ofrece los saldos de su razón social, primero el de su orden, con el monto propuesto',()=>{
 const h=verFactura({saldo:80,saldos:[S1({disponible:200,fecha:'2026-12-01'}),S2({disponible:50,orden_id:U(5),fecha:'2026-12-09'})],ordenes:[U(5)]});
 assert.match(h,/tiene \$250\.00 a favor/);assert.ok(h.includes('value="50.00"'));assert.ok(h.indexOf('value="50.00"')<h.indexOf('value="80.00"'));
 assert.match(h,/min="2026-12-09" max="2026-12-22"/);assert.ok(h.includes(`name="volver_a" value="/compras/facturas/${U(3)}"`));
});
test('factura: si no se puede leer el saldo avisa y no muestra cero',()=>{
 const h=verFactura({saldo:80,saldos:null});assert.match(h,/No se pudo consultar el saldo a favor/);assert.doesNotMatch(h,/\$0\.00 a favor/);
});
test('factura: pagada, cancelada o para corporativo no ofrece aplicar',()=>{
 assert.match(verFactura({saldos:[S1()]}),/>Aplicar saldo</);
 for(const x of [{saldo:0,estado:'pagada'},{estado:'cancelada'},{rol:'corporativo'},{tipo:'egreso'}])assert.doesNotMatch(verFactura({saldos:[S1()],...x}),/>Aplicar saldo</,JSON.stringify(x));
 assert.match(verFactura({saldos:[S1()],rol:'corporativo'}),/tiene \$200\.00 a favor/);
});

// ─── Aplicaciones hechas ───
const lista=(p)=>{const {AplicacionesSaldo}=cargar('app/compras/saldos/AplicacionesSaldo.tsx',sinAcciones);return html(React.createElement(AplicacionesSaldo,{edita:true,volver:`/compras/pagos/${U(5)}`,mira:'origen',...p}))};
test('aplicaciones: cada vigente se puede quitar; la quitada dice por qué y ya no',()=>{
 const h=lista({filas:[hecha(1),hecha(2,{quitada_en:'2026-12-11T18:00:00Z',motivo_quitar:'Se aplicó a otra',quitador:{nombre:'Beto'}})]});
 assert.equal(h.match(/name="motivo"/g).length,1);assert.match(h,/quitada: Se aplicó a otra/);assert.match(h,/Ana/);assert.match(h,/minLength="5" maxLength="1000"/);
 assert.ok(h.includes(`href="/compras/facturas/${U(201)}"`));assert.match(h,/aria-label="Quitar \$60\.00 aplicados a 22"/);
 assert.doesNotMatch(lista({filas:[hecha(1)],edita:false}),/name="motivo"/);
});
test('aplicaciones: en la factura enlaza al pago; un saldo reconocido no tiene enlace',()=>{
 assert.ok(lista({mira:'factura',filas:[hecha(1)]}).includes(`href="/compras/pagos/${U(5)}"`));
 assert.doesNotMatch(lista({mira:'factura',filas:[hecha(1,{pago_id:null,saldo_id:U(9)})]}),/href=/);
});
test('aplicaciones: si no se pudieron leer lo dice',()=>{assert.match(lista({filas:null}),/No se pudo consultar el saldo a favor aplicado/);assert.equal(lista({filas:[]}),'');});

// ─── Pago ───
test('pago: lista lo que vuelve a quedar por pagar antes de anular',async()=>{
 const h=await verPago({a_favor:100,aplicaciones:[{folio:'10',monto:900}],despues:[{folio:'22',monto:60}]});
 assert.match(h,/Disponible/);assert.match(h,/\$40\.00/);assert.match(h,/vuelven a quedar por pagar[^<]*10[^<]*22/i);
});
test('pago: lo ya quitado no vuelve a quedar por pagar; desde Banca también se lista',async()=>{
 const h=await verPago({a_favor:100,aplicaciones:[{folio:'10',monto:900}],despues:[{folio:'33',monto:60,quitada_en:'2026-12-11T18:00:00Z',motivo_quitar:'Error'}],
  banca:bien({banca_conciliaciones:{cuenta_id:U(6),pago_creado_id:U(5),banca_conciliacion_movimientos:[]}})});
 assert.match(h,/vuelven a quedar por pagar: 10\./);assert.match(h,/Deshacer/);assert.doesNotMatch(h,/Anular el pago/);
});
test('pago: si no se leen las aplicaciones posteriores no lista un conjunto incompleto',async()=>{
 const h=await verPago({a_favor:100,aplicaciones:[{folio:'10',monto:900}],tablas:{saldo_aplicaciones:mal}});
 assert.match(h,/No se pudo consultar qué facturas vuelven a quedar por pagar/);assert.doesNotMatch(h,/vuelven a quedar por pagar:/);
});
test('pago: anticipo sin facturas muestra motivo y orden, ofrece las pendientes de su razón social y no lista nada al anular',async()=>{
 const consultas=[],h=await verPago({a_favor:1000,consultas,pago:{motivo_anticipo:'Anticipo de obra',orden_id:U(8),ordenes_compra:{folio:'OC-7'}}});
 assert.match(h,/Anticipo de obra/);assert.ok(h.includes(`href="/compras/ordenes/${U(8)}"`));assert.match(h,/OC-7/);assert.match(h,/Quedó a favor/);
 assert.match(h,/>Aplicar saldo</);assert.match(h,/value="25\.00"/);assert.match(h,/min="2026-12-01"/);assert.doesNotMatch(h,/vuelven a quedar por pagar/);
 assert.deepEqual(filtros(consultas,'facturas_saldo'),[[['eq','proveedor_id',U(20)],['eq','rfc_receptor','AAA010101AAA'],['eq','tipo','ingreso'],['neq','estado','cancelada'],['gt','saldo',0]]]);
});
test('pago: corporativo consulta sin aplicar ni quitar; anulado no muestra disponible',async()=>{
 const h=await verPago({a_favor:100,despues:[{folio:'22',monto:60}],rol:'corporativo'});assert.match(h,/Disponible/);assert.doesNotMatch(h,/>Aplicar saldo<|name="motivo"/);
 const a=await verPago({a_favor:100,pago:{anulado_en:'2026-12-12T00:00:00Z',motivo_anulacion:'Duplicado del SPEI'}});assert.match(a,/Quedó a favor/);assert.doesNotMatch(a,/Disponible|>Aplicar saldo<|>Saldo a favor</,'sin recuadro vacío');
});
test('pago: si no se lee el saldo o las facturas pendientes lo dice, sin cero',async()=>{
 const h=await verPago({a_favor:100,tablas:{saldos_favor:mal}});assert.match(h,/No se pudo consultar el saldo a favor/);assert.doesNotMatch(h,/\$0\.00|>Aplicar saldo</);
 assert.match(await verPago({a_favor:100,tablas:{facturas_saldo:mal}}),/No se pudieron consultar las facturas pendientes/);
});
test('pago: sin dinero a favor no consulta ni muestra saldo',async()=>{
 const consultas=[],h=await verPago({aplicaciones:[{folio:'10',monto:1000}],consultas});
 assert.doesNotMatch(h,/a favor|Disponible/);assert.match(h,/vuelven a quedar por pagar: 10\./);assert.equal(consultas.some(c=>/^saldo/.test(c.tabla)),false);
});

test('pago: si no se leen sus facturas lo dice junto a los datos y lo anota, no deja la lista vacía',async()=>{
 const antes=console.error,vistos=[];console.error=(...a)=>vistos.push(a);
 try{for(const rol of ['admin','corporativo']){const h=await verPago({rol,tablas:{pago_aplicaciones:mal}}),principal=h.slice(h.indexOf('<section'),h.indexOf('</section>'));
  assert.match(principal,/role="alert">No se pudieron leer las facturas de este pago\. Recarga la página\./,rol);}}finally{console.error=antes}
 assert.equal(vistos.length,2);assert.doesNotMatch(await verPago({aplicaciones:[{folio:'10',monto:1000}]}),/No se pudieron leer/);
});

// ─── Proveedor ───
async function verProveedor({saldos=[],edita=true,despues=[],tablas={},consultas=[]}={}){
 const supabase=base({saldos_favor:saldos===null?mal:bien(saldos),saldo_aplicaciones:bien(despues),proveedor_saldos:bien(saldos?.filter(s=>s.origen==='reconocido').map(s=>({id:s.id,documento_ruta:`saldos/${s.id}.pdf`}))??[]),
  razones_sociales:bien([{rfc:'AAA010101AAA',razon_social:'EMPRESA UNO',activa:true}]),...tablas},{storage:{from:()=>({createSignedUrls:async rutas=>({data:rutas.map(p=>({path:p,signedUrl:`https://firmada/${p}`}))})})}},consultas);
 const {SaldoProveedor}=cargar('app/compras/saldos/SaldoProveedor.tsx',{...sinAcciones,'@/lib/supabase/server':{crearClienteServidor:async()=>supabase}});
 const original=console.error;console.error=()=>{};
 try{return html(await SaldoProveedor({id:U(20),edita}))}finally{console.error=original}
}
const R=x=>saldo(9,{origen:'reconocido',anticipo:false,motivo:'Devolución',referencia:'NC-9',original:300,disponible:300,...x});
test('proveedor: total disponible por razón social, enlace al pago y documento del reconocido',async()=>{
 const h=await verProveedor({saldos:[S1({original:200,aplicado:150,disponible:50}),R()]});
 assert.match(h,/EMPRESA UNO · disponible \$350\.00/);assert.ok(h.includes(`href="/compras/pagos/${U(1)}"`));assert.match(h,/Aplicado \$150\.00/);assert.ok(h.includes(`href="https://firmada/saldos/${U(9)}.pdf"`));
 assert.match(h,/>Anular saldo</);assert.match(h,/Registrar saldo que reconoce el proveedor/);assert.match(h,/No registra una salida de dinero\./);
});
test('proveedor: un reconocido con aplicaciones las lista para quitarlas y no se puede anular',async()=>{
 const consultas=[],h=await verProveedor({consultas,saldos:[R({aplicado:60,disponible:240})],despues:[aplicada(1,{pago_id:null,saldo_id:U(9)})]});
 assert.doesNotMatch(h,/>Anular saldo</);assert.match(h,/>Quitar saldo</);assert.deepEqual(filtros(consultas,'saldo_aplicaciones'),[[['in','saldo_id',[U(9)]]]]);
});
test('proveedor: corporativo solo consulta',async()=>{
 const h=await verProveedor({edita:false,saldos:[R()]});assert.match(h,/\$300\.00/);assert.doesNotMatch(h,/<form|Registrar saldo/);
});
test('proveedor: si no se puede leer lo dice y no muestra cero',async()=>{
 const h=await verProveedor({saldos:null});assert.match(h,/No se pudo consultar el saldo a favor\. Recarga la página\./);assert.doesNotMatch(h,/\$0\.00|Sin saldo a favor/);
});

// ─── Lecturas ───
const datos=()=>cargar('app/compras/saldos/datos.ts');
test('lecturas: filtran por proveedor y razón social, convierten importes y devuelven null si fallan',async()=>{
 const consultas=[],r=await datos().leerSaldos(base({saldos_favor:bien([S1({original:'200.00',aplicado:'0',disponible:'200.00'})])},{},consultas),{proveedor:U(20),rfc:'AAA010101AAA'});
 assert.deepEqual([r[0].original,r[0].aplicado,r[0].disponible],[200,0,200]);assert.deepEqual(filtros(consultas,'saldos_favor'),[[['eq','proveedor_id',U(20)],['eq','rfc','AAA010101AAA']]]);
 const original=console.error;console.error=()=>{};
 try{assert.equal(await datos().leerSaldos(base({saldos_favor:mal}),{proveedor:U(20)}),null);assert.equal(await datos().leerAplicaciones(base({saldo_aplicaciones:mal}),{factura:U(3)}),null)}finally{console.error=original}
});

// ─── Acciones ───
const APLICAR={solicitud:U(1),origen:'pago',saldo:U(2),factura:U(3),monto:'1,050.50',fecha:'2026-12-12',volver_a:`/compras/facturas/${U(3)}`};
const CUATRO={aplicarSaldo:APLICAR,quitarSaldo:{id:U(4),motivo:'Se aplicó mal',volver_a:`/compras/pagos/${U(5)}`},anularReconocido:{id:U(4),motivo:'Se capturó mal',volver_a:`/compras/proveedores/${U(20)}`},registrarReconocido:RECON};
test('aplicarSaldo: manda los datos y regresa solo a Compras',async()=>{
 const r=await accion('aplicarSaldo',APLICAR);
 assert.deepEqual(r.rpc,['aplicar_saldo',{p_solicitud:U(1),p_origen:'pago',p_id:U(2),p_factura:U(3),p_monto:1050.5,p_fecha:'2026-12-12'}]);assert.match(r.destino,new RegExp(`^/compras/facturas/${U(3)}\\?ok=`));
 assert.match((await accion('aplicarSaldo',{monto:'5',volver_a:'https://otro.mx'})).destino,/^\/compras\/pagos\?/);
 assert.equal((await accion('aplicarSaldo',{...APLICAR,monto:'1,5'})).rpc,undefined);
});
test('quitar y anular: llaman a su función con el motivo',async()=>{
 assert.deepEqual((await accion('quitarSaldo',CUATRO.quitarSaldo)).rpc,['quitar_saldo_aplicado',{p_id:U(4),p_motivo:'Se aplicó mal'}]);
 assert.deepEqual((await accion('anularReconocido',CUATRO.anularReconocido)).rpc,['anular_saldo_reconocido',{p_id:U(4),p_motivo:'Se capturó mal'}]);
});
test('acciones: corporativo no llama a la base',async()=>{
 for(const [n,c] of Object.entries(CUATRO)){const r=await accion(n,c,null,{rol:'corporativo'});assert.equal(r.rpc,undefined,n);assert.equal(r.subidos.length,0,n);}
});
test('registrarReconocido: sube el documento a saldos/ y manda los datos',async()=>{
 const r=await accion('registrarReconocido',RECON);assert.match(r.subidos[0],/^saldos\/.+\.pdf$/);assert.deepEqual(r.borrados,[]);
 assert.deepEqual(r.rpc,['registrar_saldo_reconocido',{p_datos:{solicitud:U(1),proveedor:U(20),empresa:'AAA010101AAA',fecha:'2026-12-10',monto:500,motivo:'Devolución de cajas',referencia:'NC-1',documento:r.subidos[0]}}]);
});
test('registrarReconocido: exige documento y lo borra si la base rechaza',async()=>{
 assert.equal((await accion('registrarReconocido',{...RECON,documento:null})).rpc,undefined);
 const r=await accion('registrarReconocido',RECON,{code:'P0001',message:'Esa referencia ya está registrada'});assert.equal(r.subidos.length,1);assert.deepEqual(r.borrados,r.subidos);assert.match(r.destino,/referencia/);
});
test('registrarReconocido: un archivo que no es PDF ni foto, o que no sube, no llega a la base',async()=>{
 const t=await accion('registrarReconocido',{...RECON,documento:new File(['x'],'a.txt',{type:'text/plain'})});assert.equal(t.rpc,undefined);assert.match(t.destino,/El documento debe ser PDF o foto/);
 const s=await accion('registrarReconocido',RECON,null,{subida:{message:'sin espacio'}});assert.equal(s.rpc,undefined);assert.match(s.destino,/No se pudo subir el documento/);
});
test('acciones: rechazo confirmado muestra el mensaje de la base (P0001) o uno genérico',async()=>{
 for(const [n,c] of Object.entries(CUATRO)){
  assert.match((await accion(n,c,{code:'P0001',message:'La factura es de otro proveedor.'})).destino,/error=La factura es de otro proveedor\.$/,n);
  const r=await accion(n,c,{code:'42883',message:'function does not exist'});assert.match(r.destino,/error=No se pudo guardar\. Inténtalo de nuevo\.$/,n);assert.deepEqual(r.borrados,r.subidos,n);
 }
});
test('acciones: sin confirmación de la base conserva el documento, pide revisar el saldo y refresca',async()=>{
 for(const [n,c] of Object.entries(CUATRO))for(const code of ['','PGRST001','08006']){
  const r=await accion(n,c,{code,message:'fetch failed'});
  assert.match(r.destino,/error=No se pudo confirmar.*[Rr]evisa el saldo antes de repetirlo\.$/,n);assert.doesNotMatch(r.destino,/duplicar/,n);
  assert.deepEqual(r.borrados,[],n);assert.ok(r.revalidados.includes('/compras'),n);
 }
});
