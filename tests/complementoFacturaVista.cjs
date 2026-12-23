/** HD-28: subir el complemento desde la factura y cómo se muestra. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
function cargar(archivo,dobles={},cache=new Map()){
 if(cache.has(archivo))return cache.get(archivo).exports;
 const mod={exports:{}};cache.set(archivo,mod);
 const codigo=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const req=id=>{if(dobles[id])return dobles[id];if(id==='next/link')return {__esModule:true,default:p=>React.createElement('a',p)};
  if(id.startsWith('@/')||id.startsWith('.')){let d=id.startsWith('@/')?path.resolve(id.slice(2)):path.resolve(path.dirname(archivo),id);if(!path.extname(d))d+=fs.existsSync(d+'.tsx')?'.tsx':'.ts';return cargar(d,dobles,cache)}return require(id)};
 new Function('require','module','exports',codigo)(req,mod,mod.exports);return mod.exports;
}
const F='6F2D9A2B-1C3E-4F5A-8B7C-9D0E1F2A3B4C',OTRA='11111111-2222-3333-4444-555555555555',U='CCCCCCCC-DDDD-EEEE-FFFF-000000000000';
const XML=`<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" Fecha="2026-12-12T09:00:00" SubTotal="0" Moneda="XXX" Total="0" TipoDeComprobante="P"><cfdi:Emisor Rfc="LBA010203AB1" Nombre="LACTEOS" RegimenFiscal="601"/><cfdi:Receptor Rfc="DPM010203XY9" UsoCFDI="CP01"/><cfdi:Complemento><pago20:Pagos Version="2.0"><pago20:Pago FechaPago="2026-12-11T12:00:00" FormaDePagoP="03" MonedaP="MXN" Monto="500"><pago20:DoctoRelacionado IdDocumento="${F}" NumParcialidad="1" ImpPagado="500" ImpSaldoInsoluto="0"/></pago20:Pago></pago20:Pagos><tfd:TimbreFiscalDigital UUID="${U}"/></cfdi:Complemento></cfdi:Comprobante>`;
async function subir({rol='admin',uuid=F,pdf=null,error=null,previo=null}={}){
 const rpcs=[],subidos=[],borrados=[];
 const tabla=t=>{const una={facturas:{uuid},complementos_pago:previo}[t]??null,varias=t==='razones_sociales'?[{rfc:'DPM010203XY9',activa:true}]:[{serie:'A',folio:'9122',uuid:F}];
  const b=new Proxy({},{get:(_,k)=>k==='then'?(ok,no)=>Promise.resolve({data:varias,error:null}).then(ok,no):k==='maybeSingle'?async()=>({data:una,error:null}):()=>b});return b};
 const supabase={from:tabla,rpc:async(n,a)=>{rpcs.push([n,a]);return {data:error?null:'id',error}},
  storage:{from:()=>({upload:async r=>{subidos.push(r);return {error:null}},remove:async r=>{borrados.push(...r);return {error:null}}})}};
 const {subirComplementoFactura}=cargar('app/compras/pagos/acciones.ts',{'next/cache':{revalidatePath(){}},'next/navigation':{redirect(){},notFound(){}},'@/lib/contexto':{obtenerPerfil:async()=>({supabase,perfil:{rol}})}});
 const fd=new FormData();fd.set('factura_id','f1');fd.set('xml',new File([XML],'rep.xml',{type:'text/xml'}));if(pdf)fd.set('pdf',pdf);
 return {r:await subirComplementoFactura(null,fd),rpcs,subidos,borrados};
}
const PDF=()=>new File(['x'],'rep.pdf',{type:'application/pdf'});

test('sube XML y PDF y manda los datos del pago de la factura',async()=>{
 const x=await subir({pdf:PDF()});assert.equal(x.r.ok,true,x.r.texto);
 assert.equal(x.rpcs[0][0],'registrar_complemento');const c=x.rpcs[0][1].p_complemento;
 assert.deepEqual(c.documentos,[{uuid:F,monto_pagado:500,parcialidad:1,saldo_insoluto:0,fecha_pago:'2026-12-11',forma_pago:'03'}]);
 assert.match(c.pdf_ruta,new RegExp(`^complementos/${U}/.+\\.pdf$`));assert.equal(x.rpcs[0][1].p_xml,`complementos/${U}.xml`);
 assert.equal('pdf_ruta' in (await subir()).rpcs[0][1].p_complemento,false);
});
test('no guarda nada si el XML es de otra factura, ya existe, el PDF no sirve o no es admin',async()=>{
 for(const [caso,texto] of [[{uuid:OTRA},/no es de esta factura; no se guardó\. Ampara A9122/],[{previo:{id:'x'}},/ya se registró/],[{pdf:new File(['x'],'a.png',{type:'image/png'})},/debe ser un archivo PDF/],
  [{rol:'corporativo'},/./],[{uuid:null},/no tiene folio fiscal/]]){
  const x=await subir(caso);assert.equal(x.r.ok,false);assert.match(x.r.texto,texto);assert.equal(x.rpcs.length,0);assert.equal(x.subidos.length,0);
 }
});
test('si la base rechaza, borra el PDF; si se corta la conexión, lo conserva',async()=>{
 const no=await subir({pdf:PDF(),error:{code:'P0001',message:'No'}});assert.equal(no.r.ok,false);assert.equal(no.borrados.length,1);assert.match(no.borrados[0],/\.pdf$/);
 assert.equal((await subir({pdf:PDF(),error:{code:'',message:'fetch failed'}})).borrados.length,0);
});

const {ComplementosFactura}=cargar('app/compras/facturas/ComplementosFactura.tsx',{'../pagos/acciones':{subirComplementoFactura(){},subirPdfDeComplemento(){}}});
const amparo={id:1,monto_pagado:500,parcialidad:1,saldo_insoluto:0,fecha_pago:'2026-12-11',forma_pago:'03',complemento:{id:'c',uuid:U,fecha:'2026-12-11',xml_ruta:'x',pdf_ruta:null},urlXml:'https://x/xml',urlPdf:null};
const pintar=p=>renderToStaticMarkup(React.createElement(ComplementosFactura,{factura:{id:'f1',proveedor_id:'p1',rfc_receptor:'DPM010203XY9',moneda:'MXN'},amparos:[],estado:{tipo:'sin_pagos',falta:0},revision:{avisos:[],porRegistrar:null},edita:true,puedeSubir:true,...p}));
test('vista: falta con monto y formulario para admin; consulta sin subir',()=>{
 const falta=pintar({estado:{tipo:'falta',falta:500}});assert.match(falta,/Falta<\/span>[^<]*\$500\.00/);assert.match(falta,/Subir complemento/);
 const consulta=pintar({amparos:[amparo],estado:{tipo:'recibido',falta:0},edita:false,puedeSubir:false,revision:{avisos:['Aviso X'],porRegistrar:{fecha:'2026-12-11',monto:500}}});
 assert.match(consulta,/Recibido/);assert.match(consulta,/Ver XML/);assert.match(consulta,/Transferencia \(03\)/);assert.match(consulta,/Aviso X/);assert.doesNotMatch(consulta,/<form|Ver PDF|Registrar pago/);
});
test('vista: ofrece registrar el pago con los datos del complemento; un error de lectura no dice «Falta»',()=>{
 const v=pintar({amparos:[amparo],estado:{tipo:'recibido',falta:0},revision:{avisos:[],porRegistrar:{fecha:'2026-12-11',monto:500}}});
 assert.match(v,/pagos\/nuevo\?proveedor=p1&amp;empresa=DPM010203XY9&amp;factura=f1&amp;fecha=2026-12-11&amp;monto=500/);
 const e=pintar({amparos:null});assert.match(e,/No se pudieron consultar/);assert.doesNotMatch(e,/Falta|<form/);
});
