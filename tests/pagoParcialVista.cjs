const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
// Carga el componente con TypeScript al vuelo; la acción del servidor se sustituye por una función vacía.
function cargar(archivo){
 const codigo=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,mod={exports:{}};
 const req=id=>{if(id==='../acciones')return {registrarPago:()=>{}};if(id.startsWith('@/')||id.startsWith('.')){let destino=id.startsWith('@/')?path.resolve(id.slice(2)):path.resolve(path.dirname(archivo),id);if(!path.extname(destino))destino+=fs.existsSync(destino+'.tsx')?'.tsx':'.ts';return cargar(destino)}return require(id)};
 new Function('require','module','exports',codigo)(req,mod,mod.exports);return mod.exports;
}
const {FormPago}=cargar('app/compras/pagos/nuevo/FormPago.tsx');
const factura={id:'f1',nombre:'A-001',saldo:6000,neto:10000,pagado:4000,metodo_pago:'PPD',vence_el:'2026-11-20',pago_programado_el:null,estado:'parcial',bloqueada:null};
const otra={...factura,id:'f2',nombre:'A-002',saldo:1500,neto:1500,pagado:0,metodo_pago:'PUE',estado:'por_pagar'};
const empresa={rfc:'HCM260306B93',nombre:'HELPER COMERCIALIZADORA MASTER',cuenta:'BBVA ••1234'};
const props={proveedorId:'p1',proveedorNombre:'ABARROTES RAUL',empresa,facturas:[factura,otra],forma:'transferencia',hoy:'2026-11-06',dias:[5],reservas:[],reservaInicial:null,solicitud:'s1',bovedas:[],ventas:[],preseleccion:null};
const html=p=>renderToStaticMarkup(React.createElement(FormPago,{...props,...p}));

test('pagar: todas las facturas vienen marcadas por su saldo y el total no se teclea',()=>{
 const h=html();
 assert.match(h,/name="monto"[^>]*type="hidden"[^>]*value="7500"|type="hidden"[^>]*name="monto"[^>]*value="7500"/);
 assert.ok(!/id="monto"/.test(h));
 assert.match(h,/name="aplicar_f1"[^>]*value="6000"|value="6000"[^>]*name="aplicar_f1"/);
 assert.match(h,/Pagar otra cantidad/);
});
test('pagar: la cuenta sale de la razón social y no se escribe',()=>{
 const h=html();
 assert.match(h,/HELPER COMERCIALIZADORA MASTER · BBVA ••1234/);
 assert.ok(!h.includes('name="cuenta_origen"'));
 assert.match(h,/name="referencia"[^>]*required|required[^>]*name="referencia"/);
 assert.match(h,/name="comprobante"[^>]*required|required[^>]*name="comprobante"/);
});
test('pagar: sin cuenta configurada, transferencia no deja continuar',()=>{
 const h=html({empresa:{...empresa,cuenta:null}});
 assert.match(h,/no tiene cuenta de pagos/);
 assert.match(h,/<button[^>]*disabled[^>]*>Revisar y confirmar/);
});
test('pagar: el paso 2 existe oculto con el resumen completo',()=>{
 const h=html();
 assert.match(h,/<div[^>]*hidden[^>]*data-paso="confirmar"|data-paso="confirmar"[^>]*hidden/);
 assert.match(h,/Vas a pagar/);assert.match(h,/ABARROTES RAUL/);assert.match(h,/Confirmar pago/);
});
test('pagar: desde una factura, solo esa viene marcada',()=>{
 const h=html({preseleccion:'f2'});
 assert.match(h,/type="hidden"[^>]*name="monto"[^>]*value="1500"|name="monto"[^>]*type="hidden"[^>]*value="1500"/);
});
test('pagar: la forma habitual del proveedor se propone',()=>{
 assert.match(html({forma:'tarjeta'}),/<option value="tarjeta" selected/);
});
test('pagar: una reserva de bóveda prellena el abono y ofrece fecha para el resto',()=>{
 const reserva={id:'r1',factura_id:'f1',pendiente:2500,sucursal_id:'s1',sucursales:{nombre:'Zapopan'}};
 const h=html({preseleccion:'f1',reservas:[reserva],reservaInicial:'r1'});
 assert.match(h,/Abono · quedan \$3,500\.00 por pagar\./);
 assert.match(h,/name="liquidar_resto"/);
});
test('pagar: una reserva en día que no es de pago pide el motivo extraordinario',()=>{
 const reserva={id:'r1',factura_id:'f1',pendiente:2500,sucursal_id:'s1',sucursales:{nombre:'Zapopan'}};
 const h=html({hoy:'2026-11-07',preseleccion:'f1',reservas:[reserva],reservaInicial:'r1'});
 assert.match(h,/name="motivo_fuera_de_dia"/);
 assert.ok(!html({hoy:'2026-11-06',preseleccion:'f1',reservas:[reserva],reservaInicial:'r1'}).includes('motivo_fuera_de_dia'));
});
test('pagar: la factura y la reserva viajan ocultas para recargar igual tras un error',()=>{
 const reserva={id:'r1',factura_id:'f1',pendiente:2500,sucursal_id:'s1',sucursales:{nombre:'Zapopan'}};
 const h=html({preseleccion:'f1',reservas:[reserva],reservaInicial:'r1'});
 assert.match(h,/name="ctx_factura"[^>]*value="f1"|value="f1"[^>]*name="ctx_factura"/);
 assert.match(h,/name="ctx_reserva"[^>]*value="r1"|value="r1"[^>]*name="ctx_reserva"/);
 assert.ok(!html().includes('ctx_factura'));
});
test('pagar: si la factura preseleccionada no es pagable aquí, se marcan todas las pagables',()=>{
 const h=html({preseleccion:'otra-razon'});
 assert.match(h,/name="monto"[^>]*value="7500"|value="7500"[^>]*name="monto"/);
});
