/** Lo que Banca registra visto desde Compras y el P&L: «Es otro pago», detalle del pago y comisiones sin aviso de duplicado. */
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
const filtros=(consultas,tabla)=>consultas.filter(c=>c.tabla===tabla).map(c=>c.pasos.filter(([k])=>['eq','is'].includes(k)));

// ─── registrarPago ───
const PIDE={message:'Banca ya registró un pago a este proveedor por el mismo monto, del 10/12/2026.',hint:'otro_pago'};
async function registrar(campos={},error=null,previo=null){
 const rpcs=[],borrados=[],subidos=[];
 const supabase=base({facturas_saldo:{data:[{id:U(1),saldo:100,pago_programado_el:null,pago_programado_forma:null}],error:null}},{
  rpc:async(n,a)=>{rpcs.push([n,a.p_datos]);return error?{data:null,error}:{data:U(9),error:null}},
  storage:{from:()=>({upload:async r=>{subidos.push(r);return {error:null}},remove:async r=>{borrados.push(...r);return {error:null}}})}});
 const {registrarPago}=cargar('app/compras/pagos/acciones.ts',{'next/cache':{revalidatePath(){}},'next/navigation':navegacion,'@/lib/contexto':{obtenerPerfil:async()=>({supabase,perfil:{rol:'admin'}})}});
 const fd=new FormData();
 for(const [k,v] of Object.entries({proveedor_id:U(2),empresa:'AAA010101AAA',solicitud:U(3),monto:'100',[`aplicar_${U(1)}`]:'100',huella:'H1',origen:'transferencia',referencia:'RASTREO1',fecha:'2026-12-11',historico:'off',comprobante:new File(['x'],'r.pdf',{type:'application/pdf'}),...campos}))fd.set(k,v);
 let estado,destino=null;
 try{estado=await registrarPago(previo,fd)}catch(e){if(!(e instanceof Salto))throw e;destino=e.a}
 return {estado,destino,datos:rpcs[0]?.[1],borrados,subidos};
}
test('registrarPago: sin marcar la casilla no manda confirmación ni nota',async()=>{
 for(const campos of [{},{nota_otro_pago:'escrita sin marcar'}]){
  const r=await registrar(campos);assert.ok(!('otro_pago' in r.datos));assert.ok(!('nota_otro_pago' in r.datos));assert.match(r.destino,new RegExp(`^/compras/pagos/${U(9)}\\?ok=`));
 }
});
test('registrarPago: con la casilla marcada manda la confirmación y su nota',async()=>{
 const {datos}=await registrar({otro_pago:'si',nota_otro_pago:'  Segunda entrega  '});
 assert.equal(datos.otro_pago,true);assert.equal(datos.nota_otro_pago,'Segunda entrega');
});
test('registrarPago: la nota lleva de 5 a 500 caracteres, se revisa antes de subir nada y conserva la advertencia',async()=>{
 for(const nota of ['','      ','x'.repeat(501)]){
  const r=await registrar({otro_pago:'si',nota_otro_pago:nota},null,{error:PIDE.message,pide:'otro_pago',para:'H1'});assert.equal(r.estado.error,PIDE.message);assert.match(r.estado.nota,/5 a 500/);assert.equal(r.estado.pide,'otro_pago');assert.equal(r.estado.para,'H1');assert.equal(r.datos,undefined);assert.deepEqual(r.subidos,[]);
 }
});
test('registrarPago: si la base pide confirmar, responde sin salir del formulario y borra el comprobante subido',async()=>{
 const r=await registrar({},PIDE);
 assert.deepEqual(r.estado,{error:PIDE.message,pide:'otro_pago',para:'H1'});assert.equal(r.destino,null);assert.equal(r.subidos.length,1);assert.deepEqual(r.borrados,r.subidos);
});
test('registrarPago: cualquier otro error regresa como antes',async()=>{
 const r=await registrar({},{code:'P0001',message:'La factura cambió de saldo.',hint:null});
 assert.match(decodeURIComponent(r.destino),/^\/compras\/pagos\/nuevo\?proveedor=.*&error=La factura cambió de saldo\.$/);assert.equal(r.borrados.length,1);
});

// ─── FormPago ───
const dePago=p=>({proveedorId:'p1',proveedorNombre:'PROVEEDOR',empresa:{rfc:'AAA010101AAA',nombre:'EMPRESA',cuenta:'Banco ••1234'},forma:'transferencia',hoy:'2026-12-11',dias:[5],reservas:[],reservaInicial:null,solicitud:'s',bovedas:[],ventas:[],preseleccion:null,
  facturas:[{id:'f1',nombre:'A-1',saldo:100,neto:100,pagado:0,metodo_pago:'PUE',vence_el:'2026-12-20',pago_programado_el:null,estado:'por_pagar',bloqueada:null},{id:'f2',nombre:'A-2',saldo:50,neto:50,pagado:0,metodo_pago:'PUE',vence_el:'2026-12-20',pago_programado_el:null,estado:'por_pagar',bloqueada:null}],...p});
/** El formulario con estado propio: se le puede responder como la acción, cambiar campos y ver qué enviaría. */
function vivo(p={}){
 const memoria=[];let i=0,estado,sucio=false,arbol;
 const useState=ini=>{const k=i++;if(!(k in memoria))memoria[k]=typeof ini==='function'?ini():ini;return [memoria[k],v=>{const n=typeof v==='function'?v(memoria[k]):v;if(!Object.is(n,memoria[k])){memoria[k]=n;sucio=true}}]};
 const {FormPago}=cargar('app/compras/pagos/nuevo/FormPago.tsx',{'../acciones':{registrarPago(){}},react:{...React,useState,useActionState:(_,ini)=>[estado===undefined?ini:estado,()=>{}]}});
 const pintar=()=>{let n=0;do{sucio=false;i=0;arbol=FormPago(dePago(p));assert.ok(++n<20,'no se estabiliza')}while(sucio)};
 const nodos=(n,out=[])=>{if(Array.isArray(n))n.forEach(x=>nodos(x,out));else if(n&&typeof n==='object'){out.push(n);nodos(n.props?.children,out)}return out};
 const uno=f=>nodos(arbol).find(f),de=n=>uno(x=>x.props?.name===n);
 pintar();
 return {html:()=>renderToStaticMarkup(arbol),de,
  responder:e=>{estado=e;pintar()},cambiar:(f,target)=>{const x=typeof f==='string'?de(f):uno(f);assert.ok(x,'no existe el campo');x.props.onChange({target});pintar()},
  pulsar:t=>{uno(x=>x.type==='button'&&x.props.children===t).props.onClick({});pintar()},
  campos:()=>Object.fromEntries(nodos(arbol).filter(x=>['input','select'].includes(x.type)&&x.props.name&&!('checked' in x.props&&!x.props.checked)).map(x=>[x.props.name,String(x.props.value??'')]))};
}
/** Responde como la base ante los datos que están en pantalla. */
const advertir=f=>f.responder({error:PIDE.message,pide:'otro_pago',para:f.campos().huella});
const formulario=(advertido,p={})=>{const f=vivo(p);if(advertido)advertir(f);return f.html()};
const campo=(h,n)=>h.match(new RegExp(`<input[^>]*name="${n}"[^>]*>`))?.[0]??null;
test('formulario: «Es otro pago» solo aparece cuando la base lo pidió y es transferencia',()=>{
 assert.equal(campo(formulario(false),'otro_pago'),null);
 const h=formulario(true);
 assert.match(h,/role="alert"[^>]*>Banca ya registró un pago/);assert.ok(campo(h,'otro_pago'));assert.ok(campo(h,'nota_otro_pago'));
 for(const forma of ['tarjeta','efectivo'])assert.equal(campo(formulario(true,{forma}),'otro_pago'),null);
});
test('formulario: sin marcar, ni la casilla ni la nota estorban; el bloque queda fuera de los dos pasos',()=>{
 const h=formulario(true);
 assert.doesNotMatch(campo(h,'otro_pago'),/required/);assert.doesNotMatch(campo(h,'nota_otro_pago'),/required|minLength/i);assert.match(campo(h,'nota_otro_pago'),/maxLength="500"/i);
 // Un campo inválido dentro de un paso oculto bloquearía el envío sin decir por qué.
 assert.ok(h.indexOf('name="nota_otro_pago"')<h.indexOf('data-paso="revisar"'));
});
/** Lo que el formulario manda de la confirmación, pasado por la acción (con un pago válido). */
const enviado=f=>registrar(Object.fromEntries(Object.entries({nota_otro_pago:'Segunda entrega',...f.campos()}).filter(([k])=>['otro_pago','huella','nota_otro_pago'].includes(k)).map(([k,v])=>[k,v||'Segunda entrega'])));
const marcado=()=>{const f=vivo();advertir(f);f.cambiar('otro_pago',{checked:true});assert.equal(f.campos().otro_pago,'si');return f};
test('formulario: reintentar los mismos datos manda la confirmación',async()=>{
 const f=marcado();advertir(f);assert.equal(f.campos().otro_pago,'si');
 const r=await enviado(f);assert.equal(r.datos.otro_pago,true);
});
test('formulario: cambiar facturas, monto, fecha u origen quita la confirmación, y regresar no la revive',async()=>{
 const casilla=n=>x=>x.type==='input'&&x.props.name==='marcada'&&n(x);
 const cambios={
  facturas:[f=>f.cambiar(casilla(x=>x.props.checked),{checked:false}),f=>f.cambiar(casilla(x=>!x.props.checked),{checked:true})],
  monto:[f=>{f.pulsar('Pagar otra cantidad');f.cambiar(x=>x.props?.id==='otra-f1',{value:'80'})},f=>f.cambiar(x=>x.props?.id==='otra-f1',{value:'100'})],
  fecha:[f=>f.cambiar('fecha',{value:'2026-12-10'}),f=>f.cambiar('fecha',{value:'2026-12-11'})],
  origen:[f=>f.cambiar('origen',{value:'tarjeta'}),f=>f.cambiar('origen',{value:'transferencia'})]};
 for(const [que,[ida,vuelta]] of Object.entries(cambios)){
  const f=marcado(),antes=f.campos().huella;ida(f);
  assert.notEqual(f.campos().huella,antes,que);assert.equal(f.campos().otro_pago,undefined,que);assert.doesNotMatch(f.html(),/Banca ya registró/,que);
  const r=await enviado(f);assert.ok(!('otro_pago' in r.datos),que);
  vuelta(f);assert.equal(f.campos().huella,antes,que);assert.equal(f.campos().otro_pago,undefined,que);
  // Si la base vuelve a advertir, la casilla aparece sin marcar.
  advertir(f);assert.equal(f.de('otro_pago').props.checked,false,que);
 }
});
test('formulario: una respuesta de datos anteriores no abre la confirmación',()=>{
 const f=vivo(),para=f.campos().huella;f.cambiar('fecha',{value:'2026-12-10'});f.responder({error:PIDE.message,pide:'otro_pago',para});assert.equal(f.de('otro_pago'),undefined);
});
test('formulario: el error de la nota se muestra junto a la advertencia y conserva la casilla',()=>{
 const f=marcado();f.responder({error:PIDE.message,nota:'Explica por qué es otro pago (5 a 500 caracteres).',pide:'otro_pago',para:f.campos().huella});
 assert.match(f.html(),/del 10\/12\/2026/);assert.match(f.html(),/5 a 500 caracteres/);assert.equal(f.campos().otro_pago,'si');
});

// ─── Detalle del pago ───
const vinculo=(creado,movs=[U(7)])=>({data:{banca_conciliaciones:{cuenta_id:U(6),pago_creado_id:creado,banca_conciliacion_movimientos:movs.map(m=>({movimiento_id:m}))}},error:null});
async function detalle(banca,{rol='admin',pago={},consultas=[]}={}){
 const p={id:U(5),fecha:'2026-12-11',monto:100,forma:'transferencia',cuenta_origen:'Banregio ••1234',referencia:'REF',comprobante_ruta:null,rfc_pagador:'AAA010101AAA',anulado_en:null,motivo_anulacion:null,motivo_fuera_de_dia:null,proveedores:{razon_social:'PROVEEDOR',nombre_comercial:null},origen_historico:null,nota_regularizacion:null,creado_en:'2026-12-11T18:00:00Z',nota_boveda:null,origen_fondos:'transferencia',reserva_boveda_id:null,...pago};
 const Pagina=cargar('app/compras/pagos/[id]/page.tsx',{'next/navigation':navegacion,'../acciones':{anularPago(){}},'@/lib/contexto':{obtenerPerfil:async()=>({supabase:base({pagos:{data:p,error:null},banca_conciliacion_documentos:banca},{},consultas),perfil:{rol}})}}).default;
 return renderToStaticMarkup(await Pagina({params:Promise.resolve({id:U(5)}),searchParams:Promise.resolve({})})).replaceAll('&amp;','&');
}
const LIGA=`href="/banca/cuentas/${U(6)}?pestana=todos&mov=${U(7)}"`,ANULAR=/name="motivo"/;
test('detalle: un pago creado en Banca enlaza al movimiento y se deshace allá',async()=>{
 const h=await detalle(vinculo(U(5)));assert.ok(h.includes(LIGA));assert.match(h,/Registrado desde Banca/);assert.doesNotMatch(h,ANULAR);assert.match(h,/Deshacer[^<]*anula/);
});
test('detalle: un pago emparejado dice que primero se separa en Banca',async()=>{
 const h=await detalle(vinculo(null));assert.ok(h.includes(LIGA));assert.match(h,/Emparejado en Banca/);assert.doesNotMatch(h,ANULAR);assert.match(h,/Deshacer[^<]*vuelve/);
});
test('detalle: sin vínculo activo se puede anular como siempre',async()=>{
 const h=await detalle({data:null,error:null});assert.match(h,ANULAR);assert.doesNotMatch(h,/\/banca\//);assert.doesNotMatch(h,/Deshacer/);
});
test('detalle: si no se lee el vínculo se avisa y no se ofrece anular',async()=>{
 for(const rol of ['admin','corporativo']){const h=await detalle({data:null,error:{message:'x'}},{rol});assert.match(h,/role="alert"[^>]*>No se pudo consultar/);assert.doesNotMatch(h,ANULAR);assert.match(h,/PROVEEDOR/);}
});
test('detalle: corporativo ve el enlace, sin instrucciones de edición',async()=>{
 const h=await detalle(vinculo(U(5)),{rol:'corporativo'});assert.ok(h.includes(LIGA));assert.doesNotMatch(h,ANULAR);assert.doesNotMatch(h,/Deshacer/);
});
test('detalle: solo cuenta un vínculo activo de ese pago',async()=>{
 const consultas=[];await detalle({data:null,error:null},{consultas});
 assert.deepEqual(filtros(consultas,'banca_conciliacion_documentos'),[[['eq','pago_id',U(5)],['eq','activa',true]]]);
});
test('detalle: la nota de «Es otro pago» se ve, sin pedir el resto de la solicitud',async()=>{
 for(const rol of ['admin','corporativo']){
  const consultas=[],h=await detalle({data:null,error:null},{rol,consultas,pago:{nota_otro_pago:'Segunda entrega'}});assert.match(h,/Es otro pago<\/dt><dd>Segunda entrega/);
  const columnas=consultas.find(c=>c.tabla==='pagos').pasos.find(([k])=>k==='select')[1];
  assert.deepEqual(columnas.match(/[^,(\s]*solicitud_datos[^,)\s]*/g),['nota_otro_pago:solicitud_datos->>nota_otro_pago']);
 }
 assert.doesNotMatch(await detalle({data:null,error:null}),/Es otro pago/);
});

// ─── P&L ───
async function avisosPL(comisiones,facturas,consultas=[]){
 const f=(n,x={})=>({id:U(n),sucursal_id:'s',proveedor_id:'banco',uuid:null,uuid_manual:null,rfc_receptor:'AAA010101AAA',total:11.6,tipo:'ingreso',estado:'pagada',subtotal:10,descuento:0,cuenta_pl:'otros',serie:null,folio:`BANCO ${n}`,nombre_emisor:'BANCO',fecha_emision:'2026-12-01',cubre_desde:'2026-12-01',cubre_hasta:'2026-12-01',creado_en:'2026-12-01T18:00:00Z',origen:'manual',factura_conceptos:[],...x});
 const db=base({sucursales:{data:[{id:'s',nombre:'Sucursal'}],error:null},facturas:{data:facturas.map(([n,x])=>f(n,x)),error:null},banca_conciliaciones:comisiones},{},consultas);
 const {datosPL}=cargar('app/finanzas/datos.ts',{'./mermas/datos':{datosMermas:async()=>({filas:[],costos:[],dias:[]})},'@/app/ventas/conciliacion/datos':{leerConciliaciones:async()=>({filas:[]})},'@/app/ventas/rappi/datos':{cargarRappi:async()=>({ordenes:[],catalogo:[],agregador:[]})},'@/app/ventas/uber/datos':{cargarUberMontos:async()=>[]},'@/app/banca/rappi/datos':{leerFinancierosRappi:async()=>[]}});
 const original=console.error,errores=[];console.error=(...a)=>errores.push(a);
 try{const d=await datosPL(db,{desde:'2026-12-01',hasta:'2026-12-01'});return {gasto:d.porSucursal[0].entrada.gastos.otros,duplicados:d.porSucursal[0].avisos.filter(a=>/Posible duplicado/.test(a)),errores}}finally{console.error=original}
}
const deBanca={data:[{factura_creada_id:U(1)},{factura_creada_id:U(2)}],error:null};
test('P&L: varias comisiones de Banca cuentan como gasto sin avisar duplicado',async()=>{
 const consultas=[],r=await avisosPL(deBanca,[[1],[2]],consultas);assert.equal(r.gasto,20);
 assert.deepEqual(filtros(consultas,'banca_conciliaciones'),[[['eq','tipo','comision_bancaria'],['is','anulada_en',null]]]);assert.deepEqual(r.duplicados,[]);assert.deepEqual(r.errores,[]);
});
test('P&L: comisiones de Banca junto a un CFDI del banco sí avisan, también si el CFDI salió de convertir una',async()=>{
 assert.match((await avisosPL(deBanca,[[1],[2],[3,{origen:'cfdi',uuid:U(33),folio:'CFDI-9'}]])).duplicados[0],/3 documentos/);
 assert.equal((await avisosPL(deBanca,[[1],[2,{origen:'cfdi',uuid:U(33)}]])).duplicados.length,1);
});
test('P&L: si no se leen las comisiones de Banca carga igual, avisa como antes y deja el error en el registro',async()=>{
 const r=await avisosPL({data:null,error:{message:'column factura_creada_id does not exist',code:'42703'}},[[1],[2]]);
 assert.equal(r.gasto,20);assert.equal(r.duplicados.length,1);assert.equal(r.errores.length,1);assert.match(String(r.errores[0][0]),/comisiones de Banca/);
});
