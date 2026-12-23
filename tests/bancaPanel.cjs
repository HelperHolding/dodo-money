/** Panel del movimiento (lo que se ve) y sus acciones de servidor (lo que se manda a la base), con las lecturas simuladas. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
function cargar(archivo,dobles={}){
 const codigo=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,mod={exports:{}};
 const req=id=>{if(dobles[id])return dobles[id];if(id.endsWith('.css'))return {default:{}};if(id==='next/link')return {default:p=>React.createElement('a',{href:p.href,className:p.className,'aria-current':p['aria-current']},p.children)};if(id.startsWith('@/')||id.startsWith('.')){let destino=id.startsWith('@/')?path.resolve(id.slice(2)):path.resolve(path.dirname(archivo),id);if(!path.extname(destino))destino+=fs.existsSync(destino+'.tsx')?'.tsx':'.ts';return cargar(destino,dobles)}return require(id)};
 new Function('require','module','exports',codigo)(req,mod,mod.exports);return mod.exports;
}
const {PanelMovimiento}=cargar('app/banca/cuentas/[id]/PanelMovimiento.tsx',{'next/navigation':{useRouter:()=>({push(){},refresh(){}}),unstable_rethrow(){}},'./acciones':{guardarMovimiento(){},deshacerMovimiento(){}}});
const mov=(id,x={})=>({id,fecha:'2026-12-15',fila:1,descripcion:'SPEI QUESOS',referencia:'48213',cargo:100,abono:0,...x});
const libre={tipo:'libre',elegido:'m',sugerencia:null,movimientos:[mov('m')],proveedores:[{id:'p',nombre:'Quesos',activo:true},{id:'baja',nombre:'Dado de baja',activo:false}],proveedorSugerido:'p',proveedorBanco:null,
 facturas:[{id:'f',proveedor_id:'p',serie:null,folio:'77',uuid:null,saldo:100,vence_el:'2026-12-20'}],sucursales:[],admiteOficina:true,candidatos:[],ordenes:[],saldosFavor:{}};
const com=mov('m',{descripcion:'*Com. por SPEI',cargo:10}),iva=mov('i',{descripcion:'*IVA de Com. por SPEI',cargo:1.6});
const comision={...libre,movimientos:[com,iva],proveedorSugerido:null,proveedorBanco:'b',proveedores:[...libre.proveedores,{id:'b',nombre:'Banregio',activo:true}],
 sugerencia:{tipo:'comision_bancaria',movimientos:['m','i'],movimientoIva:'i',documentos:[],concepto:'comisiones_bancarias',diferencia:null,exacta:false,nota:'Comisión bancaria.'}};
const pintar=(datos,edita=true)=>renderToStaticMarkup(React.createElement(PanelMovimiento,{datos,cuentaId:'c',edita,cerrar:'/banca/cuentas/c',volver:'',solicitud:'s'}));
const campo=(h,name)=>h.match(new RegExp(`<select[^>]*name="${name}"[\\s\\S]*?</select>`))?.[0]??'';
const oculto=(h,name)=>h.match(new RegExp(`<input type="hidden" name="${name}" value="([^"]*)"`))?.[1];

test('panel: avisa de un pago parecido a ±7 días, aunque sea de otro proveedor',()=>{const c=(fecha,monto)=>pintar({...libre,candidatos:[{clave:'pago:z',texto:'Harinas',fecha,monto}]});
 assert.match(c('2026-12-08',100),/Ya hay un pago.*Harinas/);assert.ok(!c('2026-12-07',100).includes('Ya hay un pago'));assert.ok(!c('2026-12-15',99).includes('Ya hay un pago'));});
test('panel: corporativo consulta sin formularios',()=>{assert.ok(!pintar(libre,false).includes('<form'));assert.ok(!pintar(hecho(),false).includes('<form'));});
const hecho=(x={})=>({tipo:'hecho',liberadas:{pago:[],saldo:[]},movimientos:libre.movimientos,conciliacion:{id:'k',tipo:'gasto',concepto:'servicios',nota:'',diferencia:0,creado_en:'2026-12-16T00:00:00Z',pago_creado_id:'pg',factura_creada_id:'fx',perfiles:{nombre:'Ana'},banca_conciliacion_documentos:[],...x}});
test('panel: lo hecho enlaza al pago y permite deshacer',()=>{const h=pintar(hecho());
 assert.match(h,/\/compras\/pagos\/pg/);assert.match(h,/\/compras\/facturas\/fx/);assert.match(h,/Deshacer/);assert.match(h,/CFDI, la factura se conserva por pagar/);});
test('panel: deshacer un emparejado no promete borrar nada',()=>{const h=pintar(hecho({tipo:'pago_proveedor',pago_creado_id:null,factura_creada_id:null,banca_conciliacion_documentos:[{tipo_documento:'pago',pago_id:'viejo',lote:null,monto:-100,ventas_dia:null}]}));
 assert.match(h,/\/compras\/pagos\/viejo/);assert.match(h,/no se borra ningún documento/);assert.ok(!h.includes('CFDI'));});
test('panel: comisión con su IVA, proveedor del banco a la vista y corregible',()=>{const h=pintar(comision);
 assert.match(campo(h,'proveedor'),/value="b" selected/);assert.ok(!campo(h,'proveedor').includes('Dado de baja'));
 assert.deepEqual([oculto(h,'movimientos'),oculto(h,'movimiento_iva')],['m,i','i']);assert.match(h,/pagado de \$11\.60\. En el P&amp;L entran \$10\.00/);});
test('panel: Oficina solo cuando la razón social la admite',()=>{const s=[{id:'s1',nombre:'Centro'},{id:'s2',nombre:'Zapopan'}],f=x=>campo(pintar({...comision,...x}),'sucursal');
 const con=f({sucursales:s});assert.match(con,/<option value="" selected="">Oficina/);assert.ok(!/<select[^>]*required/.test(con));
 const sin=f({sucursales:s,admiteOficina:false});assert.ok(!sin.includes('Oficina'));assert.match(sin,/<select[^>]*required/);assert.match(sin,/<option value="" selected="">Elige/);
 assert.match(f({sucursales:s.slice(0,1),admiteOficina:false}),/value="s1" selected/);});
test('panel: la nota de la sugerencia se ve',()=>{
 assert.match(pintar({...comision,movimientos:[iva],elegido:'i',sugerencia:{...comision.sugerencia,movimientos:['i'],movimientoIva:undefined,nota:'IVA de comisión sin su comisión del día: revisa antes de guardar.'}}),/IVA de comisión sin su comisión del día/);});
test('panel: un traspaso reconocido como «otro» dice que queda fuera del flujo',()=>{
 const s=c=>pintar({...libre,sugerencia:{tipo:'sin_documento',movimientos:['m'],documentos:[],concepto:c,diferencia:null,exacta:false,nota:'x'}});
 assert.match(s('traspaso_interno'),/fuera del Flujo de efectivo/);assert.match(campo(s('marketing'),'concepto_flujo'),/value="marketing" selected/);});
test('panel: la sugerencia con documento abre en Emparejar, marcada y con su diferencia',()=>{
 const d={...libre,movimientos:[mov('m',{cargo:0,abono:100}),mov('n',{cargo:3})],candidatos:[{clave:'venta_dia:v',texto:'Venta con tarjeta · Centro',fecha:'2026-12-14',monto:99.9}],
  sugerencia:{tipo:'cobro_tarjeta',movimientos:['m','n'],documentos:[{tipo:'venta_dia',id:'v',monto:99.9,texto:''}],concepto:'cobranza_tarjeta',diferencia:0.1,exacta:false,nota:''}},h=pintar(d);
 assert.match(h,/<input[^>]*name="documento"[^>]*checked/);assert.match(h,/Elegido \$99\.90 de \$100\.00 · diferencia \$0\.10/);assert.match(h,/<input(?=[^>]*required)[^>]*name="nota"/);assert.equal(oculto(h,'movimientos'),'m,n');});

// ─── Acciones ───
const U=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
class Redireccion extends Error{constructor(a){super('NEXT_REDIRECT');this.a=a}}
/** `tablas` da los renglones que devuelve cada lectura; `rpc` contesta a la base. */
function montar({rol='admin',tablas={},fallan=[],lee,rpc=()=>({error:null}),sugerencias=[]}={}){
 const llamadas=[],lecturas=[];
 const from=t=>{let id;const error=fallan.includes(t)?{code:'42501',message:'permission denied'}:null,filas=()=>error?null:(tablas[t]??[]).filter(x=>!id||!x.id||x.id===id);const b={then:(ok,mal)=>Promise.resolve({data:filas(),error}).then(ok,mal),maybeSingle:()=>Promise.resolve({data:filas()?.[0]??null,error})};for(const k of ['select','in','order','limit','returns'])b[k]=()=>b;b.eq=(k,v)=>{if(k==='id')id=v;return b};return b};
 const db={from,rpc:async(n,a)=>{llamadas.push([n,a]);return rpc(n,a)}};
 const a=cargar('app/banca/cuentas/[id]/acciones.ts',{'next/cache':{revalidatePath(){}},'next/navigation':{redirect:x=>{throw new Redireccion(x)},unstable_rethrow:e=>{if(e instanceof Redireccion)throw e}},
  '@/lib/contexto':{obtenerPerfil:async()=>{if(rol==='nadie')throw new Redireccion('/login');return {supabase:db,perfil:{rol}}}},'@/app/banca/datos':{leerCuentasBanca:async()=>[{id:U(9),rfc:'X'}]},
  '@/app/banca/sugerencias':{leerConciliacion:async(...x)=>{lecturas.push(x.slice(2));if(lee)lee();return {sugerencias}}}});
 const ir=async(f,o)=>{const fd=new FormData();for(const [k,v] of Object.entries({cuenta:U(9),solicitud:U(1),movimientos:U(2),...o}))fd.append(k,v);try{return {r:await (f==='confirmarExactas'?a[f](fd):a[f]({},fd))}}catch(e){if(e instanceof Redireccion)return {a:e.a};throw e}};
 return {ir,llamadas,lecturas};
}
const cargo={banca_movimientos:[{cargo:100,abono:0}]},gasto={modo:'categorizar',categoria:'gasto',proveedor:U(3),cuenta_pl:'renta',concepto:'Renta',iva:''};
test('acción: solo administración escribe y la sesión vencida lleva a entrar',async()=>{
 for(const f of ['guardarMovimiento','deshacerMovimiento','confirmarExactas']){
  const m=montar({rol:'corporativo',tablas:cargo}),{r,a}=await m.ir(f,gasto);assert.match(r?.error??decodeURIComponent(a),/administraci/,f);assert.deepEqual(m.llamadas,[]);
  assert.deepEqual(await montar({rol:'nadie'}).ir(f,gasto),{a:'/login'},f);}
});
test('acción: el lado sale del banco, no del formulario',async()=>{
 const m=montar({tablas:{banca_movimientos:[{cargo:0,abono:100}]}}),{r}=await m.ir('guardarMovimiento',{...gasto,lado:'cargo'});assert.match(r.error,/categoría/);
 const n=montar({tablas:cargo});assert.match((await n.ir('guardarMovimiento',{modo:'categorizar',categoria:'deposito_efectivo',nota:'x',lado:'abono'})).r.error,/categoría/);
 assert.match((await montar().ir('guardarMovimiento',gasto)).r.error,/Vuelve a abrir/);assert.deepEqual([m.llamadas,n.llamadas],[[],[]]);
});
test('acción: el concepto de un pago emparejado sale de sus facturas',async()=>{
 const pagos=[{pago_aplicaciones:[{factura_id:U(20),monto:10,facturas:{cuenta_pl:'insumos',factura_conceptos:[]}},{factura_id:U(21),monto:90,facturas:{cuenta_pl:null,factura_conceptos:[{id:1,importe:90,cuenta_pl:'renta'}]}}]}],m=montar({tablas:{...cargo,pagos}});
 await m.ir('guardarMovimiento',{modo:'emparejar',documento:`pago:${U(4)}`,concepto_flujo:'nomina'});assert.equal(m.llamadas[0][1].p_concepto,'renta');
});
test('acción: el concepto de un anticipo sin facturas sale de la cuenta del proveedor',async()=>{
 const m=montar({tablas:{...cargo,pagos:[{pago_aplicaciones:[],proveedores:{cuenta_pl:'renta'}}]}});
 await m.ir('guardarMovimiento',{modo:'emparejar',documento:`pago:${U(4)}`,concepto_flujo:'nomina'});assert.equal(m.llamadas[0][1].p_concepto,'renta');
});
test('acción: el error regresa con la confirmación que pide y para qué datos',async()=>{
 const m=montar({tablas:cargo,rpc:()=>({error:{code:'P0001',message:'Ya hay un pago',hint:'otro_pago'}})});
 assert.deepEqual((await m.ir('guardarMovimiento',{...gasto,huella:'h1'})).r,{error:'Ya hay un pago',pide:'otro_pago',para:'h1'});
});
test('acción: si otra persona ya lo concilió, regresa a la lista con el aviso',async()=>{
 const m=montar({tablas:{...cargo,banca_conciliacion_movimientos:[{movimiento_id:U(2)}]},rpc:()=>({error:{message:'El movimiento ya está conciliado. Recarga la lista.'}})});
 assert.match(decodeURIComponent((await m.ir('guardarMovimiento',gasto)).a),/^\/banca\/cuentas\/.*error=.*ya\+está\+conciliado/);
});
test('acción: `volver` nunca sale de la cuenta',async()=>{
 const m=montar({tablas:cargo});
 for(const volver of ['https://malo.mx','//malo.mx/x?q=1','pestana=todos&pagina=2&mov=x&url=//malo.mx']){const {a}=await m.ir('guardarMovimiento',{...gasto,volver});assert.ok(a.startsWith(`/banca/cuentas/${U(9)}?`),a);assert.ok(!a.includes('malo')&&!a.includes('mov='),a)}
 assert.equal((await m.ir('deshacerMovimiento',{id:U(7),motivo:'Me equivoqué',cuenta:'//malo.mx'})).a,'/banca');
});
test('acción: deshacer un gasto con CFDI avisa que la factura sigue por pagar',async()=>{
 const des=(facturas,x)=>montar({tablas:{banca_conciliaciones:[{factura_creada_id:U(5)}],facturas},...x}).ir('deshacerMovimiento',{id:U(7),motivo:'Me equivoqué'}).then(x=>new URLSearchParams(x.a.split('?')[1]).get('ok'));
 const f=(n,estado,sustituido_por=null)=>({id:U(n),estado,sustituido_por});
 assert.match(await des([f(5,'por_pagar')]),/CFDI.*por pagar/);assert.ok(!(await des([f(5,'cancelada')])).includes('CFDI'));
 // Otro CFDI sustituyó al gasto: el manual queda cancelado y el pago estaba en el CFDI.
 assert.match(await des([f(5,'cancelada',U(6)),f(6,'por_pagar')]),/CFDI.*por pagar/);
 assert.ok(!(await des([f(5,'cancelada',U(6)),f(6,'cancelada')])).includes('CFDI'));
 // Ya se deshizo aunque falle esta lectura: se dice qué revisar.
 assert.match(await des([],{fallan:['facturas']}),/^Se deshizo.*CFDI, revisa en Compras/);
});
test('acción: un error técnico se cambia por un mensaje en español; los de la base se muestran',async()=>{
 const original=console.error,registro=[];console.error=(...x)=>registro.push(x);
 try{
  const tecnico=()=>({error:{code:'23503',message:'violates foreign key constraint'}}),propio=()=>({error:{code:'P0001',message:'Elige el proveedor.'}}),ok=x=>decodeURIComponent(x.a??'').replaceAll('+',' ')||x.r.error;
  const s={tipo:'pago_proveedor',concepto:'renta',movimientos:[U(1)],documentos:[],diferencia:0,exacta:true,nota:''},rango={rango_desde:'2026-12-10',rango_hasta:'2026-12-14'};
  for(const [f,datos] of [['guardarMovimiento',gasto],['deshacerMovimiento',{id:U(7),motivo:'Me equivoqué'}],['confirmarExactas',rango]]){
   registro.length=0;const m=ok(await montar({tablas:cargo,rpc:tecnico,sugerencias:[s]}).ir(f,datos));assert.doesNotMatch(m,/violates/,f);assert.match(m,/Inténtalo de nuevo|Recarga la página/,f);assert.match(JSON.stringify(registro),/violates/,f);
   assert.match(ok(await montar({tablas:cargo,rpc:propio,sugerencias:[s]}).ir(f,datos)),/Elige el proveedor\./,f);
  }
  registro.length=0;const m=ok(await montar({lee:()=>{throw Error('No se pudieron cargar las ventas: fetch failed')}}).ir('confirmarExactas',rango));assert.doesNotMatch(m,/fetch failed/);assert.match(m,/Inténtalo de nuevo/);assert.equal(registro.length,1);
  // Lo que se valida antes de la base se sigue mostrando.
  assert.equal(ok(await montar({tablas:cargo}).ir('guardarMovimiento',{modo:'categorizar',categoria:''})),'Elige una categoría.');
 }finally{console.error=original}
});
test('acción: confirma solo las exactas, con el rango recibido y sin crear registros',async()=>{
 const s=(n,exacta)=>({tipo:'pago_proveedor',concepto:'renta',movimientos:[U(n)],documentos:[{tipo:'pago',id:U(n+10),monto:1,texto:''}],diferencia:exacta?0:1,exacta,nota:''});
 const m=montar({sugerencias:[s(1,true),s(2,false),s(3,true)]}),{a}=await m.ir('confirmarExactas',{rango_desde:'2026-12-10',rango_hasta:'2026-12-14'});
 assert.deepEqual(m.lecturas,[['2026-12-10','2026-12-14']]);assert.deepEqual(m.llamadas.map(([n,x])=>[n,x.p_movimientos[0]]),[['conciliar_banca',U(1)],['conciliar_banca',U(3)]]);
 assert.match(decodeURIComponent(a),/ok=2\+coincidencias/);
 const n=montar({sugerencias:[s(1,true)]});await n.ir('confirmarExactas',{rango_desde:'x',rango_hasta:'2026-12-14'});assert.deepEqual(n.llamadas,[]);
});
