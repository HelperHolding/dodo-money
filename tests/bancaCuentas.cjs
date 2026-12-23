/** Páginas de Banca con las lecturas simuladas: cuentas, cuenta con panel, direcciones anteriores e importación. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
function cargar(archivo,dobles={}){
 const codigo=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,mod={exports:{}};
 const req=id=>{if(dobles[id])return dobles[id];if(id.endsWith('.css'))return {__esModule:true,default:{}};
  if(id==='next/link')return {__esModule:true,default:({scroll,...p})=>React.createElement('a',p)};
  if(id.startsWith('@/')||id.startsWith('.')){let d=id.startsWith('@/')?path.resolve(id.slice(2)):path.resolve(path.dirname(archivo),id);if(!path.extname(d))d+=fs.existsSync(d+'.tsx')?'.tsx':'.ts';return cargar(d,dobles)}return require(id)};
 new Function('require','module','exports',codigo)(req,mod,mod.exports);return mod.exports;
}
const U=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
class Salto extends Error{constructor(a){super('NEXT_REDIRECT');this.a=a}}
const navegacion={redirect:a=>{throw new Salto(a)},notFound:()=>{throw new Salto('404')},useRouter:()=>({push(){},refresh(){}}),unstable_rethrow(){}};
/** Supabase mínimo: cada tabla responde lo que se le indique, sin importar los filtros. */
const base=tablas=>({from:t=>{const r=tablas[t]??{data:[],error:null},b=new Proxy({},{get:(_,k)=>k==='then'?(ok,no)=>Promise.resolve(r).then(ok,no):()=>b});return b}});
const cuenta=(n,x={})=>({id:U(n),numero:`99999${n}234`,rfc:`RFC${n}`,razon_social:`Empresa ${n}`,moneda:'MXN',ultima_fecha:'2026-12-20',saldo_final:1500.5,importacion_id:U(90),...x});
const destino=async p=>{try{await p}catch(e){if(e instanceof Salto)return e.a;throw e}return null};
const sinViejos=h=>assert.doesNotMatch(h,/vista=(banregio|conciliacion)/);

// ─── /banca ───
const EFECTIVO={filas:[{id:U(31),nombre:'Zapopan-1 La Calma',boveda:43611.52,cajaChica:4062,total:47673.52}],sinEfectivo:['Zapopan-3 Belenes'],boveda:43611.52,cajaChica:4062,total:47673.52};
function inicio({rol='admin',cuentas=[cuenta(1),cuenta(2)],pendientes=new Map([[U(1),7],[U(2),0]]),falla=false,efectivo=EFECTIVO,tablas={}}={}){
 const Pagina=cargar('app/banca/page.tsx',{'next/navigation':navegacion,'@/lib/contexto':{obtenerPerfil:async()=>({supabase:base(tablas),perfil:{rol}})},
  './datos':{leerCuentasBanca:async()=>cuentas,pendientesPorCuenta:async()=>{if(falla)throw Error('No se pudo consultar los movimientos sin categorizar.');return pendientes},leerEfectivo:async()=>efectivo},
  './rappi/datos':{leerFinancierosRappi:async()=>[]},'./rappi/Panel':{PanelFinancieroRappi:p=>`rappi ${p.desde} a ${p.hasta}`},'./rappi/Formulario':{FormularioFinRappi:()=>'importar rappi'},'./rappi/Historial':{HistorialFinRappi:()=>'historial rappi'},
  '@/lib/compras/razonesSociales':{leerRazonesSociales:async()=>[]}}).default;
 return q=>Pagina({searchParams:Promise.resolve(q)});
}
test('inicio: una tarjeta por cuenta con saldo, fecha y pendientes, y las plataformas debajo',async()=>{
 const h=renderToStaticMarkup(await inicio({cuentas:[cuenta(1),cuenta(2),cuenta(3,{saldo_final:null,ultima_fecha:null})],pendientes:new Map([[U(1),7],[U(2),0],[U(3),1]])})({}));
 assert.match(h,new RegExp(`href="/banca/cuentas/${U(1)}"`));assert.match(h,/Empresa 1/);assert.match(h,/••1234/);assert.match(h,/\$1,500\.50/);assert.match(h,/7 sin categorizar/);
 assert.match(h,/Todo categorizado/);assert.match(h,/Sin saldo reportado/);assert.match(h,/Plataformas por liquidar/);
 for(const v of ['rappi','netpay','dlocal'])assert.match(h,new RegExp(`/banca\\?vista=${v}`));sinViejos(h);
});
test('inicio: el efectivo por sucursal va junto al saldo de Banregio con su fecha, sin sumarlos (HD-21)',async()=>{
 const h=renderToStaticMarkup(await inicio({cuentas:[cuenta(1),cuenta(2,{ultima_fecha:'2026-11-17'})]})({}));
 assert.match(h,/En Banregio<\/h2><strong>\$3,001\.00/);assert.match(h,/Reportes del [^<]*17[^<]*20/);assert.match(h,/En efectivo<\/h2><strong>\$47,673\.52/);
 assert.match(h,/Zapopan-1 La Calma/);assert.match(h,/Bóveda<\/dt><dd>\$43,611\.52/);assert.match(h,/Caja chica<\/dt><dd>\$4,062\.00/);
 assert.match(h,/Sin efectivo registrado: Zapopan-3 Belenes/);assert.match(h,/href="\/efectivo"/);assert.doesNotMatch(h,/50,674\.52/);
});
test('inicio: si no se puede leer el efectivo se avisa y las cuentas siguen',async()=>{
 const h=renderToStaticMarkup(await inicio({efectivo:null})({}));
 assert.match(h,/No se pudieron consultar los saldos de efectivo/);assert.doesNotMatch(h,/En efectivo</);assert.match(h,/Empresa 1/);
});
test('efectivo: una lectura fallida da null, no ceros',async()=>{
 const {leerEfectivo}=cargar('app/banca/datos.ts'),suc={data:[{id:U(31),nombre:'La Calma'}],error:null};
 assert.equal(await leerEfectivo(base({saldos_cajas:{data:null,error:{message:'x'}},sucursales:suc})),null);
 assert.equal((await leerEfectivo(base({saldos_cajas:{data:[{sucursal_id:U(31),tipo:'boveda',saldo:'10.50'}],error:null},sucursales:suc}))).total,10.5);
});
test('inicio: importar solo para administración; sin cuentas invita a importar',async()=>{
 assert.match(renderToStaticMarkup(await inicio()({})),/href="\/banca\/importar"/);assert.doesNotMatch(renderToStaticMarkup(await inicio({rol:'corporativo'})({})),/banca\/importar/);
 assert.match(renderToStaticMarkup(await inicio({cuentas:[],pendientes:new Map()})({})),/Importa tu primer reporte/);
 assert.doesNotMatch(renderToStaticMarkup(await inicio({cuentas:[],pendientes:new Map(),rol:'corporativo'})({})),/banca\/importar/);
});
test('inicio: si falla el conteo no se dice que todo está categorizado',async()=>{await assert.rejects(inicio({falla:true})({}),/sin categorizar/);});
test('inicio: las direcciones anteriores llegan a su cuenta, aunque repitan parámetros',async()=>{
 const f=inicio({tablas:{banca_importaciones:{data:{cuenta_id:U(2)},error:null}}});
 assert.equal(await destino(f({vista:'conciliacion',cuenta:U(2),desde:'2026-12-01',hasta:'2026-12-20'})),`/banca/cuentas/${U(2)}?desde=2026-12-01&hasta=2026-12-20`);
 assert.equal(await destino(f({vista:'banregio',importacion:U(50)})),`/banca/cuentas/${U(2)}?pestana=todos`);
 assert.equal(await destino(f({vista:['banregio','x'],cuenta:[U(1),U(2)]})),`/banca/cuentas/${U(1)}?pestana=todos`);
 assert.equal(await destino(f({vista:'conciliacion'})),'/banca');
});
test('inicio: si no se puede leer el reporte de una dirección anterior se avisa; las demás no lo leen',async()=>{
 const f=inicio({tablas:{banca_importaciones:{data:null,error:{message:'x'}}}});
 for(const vista of ['banregio','conciliacion'])await assert.rejects(f({vista,cuenta:U(1),importacion:U(50)}),/No se pudo consultar el reporte solicitado\./);
 assert.match(renderToStaticMarkup(await f({importacion:U(50)})),/Empresa 1/);
});
test('inicio: las tarjetas llevan a cada cuenta el periodo válido',async()=>{
 const h=async q=>renderToStaticMarkup(await inicio()(q)).replaceAll('&amp;','&');
 const p=await h({desde:'2026-12-01',hasta:['2026-12-31','x'],q:'queso',pagina:'3'});for(const n of [1,2])assert.ok(p.includes(`href="/banca/cuentas/${U(n)}?desde=2026-12-01&hasta=2026-12-31"`));
 assert.ok((await h({desde:'2026-02-31',hasta:'2026-12-31'})).includes(`href="/banca/cuentas/${U(1)}?hasta=2026-12-31"`));assert.ok((await h({desde:'x'})).includes(`href="/banca/cuentas/${U(1)}"`));
});
test('inicio: las plataformas conservan su contenido y su regreso',async()=>{
 const r=renderToStaticMarkup(await inicio()({vista:'rappi',desde:['2026-12-01','x'],hasta:'2026-12-20'}));
 assert.match(r,/rappi 2026-12-01 a 2026-12-20/);assert.match(r,/importar rappi/);assert.match(r,/historial rappi/);assert.match(r,/href="\/banca"/);
 assert.doesNotMatch(renderToStaticMarkup(await inicio({rol:'corporativo'})({vista:'rappi'})),/importar rappi/);
 assert.match(renderToStaticMarkup(await inicio()({vista:'rappi',desde:'2026-12-20',hasta:'2026-12-01'})),/fecha inicial/);
 for(const [v,n] of [['netpay','NetPay'],['dlocal','dLocal']])assert.match(renderToStaticMarkup(await inicio()({vista:v})),new RegExp(`Todavía no hay movimientos de ${n}`));
});

// ─── /banca/cuentas/[id] ───
const fila=(n,x={})=>({id:U(n),fecha:'2026-12-15',descripcion:`SPEI ${n}`,referencia:'48213',importe:-100,movimientos:[U(n)],estado:'Sin categorizar',...x});
const importacion={id:U(70),archivo:'diciembre.xlsx',periodo_desde:'2026-12-01',periodo_hasta:'2026-12-20',primera_fecha:'2026-12-02',ultima_fecha:'2026-12-19',nuevos:12,repetidos:3,saldo_final:900};
function detalle({rol='admin',lista={},panel={tipo:'libre'},historial={data:[importacion],error:null}}={}){
 const pedidos=[];
 const Pagina=cargar('app/banca/cuentas/[id]/page.tsx',{'next/navigation':navegacion,'@/lib/contexto':{obtenerPerfil:async()=>({supabase:base({banca_importaciones:historial}),perfil:{rol}})},
  '../../datos':{leerCuentasBanca:async()=>[cuenta(1)],pendientesPorCuenta:async()=>new Map([[U(1),63]])},'./acciones':{confirmarExactas(){}},
  './datos':{leerLista:async(_,c,f)=>{pedidos.push(f);return {filas:[fila(11)],total:1,pagina:f.pagina,rango:{desde:'2026-12-03',hasta:'2026-12-15'},exactas:0,...lista}},leerPanel:async(_,c,m)=>{pedidos.push(m);return panel}},
  './PanelMovimiento':{PanelMovimiento:p=>`PANEL edita=${p.edita} cerrar=${p.cerrar} volver=${p.volver}`}}).default;
 const f=(q={},id=U(1))=>Pagina({params:Promise.resolve({id}),searchParams:Promise.resolve(q)});f.pedidos=pedidos;return f;
}
const ver=async(o,q)=>renderToStaticMarkup(await detalle(o)(q)).replaceAll('&amp;','&');
const buscarTipo=(n,cond)=>{if(!n||typeof n!=='object')return null;if(Array.isArray(n)){for(const x of n){const r=buscarTipo(x,cond);if(r)return r}return null}return cond(n)?n:buscarTipo(n.props?.children,cond)};
test('cuenta: encabezado, pestañas con la actual marcada, conteo y renglón que abre el panel',async()=>{
 const h=await ver({},{pestana:'todos',desde:'2026-12-01'});
 assert.match(h,/Empresa 1/);assert.match(h,/••1234/);assert.match(h,/\$1,500\.50/);assert.match(h,/Sin categorizar · 63/);
 assert.match(h,/aria-current="page"[^>]*>Todos</);assert.equal(h.match(/aria-current="page"/g).length,1);
 assert.match(h,new RegExp(`href="/banca/cuentas/${U(1)}\\?pestana=todos&desde=2026-12-01&mov=${U(11)}"`));assert.match(h,/−?-?\$100\.00/);sinViejos(h);
});
test('cuenta: cada estado usa un tono que existe',async()=>{
 const estados=[['Coincidencia','info'],['Reconocido','aviso'],['Emparejado','exito'],['Categorizado','exito'],['Sin categorizar',null]];
 const h=await ver({lista:{filas:estados.map(([estado],i)=>fila(20+i,{estado})),total:5}},{}),css=fs.readFileSync('app/globals.css','utf8');
 for(const [e,t] of estados){assert.match(h,new RegExp(t?`data-tono="${t}">${e}<`:`class="insignia">${e}<`));if(t)assert.ok(css.includes(`.insignia[data-tono="${t}"]`));}
});
test('cuenta: confirmar exactas manda el rango tal como llegó y se oculta al buscar',async()=>{
 const lista={exactas:4},h=await ver({lista},{hasta:'2026-12-31'});
 assert.match(h,/Confirmar 4 exactas/);assert.match(h,/name="rango_desde" value="2026-12-03"/);assert.match(h,/name="rango_hasta" value="2026-12-15"/);assert.match(h,/name="volver" value="hasta=2026-12-31"/);
 assert.doesNotMatch(await ver({lista},{q:'queso'}),/Confirmar 4/);assert.doesNotMatch(await ver({lista,rol:'corporativo'},{}),/Confirmar 4/);assert.doesNotMatch(await ver({},{}),/exactas/);
});
test('cuenta: corporativo consulta y descarga, sin importar ni editar',async()=>{
 const h=await ver({rol:'corporativo'},{mov:U(11)});
 assert.doesNotMatch(h,/banca\/importar/);assert.match(h,/PANEL edita=false/);assert.match(h,new RegExp(`/banca/importaciones/${U(70)}/archivo`));assert.match(h,/12 nuevos/);assert.match(h,/\$900\.00/);
});
test('cuenta: el panel lleva la clave del movimiento y cierra a la lista con sus filtros',async()=>{
 const f=detalle(),r=await f({q:'queso',mov:U(11)}),p=buscarTipo(r,n=>n.props?.datos&&n.props?.solicitud);
 assert.equal(p.key,U(11));assert.equal(p.props.cerrar,`/banca/cuentas/${U(1)}?q=queso`);assert.equal(p.props.volver,'q=queso');assert.match(p.props.solicitud,/^[a-f\d-]{36}$/);
 assert.match(renderToStaticMarkup(r),/aria-current="true"/);
});
test('cuenta: un movimiento ajeno se dice y un id inválido se ignora',async()=>{
 assert.match(await ver({panel:null},{mov:U(99)}),/no es de esta cuenta/);const f=detalle();assert.doesNotMatch(renderToStaticMarkup(await f({mov:'x'})),/PANEL|no es de esta cuenta/);assert.equal(f.pedidos.length,1);
});
test('cuenta: parámetros repetidos no rompen la página',async()=>{
 const f=detalle(),h=renderToStaticMarkup(await f({pestana:['todos','x'],q:['a','b'],mov:[U(11),U(12)],ok:['Movimiento guardado.','otro'],desde:['2026-12-01','x'],pagina:['2','3']}));
 assert.match(h,/Movimiento guardado\./);assert.match(h,/PANEL/);assert.deepEqual(f.pedidos.find(x=>x.pestana),{pestana:'todos',desde:'2026-12-01',hasta:'',q:'a',pagina:2});assert.ok(f.pedidos.includes(U(11)));
});
test('cuenta: vacíos según la pestaña y los filtros',async()=>{
 const lista={filas:[],total:0,rango:null};
 assert.match(await ver({lista},{}),/Todo categorizado/);assert.match(await ver({lista},{q:'x'}),/Sin movimientos con estos filtros/);
 for(const pestana of ['categorizados','todos'])assert.doesNotMatch(await ver({lista},{pestana}),/Todo categorizado/);
 const mal=await ver({lista},{desde:'2026-12-20',hasta:'2026-12-01'});assert.match(mal,/fecha inicial/);assert.doesNotMatch(mal,/Sin movimientos con/);
});
test('cuenta: páginas de 50 con la página real',async()=>{
 const h=await ver({lista:{total:120,pagina:2}},{pagina:'9'});assert.match(h,/Página 2 de 3/);assert.match(h,/Anterior/);assert.match(h,/pagina=3"/);
});
test('cuenta: si falla el historial se avisa ahí y la lista sigue',async()=>{
 const h=await ver({historial:{data:null,error:{message:'x'}}},{});assert.match(h,/No se pudo consultar el historial/);assert.match(h,/SPEI 11/);
});
test('cuenta: inexistente o inválida responde 404',async()=>{
 assert.equal(await destino(detalle()({},U(5))),'404');assert.equal(await destino(detalle()({},'../x')),'404');
});

// ─── Importar y Flujo ───
test('importar: corporativo vuelve a Banca y el enlace también',async()=>{
 const p=rol=>cargar('app/banca/importar/page.tsx',{'next/navigation':navegacion,'./acciones':{},'@/lib/contexto':{obtenerPerfil:async()=>({perfil:{rol}})}}).default();
 assert.equal(await destino(p('corporativo')),'/banca');const h=renderToStaticMarkup(await p('admin'));assert.match(h,/href="\/banca"[^>]*>Volver a Banca</);sinViejos(h);
});
test('importar: al guardar se va a la cuenta del reporte; si no se sabe cuál, a Banca',async()=>{
 const reporte={rfc:'RFC1',cuenta:'1',clabe:'2',primeraFecha:'2026-12-01',ultimaFecha:'2026-12-02',movimientos:[{fecha:'2026-12-01',huella:'h'}]};
 const guardar=async importaciones=>{
  const a=cargar('app/banca/importar/acciones.ts',{'next/cache':{revalidatePath(){}},'@/lib/banca/banregio':{leerBanregio:()=>reporte},'@/lib/ventas/xlsx':{leerHojas:()=>[]},
   '@/lib/compras/razonesSociales':{leerRazonesSociales:async()=>[{rfc:'RFC1',activa:true,razon_social:'E',razon_social_sucursales:[]}]},
   '@/lib/contexto':{obtenerPerfil:async()=>({supabase:{...base({banca_cuentas:{data:null,error:null},banca_importaciones:importaciones}),rpc:async()=>({data:U(70),error:null})},perfil:{rol:'admin'}})}});
  const fd=()=>{const f=new FormData();f.set('archivo',new File(['x'],'r.xlsx'));return f},r=await a.revisarBanregio(fd()),g=fd();
  g.set('sha_revisado',r.revision.sha);g.set('sucursal_revisada','');g.set('confirmar','si');g.set('solicitud',U(1));return a.guardarBanregio(g)};
 const r=await guardar({data:{cuenta_id:U(1)},error:null});assert.equal(r.tipo,'guardado');assert.match(r.destino,new RegExp(`^/banca/cuentas/${U(1)}\\?ok=`));assert.match(decodeURIComponent(r.destino),/1\+movimiento\+nuevo/);
 assert.match((await guardar({data:null,error:{message:'x'}})).destino,/^\/banca\?ok=/);
});
test('flujo: el enlace lleva a la cuenta del filtro con sus fechas, o a Banca, también con fechas, si hay varias',async()=>{
 const flujo={porConciliar:{n:3,entradas:1,salidas:-1},diferencia:0};
 const ver=async(cuentas,q)=>renderToStaticMarkup(await cargar('app/finanzas/flujo/page.tsx',{'@/lib/contexto':{obtenerPerfil:async()=>({supabase:{}})},'@/app/banca/datos':{leerCuentasBanca:async()=>cuentas},'./TablaFlujo':{TablaFlujo:()=>null,TablaFlujoComparativo:()=>null},
  './datos':{cargarFlujo:async()=>({mes:{flujo,desde:'2026-12-01',hasta:'2026-12-31',etiqueta:'dic'},columnas:[{desde:'2026-01-01'}],total:{flujo},primerMes:null})}}).default({searchParams:Promise.resolve(q)})).replaceAll('&amp;','&');
 assert.match(await ver([cuenta(1)],{}),new RegExp(`/banca/cuentas/${U(1)}\\?desde=2026-12-01&hasta=2026-12-31">Categorizar en Banca`));
 assert.match(await ver([cuenta(1),cuenta(2)],{}),/href="\/banca\?desde=2026-12-01&hasta=2026-12-31">Categorizar/);assert.match(await ver([cuenta(1),cuenta(2)],{rfc:'RFC2',vista:'comparativo'}),new RegExp(`/banca/cuentas/${U(2)}\\?desde=2026-01-01`));
 sinViejos(await ver([cuenta(1)],{}));
});
