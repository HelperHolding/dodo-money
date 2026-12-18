const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
function cargar(archivo){
 const codigo=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,mod={exports:{}};
 const req=id=>{if(id==='next/link')return {default:p=>React.createElement('a',{href:p.href,className:p.className,'aria-current':p['aria-current']},p.children)};if(id.startsWith('@/')||id.startsWith('.')){let destino=id.startsWith('@/')?path.resolve(id.slice(2)):path.resolve(path.dirname(archivo),id);if(!path.extname(destino))destino+=fs.existsSync(destino+'.tsx')?'.tsx':'.ts';return cargar(destino)}return require(id)};
 new Function('require','module','exports',codigo)(req,mod,mod.exports);return mod.exports;
}
const {SelectorRazon}=cargar('app/compras/pagos/SelectorRazon.tsx');
const {TarjetaProveedor}=cargar('app/compras/pagos/TarjetaProveedor.tsx');
const {MenuMas}=cargar('app/compras/pagos/MenuMas.tsx');
const razones=[{rfc:'HCM260306B93',razon_social:'HELPER COMERCIALIZADORA MASTER',cuenta:'BBVA ••1234'},{rfc:'CMS230321FI8',razon_social:'COMERCIALIZADORA MASTER SITRU',cuenta:null}];

test('bandeja: la razón social elegida y su cuenta quedan a la vista',()=>{
 const html=renderToStaticMarkup(React.createElement(SelectorRazon,{razones,actual:'HCM260306B93',saldos:new Map([['HCM260306B93',37069.86]]),query:{pestana:'hoy'}}));
 assert.match(html,/Pagas desde <strong>HELPER COMERCIALIZADORA MASTER<\/strong> · BBVA ••1234/);
 assert.match(html,/href="\?pestana=hoy&amp;empresa=CMS230321FI8"/);
 assert.match(html,/aria-current="true"[^>]*>[\s\S]*HELPER/);
});

test('bandeja: sin cuenta configurada se avisa y se liga a Razones sociales',()=>{
 const html=renderToStaticMarkup(React.createElement(SelectorRazon,{razones,actual:'CMS230321FI8',saldos:new Map(),query:{}}));
 assert.match(html,/no tiene cuenta de pagos/);assert.match(html,/href="\/compras\/razones-sociales"/);
});

test('bandeja: una tarjeta por proveedor con un solo botón Pagar',()=>{
 const fila={id:'f1',nombre:'AA1686468',vence_el:'2026-12-20',pago_programado_el:'2026-12-11',formaPrevista:'Transferencia',saldo:2488.23,vencida:false,abonada:false,faltaComplemento:false,monedaOriginal:null,sucursal:'Zapopan-1 La Calma',documentos:[{href:'/compras/facturas/f1/archivo?tipo=pdf',texto:'PDF'}]};
 const grupo={clave:'p1',proveedor:'ABARROTES RAUL',facturas:[fila,{...fila,id:'f2',nombre:'AA2'}],total:4976.46,primeraFecha:'2026-12-11'};
 const html=renderToStaticMarkup(React.createElement(TarjetaProveedor,{grupo,empresa:'HCM260306B93',hoy:'2026-12-11',edita:true}));
 assert.equal((html.match(/>Pagar</g)??[]).length,1);
 assert.match(html,/href="\/compras\/pagos\/nuevo\?proveedor=p1&amp;empresa=HCM260306B93"/);
 assert.match(html,/2 facturas/);assert.match(html,/\$4,976\.46/);assert.match(html,/Zapopan-1 La Calma/);
});

test('bandeja: corporativo no ve el botón Pagar',()=>{
 const grupo={clave:'p1',proveedor:'X',facturas:[],total:0,primeraFecha:'2026-12-11'};
 assert.ok(!renderToStaticMarkup(React.createElement(TarjetaProveedor,{grupo,empresa:'HCM260306B93',hoy:'2026-12-11',edita:false})).includes('>Pagar<'));
});

test('bandeja: sin conPagar (pestaña Complementos) no hay botón Pagar aunque se edite',()=>{
 const grupo={clave:'p1',proveedor:'X',facturas:[],total:0,primeraFecha:'2026-12-11'};
 assert.ok(!renderToStaticMarkup(React.createElement(TarjetaProveedor,{grupo,empresa:'HCM260306B93',hoy:'2026-12-11',edita:true,conPagar:false})).includes('>Pagar<'));
});

test('bandeja: lo menos frecuente vive en el menú Más',()=>{
 const html=renderToStaticMarkup(React.createElement(MenuMas,{edita:true,query:'empresa=HCM260306B93'}));
 for(const t of ['Registrar otro pago','Programar pagos','Compromisos fijos','Reservas de bóveda','Calendario y Excel','Complementos de pago'])assert.match(html,new RegExp(t));
 assert.match(html,/href="\?empresa=HCM260306B93&amp;pestana=calendario"/);
});

test('bandeja: una factura programada en fecha pasada o feriado lleva a reprogramar',()=>{
 const fila={id:'f1',nombre:'BB-22158',vence_el:'2026-12-31',pago_programado_el:'2026-12-04',saldo:266.8,vencida:false,abonada:false,faltaComplemento:false,monedaOriginal:null,sucursal:'Oficina',documentos:[],revisarProgramacion:'Programada el 4/12, ya pasó'};
 const grupo={clave:'p1',proveedor:'GRUPO BEGOSER',facturas:[fila,{...fila,id:'f2',nombre:'BB-2',revisarProgramacion:undefined}],total:533.6,primeraFecha:'2026-12-04'};
 const html=renderToStaticMarkup(React.createElement(TarjetaProveedor,{grupo,empresa:'HCM260306B93',hoy:'2026-12-18',edita:true}));
 assert.equal((html.match(/href="\/compras\/pagos\/programar#revisar"/g)??[]).length,1);
 assert.match(html,/Programada el 4\/12, ya pasó · reprogramar/);
});
