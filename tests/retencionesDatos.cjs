/** Retenciones: qué lee la pantalla (y el Excel) de pagos y de saldo a favor aplicado. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
function cargar(archivo){
 const codigo=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,mod={exports:{}};
 const req=id=>{if(!id.startsWith('@/')&&!id.startsWith('.'))return require(id);const d=id.startsWith('@/')?path.resolve(id.slice(2)):path.resolve(path.dirname(archivo),id);return cargar(path.extname(d)?d:d+'.ts')};
 new Function('require','module','exports',codigo)(req,mod,mod.exports);return mod.exports;
}
const {cargarRetenciones}=cargar('app/finanzas/retenciones/datos.ts');
/** Supabase simulado que sí filtra, también por columnas de la relación. */
const valor=(x,k)=>k.split('.').reduce((o,p)=>o?.[p],x)??null;
const cliente=tablas=>({from:t=>{let filas=[...(tablas[t]??[])];const b={then:(ok,mal)=>Promise.resolve({data:filas,error:null}).then(ok,mal)};
 for(const k of ['select','order','range','returns'])b[k]=()=>b;
 b.eq=b.is=(k,v)=>{filas=filas.filter(x=>valor(x,k)===v);return b};b.neq=(k,v)=>{filas=filas.filter(x=>valor(x,k)!==v);return b};return b}});
const factura=(n,x={})=>({id:`f${n}`,serie:'A',folio:String(n),uuid:null,total:1000,tipo:'ingreso',estado:'pagada',retencion_iva:100,retencion_isr:50,proveedores:{razon_social:'ARRENDADOR',nombre_comercial:null,rfc:'AAA010101AAA'},...x});
const saldo=(n,x={})=>({id:`s${n}`,monto:500,fecha:'2026-12-10',pago_id:'p1',quitada_en:null,facturas:factura(n),...x});

test('retenciones: cuentan los pagos y el saldo aplicado vigente en el mes de la aplicación; lo quitado y lo cancelado no',async()=>{
 const meses=await cargarRetenciones(cliente({
  pago_aplicaciones:[{pago_id:'p1',monto:1000,pagos:{fecha:'2026-11-20',anulado_en:null},facturas:factura(1)},{pago_id:'p2',monto:1000,pagos:{fecha:'2026-11-21',anulado_en:'2026-11-22'},facturas:factura(2)}],
  saldo_aplicaciones:[saldo(3),saldo(4,{quitada_en:'2026-12-11T00:00:00Z'}),saldo(5,{facturas:factura(5,{estado:'cancelada'})}),saldo(6,{pago_id:null})]}),'2026-12-22');
 assert.deepEqual(meses.map(m=>[m.mes,m.iva,m.isr,m.renglones.map(r=>r.facturaId)]),[['2026-12',100,50,['f3','f6']],['2026-11',100,50,['f1']]]);
 assert.deepEqual(meses[0].renglones.map(r=>[r.fecha,r.enlace]),[['2026-12-10','/compras/pagos/p1'],['2026-12-10','/compras/facturas/f6']]);
});
