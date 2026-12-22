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
/** Supabase mínimo: cada tabla responde lo que se le indique, sin importar los filtros. */
const base=(tablas,mas={})=>({...mas,from:t=>{const r=tablas[t]??{data:[],error:null},b=new Proxy({},{get:(_,k)=>k==='then'?(ok,no)=>Promise.resolve(r).then(ok,no):()=>b});return b}});

// ─── registrarPago ───
const PIDE={message:'Banca ya registró un pago a este proveedor por el mismo monto, del 10/12/2026.',hint:'otro_pago'};
async function registrar(campos={},error=null){
 const rpcs=[],borrados=[],subidos=[];
 const supabase=base({facturas_saldo:{data:[{id:U(1),saldo:100,pago_programado_el:null,pago_programado_forma:null}],error:null}},{
  rpc:async(n,a)=>{rpcs.push([n,a.p_datos]);return error?{data:null,error}:{data:U(9),error:null}},
  storage:{from:()=>({upload:async r=>{subidos.push(r);return {error:null}},remove:async r=>{borrados.push(...r);return {error:null}}})}});
 const {registrarPago}=cargar('app/compras/pagos/acciones.ts',{'next/cache':{revalidatePath(){}},'next/navigation':navegacion,'@/lib/contexto':{obtenerPerfil:async()=>({supabase,perfil:{rol:'admin'}})}});
 const fd=new FormData();
 for(const [k,v] of Object.entries({proveedor_id:U(2),empresa:'AAA010101AAA',solicitud:U(3),monto:'100',[`aplicar_${U(1)}`]:'100',origen:'transferencia',referencia:'RASTREO1',fecha:'2026-12-11',historico:'off',comprobante:new File(['x'],'r.pdf',{type:'application/pdf'}),...campos}))fd.set(k,v);
 let estado,destino=null;
 try{estado=await registrarPago(null,fd)}catch(e){if(!(e instanceof Salto))throw e;destino=e.a}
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
test('registrarPago: la nota lleva de 5 a 500 caracteres y se revisa antes de subir nada',async()=>{
 for(const nota of ['','      ','x'.repeat(501)]){
  const r=await registrar({otro_pago:'si',nota_otro_pago:nota});assert.match(r.estado.error,/5 a 500/);assert.equal(r.estado.pide,'otro_pago');assert.equal(r.datos,undefined);assert.deepEqual(r.subidos,[]);
 }
});
test('registrarPago: si la base pide confirmar, responde sin salir del formulario y borra el comprobante subido',async()=>{
 const r=await registrar({},PIDE);
 assert.deepEqual(r.estado,{error:PIDE.message,pide:'otro_pago'});assert.equal(r.destino,null);assert.equal(r.subidos.length,1);assert.deepEqual(r.borrados,r.subidos);
});
test('registrarPago: cualquier otro error regresa como antes',async()=>{
 const r=await registrar({},{message:'La factura cambió de saldo.',hint:null});
 assert.match(decodeURIComponent(r.destino),/^\/compras\/pagos\/nuevo\?proveedor=.*&error=La factura cambió de saldo\.$/);assert.equal(r.borrados.length,1);
});

// ─── FormPago ───
function formulario(estado,p={}){
 const {FormPago}=cargar('app/compras/pagos/nuevo/FormPago.tsx',{'../acciones':{registrarPago(){}},react:{...React,useActionState:()=>[estado,()=>{}]}});
 return renderToStaticMarkup(React.createElement(FormPago,{proveedorId:'p1',proveedorNombre:'PROVEEDOR',empresa:{rfc:'AAA010101AAA',nombre:'EMPRESA',cuenta:'Banco ••1234'},forma:'transferencia',hoy:'2026-12-11',dias:[5],reservas:[],reservaInicial:null,solicitud:'s',bovedas:[],ventas:[],preseleccion:null,
  facturas:[{id:'f1',nombre:'A-1',saldo:100,neto:100,pagado:0,metodo_pago:'PUE',vence_el:'2026-12-20',pago_programado_el:null,estado:'por_pagar',bloqueada:null}],...p}));
}
const campo=(h,n)=>h.match(new RegExp(`<input[^>]*name="${n}"[^>]*>`))?.[0]??null;
test('formulario: «Es otro pago» solo aparece cuando la base lo pidió y es transferencia',()=>{
 assert.equal(campo(formulario(null),'otro_pago'),null);
 const estado={error:PIDE.message,pide:'otro_pago'},h=formulario(estado);
 assert.match(h,/role="alert"[^>]*>Banca ya registró un pago/);assert.ok(campo(h,'otro_pago'));assert.ok(campo(h,'nota_otro_pago'));
 for(const forma of ['tarjeta','efectivo'])assert.equal(campo(formulario(estado,{forma}),'otro_pago'),null);
});
test('formulario: sin marcar, ni la casilla ni la nota estorban; el bloque queda fuera de los dos pasos',()=>{
 const h=formulario({error:PIDE.message,pide:'otro_pago'});
 assert.doesNotMatch(campo(h,'otro_pago'),/required/);assert.doesNotMatch(campo(h,'nota_otro_pago'),/required|minLength/i);assert.match(campo(h,'nota_otro_pago'),/maxLength="500"/i);
 // Un campo inválido dentro de un paso oculto bloquearía el envío sin decir por qué.
 assert.ok(h.indexOf('name="nota_otro_pago"')<h.indexOf('data-paso="revisar"'));
});

// ─── Detalle del pago ───
const vinculo=(creado,movs=[U(7)])=>({data:{banca_conciliaciones:{cuenta_id:U(6),pago_creado_id:creado,banca_conciliacion_movimientos:movs.map(m=>({movimiento_id:m}))}},error:null});
async function detalle(banca,{rol='admin',pago={}}={}){
 const p={id:U(5),fecha:'2026-12-11',monto:100,forma:'transferencia',cuenta_origen:'Banregio ••1234',referencia:'REF',comprobante_ruta:null,rfc_pagador:'AAA010101AAA',anulado_en:null,motivo_anulacion:null,motivo_fuera_de_dia:null,proveedores:{razon_social:'PROVEEDOR',nombre_comercial:null},origen_historico:null,nota_regularizacion:null,creado_en:'2026-12-11T18:00:00Z',nota_boveda:null,origen_fondos:'transferencia',reserva_boveda_id:null,...pago};
 const Pagina=cargar('app/compras/pagos/[id]/page.tsx',{'next/navigation':navegacion,'../acciones':{anularPago(){}},'@/lib/contexto':{obtenerPerfil:async()=>({supabase:base({pagos:{data:p,error:null},banca_conciliacion_documentos:banca}),perfil:{rol}})}}).default;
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

// ─── P&L ───
async function avisosPL(comisiones,facturas){
 const f=(n,x={})=>({id:U(n),sucursal_id:'s',proveedor_id:'banco',uuid:null,uuid_manual:null,rfc_receptor:'AAA010101AAA',total:11.6,tipo:'ingreso',estado:'pagada',subtotal:10,descuento:0,cuenta_pl:'otros',serie:null,folio:`BANCO ${n}`,nombre_emisor:'BANCO',fecha_emision:'2026-12-01',cubre_desde:'2026-12-01',cubre_hasta:'2026-12-01',creado_en:'2026-12-01T18:00:00Z',origen:'manual',factura_conceptos:[],...x});
 const db=base({sucursales:{data:[{id:'s',nombre:'Sucursal'}],error:null},facturas:{data:facturas.map(([n,x])=>f(n,x)),error:null},banca_conciliaciones:comisiones});
 const {datosPL}=cargar('app/finanzas/datos.ts',{'./mermas/datos':{datosMermas:async()=>({filas:[],costos:[],dias:[]})},'@/app/ventas/conciliacion/datos':{leerConciliaciones:async()=>({filas:[]})},'@/app/ventas/rappi/datos':{cargarRappi:async()=>({ordenes:[],catalogo:[],agregador:[]})},'@/app/ventas/uber/datos':{cargarUberMontos:async()=>[]},'@/app/banca/rappi/datos':{leerFinancierosRappi:async()=>[]}});
 const original=console.error,errores=[];console.error=(...a)=>errores.push(a);
 try{const d=await datosPL(db,{desde:'2026-12-01',hasta:'2026-12-01'});return {gasto:d.porSucursal[0].entrada.gastos.otros,duplicados:d.porSucursal[0].avisos.filter(a=>/Posible duplicado/.test(a)),errores}}finally{console.error=original}
}
const deBanca={data:[{factura_creada_id:U(1)},{factura_creada_id:U(2)}],error:null};
test('P&L: varias comisiones de Banca cuentan como gasto sin avisar duplicado',async()=>{
 const r=await avisosPL(deBanca,[[1],[2]]);assert.equal(r.gasto,20);assert.deepEqual(r.duplicados,[]);assert.deepEqual(r.errores,[]);
});
test('P&L: comisiones de Banca junto a un CFDI del banco sí avisan, también si el CFDI salió de convertir una',async()=>{
 assert.match((await avisosPL(deBanca,[[1],[2],[3,{origen:'cfdi',uuid:U(33),folio:'CFDI-9'}]])).duplicados[0],/3 documentos/);
 assert.equal((await avisosPL(deBanca,[[1],[2,{origen:'cfdi',uuid:U(33)}]])).duplicados.length,1);
});
test('P&L: si no se leen las comisiones de Banca carga igual, avisa como antes y deja el error en el registro',async()=>{
 const r=await avisosPL({data:null,error:{message:'column factura_creada_id does not exist',code:'42703'}},[[1],[2]]);
 assert.equal(r.gasto,20);assert.equal(r.duplicados.length,1);assert.equal(r.errores.length,1);assert.match(String(r.errores[0][0]),/comisiones de Banca/);
});
