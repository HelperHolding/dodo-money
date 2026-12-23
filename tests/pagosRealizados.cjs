/** Pagos realizados: la lista de todos los pagos, la dirección anterior y «Pagado este mes» con el saldo a favor. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
function cargar(archivo,dobles={},cache=new Map()){
 if(cache.has(archivo))return cache.get(archivo).exports;
 const mod={exports:{}};cache.set(archivo,mod);
 const codigo=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const req=id=>{if(dobles[id])return dobles[id];if(id==='next/link')return {__esModule:true,default:({scroll,...p})=>React.createElement('a',p)};
  if(id.endsWith('.css'))return {};
  if(id.startsWith('@/')||id.startsWith('.')){let d=id.startsWith('@/')?path.resolve(id.slice(2)):path.resolve(path.dirname(archivo),id);if(!path.extname(d))d+=fs.existsSync(d+'.tsx')?'.tsx':'.ts';return cargar(d,dobles,cache)}return require(id)};
 new Function('require','module','exports',codigo)(req,mod,mod.exports);return mod.exports;
}
const U=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
class Salto extends Error{constructor(a){super('NEXT_REDIRECT');this.a=a}}
const navegacion={redirect:a=>{throw new Salto(a)},notFound:()=>{throw new Salto('404')},useRouter:()=>({}),usePathname:()=>'',useSearchParams:()=>new URLSearchParams()};
const base=(tablas,mas={})=>({...mas,from:t=>{const r=tablas[t]??{data:[],error:null},b=new Proxy({},{get:(_,k)=>k==='then'?(ok,no)=>Promise.resolve(r).then(ok,no):()=>b});return b}});
const dobles=(supabase,rol='admin')=>({'next/navigation':navegacion,'@/lib/contexto':{obtenerPerfil:async()=>({supabase,perfil:{rol}})}});
/** Ejecuta y devuelve lo que se escribió en console.error, sin ensuciar la salida. */
async function callando(f){const antes=console.error,errores=[];console.error=(...a)=>errores.push(a);try{return {valor:await f(),errores}}finally{console.error=antes}}

const PAGINA={total:120,suma:1300,pagina:2,filas:[
 {id:U(1),fecha:'2026-12-11',proveedor:'QUESOS',referencia:'R-1',forma:'transferencia',monto:1300,a_favor:50,disponible:20,anulado:false,emparejado:false,facturas:[{id:U(7),serie:'F',folio:'778',uuid:null}]},
 {id:U(2),fecha:'2026-11-06',proveedor:'OTRO',referencia:null,forma:'efectivo',monto:10,a_favor:0,disponible:0,anulado:true,emparejado:null,facturas:[]}]};
async function ver(consulta,respuesta,{tablas={},rol}={}){
 const rpcs=[],supabase=base(tablas,{rpc:async(n,a)=>{rpcs.push([n,a]);return respuesta}});
 const Pagina=cargar('app/compras/pagos/realizados/page.tsx',dobles(supabase,rol)).default;
 const {valor,errores}=await callando(async()=>renderToStaticMarkup(await Pagina({searchParams:Promise.resolve(consulta)})));
 return {html:valor,rpcs,errores};
}

test('realizados: manda los filtros a la base y pinta cada renglón',async()=>{
 const {html,rpcs}=await ver({q:'luz',estado:'saldo',pagina:'2'},{data:PAGINA,error:null});
 assert.deepEqual(rpcs[0],['buscar_pagos',{p_filtros:{q:'luz',desde:'',hasta:'',proveedor:'',empresa:'',forma:'',estado:'saldo'},p_pagina:2}]);
 assert.match(html,/120 pagos/);assert.match(html,/title="QUESOS"[^>]*>QUESOS</);assert.match(html,/\$1,300\.00/);assert.match(html,new RegExp(`href="/compras/pagos/${U(1)}"`));
 assert.match(html,new RegExp(`href="/compras/facturas/${U(7)}"`));assert.match(html,/A favor \$20\.00/);assert.match(html,/Sin emparejar/);assert.match(html,/Anulado/);
 assert.match(html,/Página 2 de 3/);assert.match(html,/q=luz&amp;estado=saldo&amp;pagina=3/);
});
test('realizados: si la base falla avisa y no dice que no hay pagos',async()=>{
 const {html,errores}=await ver({},{data:null,error:{message:'x'}});
 assert.match(html,/role="alert"/);assert.doesNotMatch(html,/No hay pagos/);assert.equal(errores.length,1);
});
test('realizados: sin resultados lo dice según haya filtros',async()=>{
 const vacia={data:{total:0,suma:0,pagina:1,filas:[]},error:null};
 assert.match((await ver({},vacia)).html,/No hay pagos registrados/);
 assert.match((await ver({q:'luz'},vacia)).html,/No hay pagos con estos filtros/);
});
test('realizados: fechas al revés avisan sin consultar',async()=>{
 const {html,rpcs}=await ver({desde:'2026-12-31',hasta:'2026-12-01'},{data:PAGINA,error:null});
 assert.equal(rpcs.length,0);assert.match(html,/fecha inicial/);
});
test('realizados: si fallan los proveedores la lista sigue, avisa y no pierde el proveedor elegido',async()=>{
 const {html,errores}=await ver({proveedor:U(3)},{data:PAGINA,error:null},{tablas:{proveedores:{data:null,error:{message:'x'}}}});
 assert.match(html,/120 pagos/);assert.match(html,/role="alert"[\s\S]*filtro de proveedor está incompleto/);
 assert.match(html,new RegExp(`<option value="${U(3)}" selected="">`));assert.equal(errores.length,1);
});
test('realizados: solo quien edita Compras ve «Registrar pago»',async()=>{
 const respuesta={data:PAGINA,error:null};
 assert.match((await ver({},respuesta)).html,/href="\/compras\/pagos\/nuevo"/);
 assert.doesNotMatch((await ver({},respuesta,{rol:'corporativo'})).html,/href="\/compras\/pagos\/nuevo"/);
});

const HOY='2026-12-22',RFC='AAA010101AA1';
const paginaPagos=supabase=>cargar('app/compras/pagos/page.tsx',{...dobles(supabase),'@/lib/formato':{...cargar('lib/formato.ts'),hoyCalendarioMX:()=>HOY}}).default;
async function abrirPagos(consulta){
 try{await paginaPagos(base({}))({searchParams:Promise.resolve(consulta)})}catch(e){if(e instanceof Salto)return e.a;throw e}
}
test('pagos: la dirección anterior lleva a los pagos del mes y conserva filtros',async()=>{
 assert.equal(await abrirPagos({pestana:'pagado',empresa:RFC,proveedor:U(3),sucursal:U(4)}),
  `/compras/pagos/realizados?desde=2026-12-01&hasta=2026-12-22&proveedor=${U(3)}&empresa=${RFC}`);
});

async function verPagos(consulta,pagos){
 const supabase=base({razones_sociales:{data:[{rfc:RFC,razon_social:'EMPRESA',principal:true,activa:true,cuenta_banco:null,cuenta_terminacion:null}],error:null},pagos});
 return renderToStaticMarkup(await paginaPagos(supabase)({searchParams:Promise.resolve(consulta)}));
}
const aFavor={data:[{id:U(1),fecha:'2026-12-11',a_favor:50,anulado_en:null,proveedor_id:U(2),rfc_pagador:RFC}],error:null};
const pagadoEsteMes=html=>html.match(/<a[^>]*>(?:(?!<\/a>).)*Pagado este mes(?:(?!<\/a>).)*<\/a>/)[0];
test('pagos: «Pagado este mes» suma lo que quedó a favor y lleva a los pagos del mes de esa razón social',async()=>{
 const html=await verPagos({},aFavor),indicador=pagadoEsteMes(html);
 assert.match(indicador,/\$50\.00/);assert.match(indicador,/1 pago</);
 assert.match(indicador,new RegExp(`href="/compras/pagos/realizados\\?desde=2026-12-01&amp;hasta=2026-12-22&amp;empresa=${RFC}"`));
 assert.match(html,/href="\/compras\/pagos\/realizados"[^>]*>Pagos realizados</,'la predeterminada no la eligió la persona');
});
test('pagos: «Pagos realizados» conserva solo la razón social que la persona eligió',async()=>{
 const liga=async empresa=>(await verPagos({empresa},aFavor)).match(/href="([^"]*)"[^>]*>Pagos realizados</)[1];
 assert.equal(await liga(RFC.toLowerCase()),`/compras/pagos/realizados?empresa=${RFC}`);assert.equal(await liga('BBB010101BB1'),'/compras/pagos/realizados');
});
test('pagos: cambiar de pestaña no fija una razón social que nadie eligió',async()=>{
 // El selector de razón social sí la lleva: ahí es donde se elige.
 const pestanas=async consulta=>[...(await verPagos(consulta,aFavor)).replace(/<nav[^>]*aria-label="Pagar desde"[^>]*>.*?<\/nav>/s,'').matchAll(/href="(\?[^"]*pestana=[^"]*)"/g)].map(m=>m[1]);
 const sin=await pestanas({}),con=await pestanas({empresa:RFC});
 assert.doesNotMatch(await verPagos({},aFavor),/<input[^>]*name="empresa"/,'tampoco al filtrar');
 assert.ok(sin.length>=3);assert.ok(sin.every(h=>!h.includes('empresa=')),sin[0]);assert.ok(con.length>=3&&con.every(h=>h.includes(`empresa=${RFC}`)));
});
test('pagos: con sucursal elegida el saldo a favor no cuenta y se aclara qué trae la lista',async()=>{
 const NOTA=/La lista muestra los pagos completos de todas las sucursales\./,con=pagadoEsteMes(await verPagos({sucursal:'oficina'},aFavor));
 assert.match(con,/\$0\.00/);assert.match(con,NOTA);assert.doesNotMatch(await verPagos({},aFavor),NOTA);
});
test('pagos: si no se pueden leer los pagos la página falla, no muestra un total incompleto',async()=>{
 await assert.rejects(verPagos({},{data:null,error:{message:'sin conexión a pagos',code:'42501'}}),/pagos/);
});
