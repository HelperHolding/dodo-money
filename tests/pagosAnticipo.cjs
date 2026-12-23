/** Anticipos y pagos de más: lo que mandan las acciones y lo que se ve y se envía en los formularios. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
/** Lo que el formulario manda al enviar a mano: los campos con nombre del árbol pintado. */
class Datos extends FormData{constructor(form){super();for(const [k,v] of form?.campos??[])this.append(k,v)}}
function cargar(archivo,dobles={},cache=new Map(),Form=FormData){
 if(cache.has(archivo))return cache.get(archivo).exports;
 const mod={exports:{}};cache.set(archivo,mod);
 const codigo=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const req=id=>{if(dobles[id])return dobles[id];if(id==='next/link')return {__esModule:true,default:p=>React.createElement('a',p)};
  if(id.startsWith('@/')||id.startsWith('.')){let d=id.startsWith('@/')?path.resolve(id.slice(2)):path.resolve(path.dirname(archivo),id);if(!path.extname(d))d+=fs.existsSync(d+'.tsx')?'.tsx':'.ts';return cargar(d,dobles,cache,Form)}return require(id)};
 new Function('require','module','exports','FormData','window',codigo)(req,mod,mod.exports,Form,{scrollTo(){}});return mod.exports;
}
const U=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
class Salto extends Error{constructor(a){super('NEXT_REDIRECT');this.a=a}}
const navegacion={redirect:a=>{throw new Salto(a)},notFound:()=>{throw new Salto('404')}};
const base=(tablas,mas={},consultas=[])=>({...mas,from:t=>{const r=tablas[t]??{data:[],error:null},pasos=[],b=new Proxy({},{get:(_,k)=>k==='then'?(ok,no)=>Promise.resolve(r).then(ok,no):(...a)=>{pasos.push([k,...a]);return b}});consultas.push({tabla:t,pasos});return b}});

// ─── Acciones ───
const PDF=()=>new File(['x'],'r.pdf',{type:'application/pdf'});
async function llamar(accion,campos,error=null,previo=null,tablas={}){
 const rpcs=[],borrados=[],subidos=[];
 const supabase=base({facturas_saldo:{data:[{id:U(1),saldo:100,pago_programado_el:null,pago_programado_forma:null}],error:null},...tablas},{
  rpc:async(n,a)=>{rpcs.push([n,a.p_datos]);return error?{data:null,error}:{data:U(9),error:null}},
  storage:{from:()=>({upload:async r=>{subidos.push(r);return {error:null}},remove:async r=>{borrados.push(...r);return {error:null}}})}});
 const acciones=cargar('app/compras/pagos/acciones.ts',{'next/cache':{revalidatePath(){}},'next/navigation':navegacion,'@/lib/contexto':{obtenerPerfil:async()=>({supabase,perfil:{rol:'admin'}})}});
 const fd=new FormData();
 for(const [k,v] of Object.entries(campos))if(v!==null)fd.set(k,v);
 let estado,destino=null;
 try{estado=await acciones[accion](previo,fd)}catch(e){if(!(e instanceof Salto))throw e;destino=e.a}
 return {estado,destino,rpc:rpcs[0]?.[0],datos:rpcs[0]?.[1],borrados,subidos};
}
const registrar=(campos={},error=null,tablas={})=>llamar('registrarPago',{proveedor_id:U(2),empresa:'AAA010101AAA',solicitud:U(3),monto:'100',[`aplicar_${U(1)}`]:'100',huella:'H1',origen:'transferencia',referencia:'RASTREO1',fecha:'2026-12-11',historico:'off',comprobante:PDF(),...campos},error,null,tablas);
const FAVOR={monto:'150',a_favor:'50',confirma_favor:'si'};
const anticipo=(campos={},error=null,previo=null,tablas={})=>llamar('registrarAnticipo',{proveedor_id:U(2),empresa:'AAA010101AAA',solicitud:U(3),huella:'H1',monto:'100',motivo_anticipo:'Anticipo de obra',orden:'',origen:'transferencia',referencia:'RASTREO1',fecha:'2026-12-11',comprobante:PDF(),...campos},error,previo,tablas);

test('pago de más: con la confirmación llama a la función de saldo con lo que queda a favor',async()=>{
 const r=await registrar({monto:'150',a_favor:'50',confirma_favor:'si'});
 assert.equal(r.rpc,'registrar_pago_con_saldo');assert.equal(r.datos.monto,150);assert.equal(r.datos.a_favor,50);assert.equal(r.datos.empresa,'AAA010101AAA');
 assert.deepEqual(r.datos.aplicaciones,[{factura_id:U(1),monto:100}]);assert.equal(r.datos.comprobante,r.subidos[0]);assert.match(r.subidos[0],/^pagos\/.+\.pdf$/);
 assert.match(r.destino,new RegExp(`^/compras/pagos/${U(9)}\\?ok=`));
});
test('pago de más: sin confirmar, en efectivo o histórico no registra ni sube nada',async()=>{
 for(const x of [{confirma_favor:''},{origen:'ventas',nota_boveda:'Pago de luz'},{historico:'on',nota_boveda:'Pago de luz'}]){
  const r=await registrar({monto:'150',a_favor:'50',confirma_favor:'si',...x});assert.equal(r.rpc,undefined);assert.equal(r.subidos.length,0);assert.equal(r.destino,null);assert.match(r.estado.error,/a favor/);assert.equal(r.estado.para,'H1');
 }
});
test('pago de más: si alguna factura queda en abono no registra ni sube nada',async()=>{
 const r=await registrar({monto:'130',a_favor:'50',confirma_favor:'si',[`aplicar_${U(1)}`]:'80'});
 assert.equal(r.rpc,undefined);assert.equal(r.subidos.length,0);assert.equal(r.destino,null);assert.match(r.estado.error,/a favor, primero liquida/);
});
test('sin saldo a favor sigue usando registrar_pago_simple con los mismos datos',async()=>{
 for(const x of [{},{a_favor:'0',confirma_favor:''}]){
  const r=await registrar(x);assert.equal(r.rpc,'registrar_pago_simple');
  assert.deepEqual(Object.keys(r.datos),['historico','confirmado','sucursal_historica','turno','sucursal','nota','solicitud','proveedor','fecha','monto','origen','cuenta','reserva','referencia','comprobante','aplicaciones','motivo']);
 }
});
test('pago: un comprobante de otro tipo o muy pesado se rechaza con el mismo mensaje de siempre',async()=>{
 for(const [archivo,texto] of [[new File(['x'],'a.txt',{type:'text/plain'}),/El comprobante debe ser PDF o foto \(JPG, PNG o HEIC\)\./],[new File([new Uint8Array(5*1024*1024+1)],'r.pdf',{type:'application/pdf'}),/El comprobante pesa más de 5 MB\./]]){
  const r=await registrar({comprobante:archivo});assert.match(decodeURIComponent(r.destino),texto);assert.equal(r.subidos.length,0);assert.equal(r.rpc,undefined);
 }
});
test('anticipo: manda motivo y orden, sin facturas, y va al detalle',async()=>{
 const r=await anticipo({monto:'1,000.50',motivo_anticipo:'  Anticipo de obra ',orden:U(5)});
 assert.deepEqual([r.rpc,r.datos.monto,r.datos.a_favor,r.datos.motivo_anticipo,r.datos.orden,r.datos.aplicaciones],['registrar_pago_con_saldo',1000.5,1000.5,'Anticipo de obra',U(5),[]]);
 assert.match(r.destino,new RegExp(`^/compras/pagos/${U(9)}\\?ok=`));
});
test('anticipo: monto ambiguo, sin comprobante o motivo corto responde en el formulario sin subir nada',async()=>{
 for(const x of [{monto:'1.000,50'},{comprobante:null},{motivo_anticipo:'x'},{referencia:'a'},{origen:'ventas'},{monto:'0'},{comprobante:new File(['x'],'a.txt',{type:'text/plain'})}]){const r=await anticipo(x);assert.ok(r.estado.error);assert.equal(r.destino,null);assert.equal(r.subidos.length,0);assert.equal(r.rpc,undefined);}
});
test('anticipo: si la base rechaza, borra el comprobante y conserva lo capturado',async()=>{
 const r=await anticipo({},{code:'P0001',message:'Esa referencia ya está'});assert.match(r.estado.error,/referencia/);assert.deepEqual(r.borrados,r.subidos);assert.equal(r.destino,null);
});
test('anticipo: un error técnico no se muestra tal cual',async()=>{
 const r=await anticipo({},{code:'42883',message:'function does not exist'});assert.equal(r.estado.error,'No se pudo registrar el anticipo. Inténtalo de nuevo.');assert.deepEqual(r.borrados,r.subidos);
});
test('anticipo: «Es otro pago» se pide, exige la nota antes de subir y luego se manda',async()=>{
 const PIDE={code:'P0001',hint:'otro_pago',message:'Banca ya registró un pago a este proveedor por el mismo monto, del 10/12/2026.'};
 const a=await anticipo({},PIDE);assert.deepEqual(a.estado,{error:PIDE.message,pide:'otro_pago',para:'H1'});assert.deepEqual(a.borrados,a.subidos);
 const b=await anticipo({otro_pago:'si',nota_otro_pago:' '},null,a.estado);assert.equal(b.estado.error,PIDE.message);assert.match(b.estado.nota,/5 a 500/);assert.equal(b.subidos.length,0);
 const c=await anticipo({otro_pago:'si',nota_otro_pago:' Segunda entrega '});assert.equal(c.datos.otro_pago,true);assert.equal(c.datos.nota_otro_pago,'Segunda entrega');
});

test('rechazo seguro: solo cuando la base contestó que no',()=>{
 const {rechazoSeguro}=cargar('app/compras/comprobante.ts');
 for(const code of ['P0001','23505','42883','42P01','22P02','40001','PGRST202','PGRST116'])assert.equal(rechazoSeguro({code}),true,code);
 for(const code of ['',undefined,null,'ECONNRESET','EPIPE','ETIMEDOUT','UND_ERR_SOCKET','08000','08006','08007','40003','57014','57P01','PGRST000','PGRST001','PGRST002','PGRST003','500'])assert.equal(rechazoSeguro({code}),false,String(code));
});
const ACCIONES={'pago':x=>registrar({},x),'pago con saldo':x=>registrar(FAVOR,x),'anticipo':x=>anticipo({},x)};
test('sin confirmación de la base: el comprobante se conserva y se avisa en el formulario',async()=>{
 for(const [que,accion] of Object.entries(ACCIONES))for(const code of ['','ECONNRESET','PGRST001','08006']){
  const r=await accion({code,message:'fetch failed'});
  assert.equal(r.subidos.length,1,que);assert.deepEqual(r.borrados,[],que+code);assert.equal(r.destino,null,que);assert.equal(r.estado.para,'H1',que);
  assert.match(r.estado.error,/No se pudo confirmar.*Pagos realizados.*desde esta misma pantalla no se duplicará/,que);assert.doesNotMatch(r.estado.error,/fetch/);
 }
});
test('rechazo de la base: se borra el comprobante; sin saldo redirige como siempre y con saldo responde en el formulario',async()=>{
 for(const [que,accion] of Object.entries(ACCIONES)){
  const r=await accion({code:'P0001',message:'Esa referencia ya está'});assert.equal(r.subidos.length,1);assert.deepEqual(r.borrados,r.subidos,que);
  if(que==='pago')assert.match(decodeURIComponent(r.destino),/error=Esa referencia ya está/);
  else{assert.equal(r.destino,null,que);assert.match(r.estado.error,/Esa referencia/);assert.equal(r.estado.para,'H1');}
 }
});
test('reintento de una solicitud ya registrada: va a ese pago sin subir otro archivo ni volver a registrar',async()=>{
 const ya={pagos:{data:[{id:U(8),anulado_en:null}],error:null},facturas_saldo:{data:[{id:U(1),saldo:0,pago_programado_el:null,pago_programado_forma:null}],error:null}};
 for(const r of [await registrar({},null,ya),await registrar(FAVOR,null,ya),await anticipo({},null,null,ya)]){
  assert.match(decodeURIComponent(r.destino),new RegExp(`^/compras/pagos/${U(8)}\\?ok=.*ya estaba registrado`));assert.equal(r.rpc,undefined);assert.deepEqual(r.subidos,[]);assert.deepEqual(r.borrados,[]);
 }
 const anulado=await anticipo({},null,null,{pagos:{data:[{id:U(8),anulado_en:'2026-12-11'}],error:null}});assert.equal(anulado.rpc,'registrar_pago_con_saldo');
});

test('si no se puede leer si la solicitud ya se registró, no valida, no sube ni registra: avisa y lo anota',async()=>{
 const falla={pagos:{data:null,error:{code:'',message:'fetch failed'}},facturas_saldo:{data:[{id:U(1),saldo:0,pago_programado_el:null,pago_programado_forma:null}],error:null}};
 const antes=console.error,vistos=[];console.error=(...a)=>vistos.push(a);
 try{for(const [que,f] of [['el pago',()=>registrar({},null,falla)],['el pago',()=>registrar(FAVOR,null,falla)],['el anticipo',()=>anticipo({monto:'x'},null,null,falla)]]){
  const r=await f();assert.equal(r.destino,null,que);assert.ok(r.estado.error.startsWith(`No se pudo confirmar si ${que} quedó registrado.`),r.estado.error);assert.equal(r.estado.para,'H1');
  assert.equal(r.rpc,undefined);assert.deepEqual(r.subidos,[]);
 }}finally{console.error=antes}
 assert.equal(vistos.length,3);
});

// ─── Formularios ───
/** Un componente con estado propio: se le pueden cambiar campos, responder como la acción y ver qué enviaría. */
function vivo(archivo,nombre,props){
 const memoria=[],enviados=[];let i=0,estado,sucio=false,arbol,pendiente=false;
 const useState=ini=>{const k=i++;if(!(k in memoria))memoria[k]=typeof ini==='function'?ini():ini;return [memoria[k],v=>{const n=typeof v==='function'?v(memoria[k]):v;if(!Object.is(n,memoria[k])){memoria[k]=n;sucio=true}}]};
 const Componente=cargar(archivo,{'../acciones':{registrarPago(){},registrarAnticipo(){}},react:{...React,useState,startTransition:f=>f(),useActionState:(_,ini)=>[estado===undefined?ini:estado,fd=>enviados.push(Object.fromEntries(fd)),pendiente]}},new Map(),Datos)[nombre];
 const pintar=()=>{let n=0;do{sucio=false;i=0;arbol=Componente(props);assert.ok(++n<20,'no se estabiliza')}while(sucio)};
 const nodos=(n,out=[])=>{if(Array.isArray(n))n.forEach(x=>nodos(x,out));else if(n&&typeof n==='object'){out.push(n);nodos(n.props?.children,out)}return out};
 const uno=f=>nodos(arbol).find(typeof f==='string'?x=>x.props?.name===f||x.props?.id===f:f);
 const campos=()=>Object.fromEntries(nodos(arbol).filter(x=>['input','select','textarea'].includes(x.type)&&x.props.name&&x.props.type!=='file'&&!('checked' in x.props&&!x.props.checked)).map(x=>[x.props.name,String(x.props.value??x.props.defaultValue??'')]));
 pintar();
 return {uno,campos,enviados,props,html:()=>renderToStaticMarkup(arbol),ocupar:()=>{pendiente=true;pintar()},
  responder:e=>{estado=e;pintar()},cambiar:(f,target)=>{const x=uno(f);assert.ok(x,`no existe ${f}`);x.props.onChange({target});pintar()},
  pulsar:t=>{uno(x=>x.type==='button'&&x.props.children===t).props.onClick({currentTarget:{form:{reportValidity:()=>true}}});pintar()},
  enviar:()=>{let evitado=false;uno(x=>x.type==='form').props.onSubmit({preventDefault:()=>{evitado=true},currentTarget:{campos:Object.entries(campos()),reportValidity:()=>true}});assert.ok(evitado,'React vaciaría el formulario');pintar()}};
}
const factura=(id,nombre,saldo)=>({id,nombre,saldo,neto:saldo,pagado:0,metodo_pago:'PUE',vence_el:'2026-12-20',pago_programado_el:null,estado:'por_pagar',bloqueada:null});
const EMPRESA={rfc:'AAA010101AAA',nombre:'EMPRESA',cuenta:'Banco ••1234'};
const pago=(p={})=>vivo('app/compras/pagos/nuevo/FormPago.tsx','FormPago',{proveedorId:'p1',proveedorNombre:'PROVEEDOR',empresa:EMPRESA,forma:'transferencia',hoy:'2026-12-11',dias:[5],reservas:[],reservaInicial:null,solicitud:'s',bovedas:[],ventas:[],preseleccion:null,disponible:0,facturas:[factura('f1','A-1',100),factura('f2','A-2',50)],...p});
const paso=(f,n)=>f.uno(x=>x.props?.['data-paso']===n).props.hidden===false;
const boton=f=>f.uno(x=>x.type==='button'&&x.props.children==='Revisar y confirmar').props.disabled;
const escribirTotal=(f,value)=>f.cambiar('total-pagado',{value});
/** Total de 200 contra 150 aplicados, con la casilla marcada. */
const confirmado=()=>{const f=pago();escribirTotal(f,'200');f.cambiar('confirma-favor',{checked:true});assert.equal(f.campos().confirma_favor,'si');assert.equal(boton(f),false);return f};

test('pagar de más: sin total escrito no hay saldo a favor y se manda lo aplicado',()=>{
 const f=pago(),c=f.campos();
 assert.match(f.html(),/Total pagado \(solo si salió más dinero\)/);assert.equal(f.uno('confirma-favor'),undefined);
 assert.deepEqual([c.monto,c.a_favor,c.confirma_favor],['150','0','']);
});
test('pagar de más: se pide confirmar y sin la casilla no se pasa al paso 2',()=>{
 const f=pago();escribirTotal(f,'200');
 assert.match(f.html(),/Quedan \$50\.00 a favor de este proveedor/);assert.equal(f.uno('confirma-favor').props.checked,false);assert.equal(boton(f),true);
 f.pulsar('Revisar y confirmar');assert.ok(paso(f,'revisar'));f.enviar();assert.ok(paso(f,'revisar'));assert.equal(f.enviados.length,0);
});
test('pagar de más: el resumen, los campos ocultos y lo enviado dicen los mismos números',async()=>{
 const f=pago({facturas:[factura(U(1),'A-1',100)]});escribirTotal(f,'150');f.cambiar('confirma-favor',{checked:true});
 f.pulsar('Revisar y confirmar');assert.ok(paso(f,'confirmar'));
 assert.match(f.html(),/Vas a pagar <strong>\$150\.00<\/strong>/);assert.match(f.html(),/<li>A favor · \$50\.00<\/li>/);
 f.enviar();const [e]=f.enviados;
 assert.deepEqual([e.monto,e.a_favor,e.confirma_favor,e[`aplicar_${U(1)}`]],['150','50','si','100']);
 // Referencia y archivo los escribe la persona; todo lo demás va tal como salió del formulario.
 const r=await llamar('registrarPago',{...e,referencia:'RASTREO1',comprobante:PDF()});
 assert.deepEqual([r.rpc,r.datos.monto,r.datos.a_favor,r.datos.aplicaciones],['registrar_pago_con_saldo',150,50,[{factura_id:U(1),monto:100}]]);
});
test('pagar de más: cambiar total, facturas, cantidad, forma o tipo quita la confirmación, y regresar no la revive',()=>{
 const casilla=marcada=>x=>x.type==='input'&&x.props.name==='marcada'&&x.props.checked===marcada;
 const cambios={
  total:[f=>escribirTotal(f,'210'),f=>escribirTotal(f,'200')],
  facturas:[f=>f.cambiar(casilla(true),{checked:false}),f=>f.cambiar(casilla(false),{checked:true})],
  cantidad:[f=>{f.pulsar('Pagar otra cantidad');f.cambiar('otra-f1',{value:'80'})},f=>f.cambiar('otra-f1',{value:'100'})],
  forma:[f=>f.cambiar('origen',{value:'tarjeta'}),f=>f.cambiar('origen',{value:'transferencia'})],
  tipo:[f=>f.cambiar('tipo-registro-pago',{value:'informativo'}),f=>f.cambiar('tipo-registro-pago',{value:'actual'})]};
 for(const [que,[ida,vuelta]] of Object.entries(cambios)){
  const f=confirmado();ida(f);assert.equal(f.campos().confirma_favor,'',que);
  vuelta(f);assert.equal(f.campos().confirma_favor,'',que);assert.equal(f.uno('confirma-favor').props.checked,false,que);assert.equal(boton(f),true,que);
  assert.match(f.html(),/Confirma lo que queda a favor\.<\/p><button[^>]*disabled/,que);
 }
});
test('pagar de más: cambiar la fecha no quita la confirmación',()=>{
 const f=confirmado();f.cambiar('fecha',{value:'2026-12-10'});
 assert.equal(f.campos().confirma_favor,'si');assert.equal(f.uno('confirma-favor').props.checked,true);assert.equal(boton(f),false);assert.doesNotMatch(f.html(),/Confirma lo que queda/);
});
test('pagar: mientras registra, el botón se desactiva y no se envía otra vez',()=>{
 const f=pago();f.pulsar('Revisar y confirmar');
 const confirmar=()=>f.uno(x=>x.type==='button'&&x.props.type==='submit');assert.equal(confirmar().props.disabled,false);
 f.ocupar();assert.equal(confirmar().props.disabled,true);assert.equal(confirmar().props.children,'Registrando…');f.enviar();assert.equal(f.enviados.length,0);
});
test('pagar: el error del servidor se ve sin perder el total, y la solicitud no cambia aunque la página se repinte',()=>{
 const f=confirmado();f.props.solicitud='otra';f.responder({error:'No se pudo confirmar',para:f.campos().huella});
 assert.match(f.html(),/role="alert"[^>]*>No se pudo confirmar/);assert.equal(f.uno('total-pagado').props.value,'200');assert.equal(f.campos().confirma_favor,'si');assert.equal(f.campos().solicitud,'s');
});
test('pagar de más: abono, total menor o ambiguo bloquean con su motivo',()=>{
 for(const [prepara,texto] of [
  [f=>{f.pulsar('Pagar otra cantidad');f.cambiar('otra-f1',{value:'80'});escribirTotal(f,'200')},/primero liquida las facturas elegidas/],
  [f=>escribirTotal(f,'100'),/menor que lo aplicado/],
  [f=>escribirTotal(f,'1.000,50'),/Escribe el total pagado con números/]]){
  const f=pago();prepara(f);assert.match(f.html(),texto);assert.equal(boton(f),true);assert.equal(f.uno('confirma-favor'),undefined);assert.equal(f.campos().a_favor,'0');
 }
});
test('pagar de más: en efectivo o histórico no se ofrece y no viaja nada a favor',()=>{
 for(const prepara of [f=>f.cambiar('origen',{value:'ventas'}),f=>f.cambiar('tipo-registro-pago',{value:'informativo'})]){
  const f=pago();escribirTotal(f,'200');prepara(f);const c=f.campos();
  assert.equal(f.uno('total-pagado'),undefined);assert.equal(f.uno('confirma-favor'),undefined);// Efectivo e histórico pagan un solo documento.
  assert.deepEqual([c.monto,c.a_favor],['100','0']);
 }
});

test('pagar: avisa del saldo a favor en los dos pasos, enlaza a dónde aplicarlo y no bloquea',()=>{
 const f=pago({disponible:30.5}),visto=()=>f.html().match(/<p class="aviso aviso-info">Este proveedor tiene \$30\.50 a favor\. Aplícalo a la factura antes de pagar\. <a href="([^"]+)" target="_blank"[^>]*>/)?.[1];
 assert.equal(visto(),'/compras/proveedores/p1');assert.equal(boton(f),false);
 f.cambiar(x=>x.type==='input'&&x.props.name==='marcada'&&x.props.checked,{checked:false});assert.equal(visto(),'/compras/facturas/f2?pestana=pagos');
 f.pulsar('Revisar y confirmar');assert.ok(paso(f,'confirmar'));
 const dentro=n=>renderToStaticMarkup(f.uno(x=>x.props?.['data-paso']===n)).includes('a favor. Aplícalo');assert.ok(!dentro('revisar')&&!dentro('confirmar')&&visto(),'fuera de los pasos: se ve en ambos');
 f.enviar();assert.equal(f.enviados.length,1);
});
test('pagar: con $0 no avisa; si no se pudo leer lo dice y deja pagar',()=>{
 assert.doesNotMatch(pago().html(),/tiene \$|No se pudo consultar/);
 const f=pago({disponible:null});assert.match(f.html(),/role="alert">No se pudo consultar el saldo a favor\. Recarga la página\.<\/p>/);assert.equal(boton(f),false);
 assert.match(pago({empresa:{...EMPRESA,cuenta:null}}).html(),/Captúrala en Finanzas → Catálogos → Razones sociales, o paga en efectivo\./);
});

const deAnticipo=(p={})=>vivo('app/compras/pagos/nuevo/FormAnticipo.tsx','FormAnticipo',{proveedorId:'p1',proveedorNombre:'PROVEEDOR',empresa:EMPRESA,hoy:'2026-12-11',dias:[5],ordenes:[{id:'o1',folio:'OC-0001'}],solicitud:'s',...p});
const guardar=f=>f.uno(x=>x.type==='button'&&x.props.type==='submit');
test('anticipo (formulario): campos en orden, resumen con el monto escrito y envío a mano',()=>{
 const f=deAnticipo();
 const h=f.html(),orden=['name="monto"','name="motivo_anticipo"','name="orden"','name="origen"','name="fecha"','name="referencia"','name="comprobante"'].map(x=>h.indexOf(x));
 assert.ok(orden.every((p,k)=>p>0&&(!k||p>orden[k-1])),String(orden));
 assert.match(h,/OC-0001/);assert.ok(!h.includes('motivo_fuera_de_dia'));assert.doesNotMatch(h,/a favor de PROVEEDOR/);
 f.cambiar('monto',{value:'1,000.50'});
 assert.match(f.html(),/Quedan \$1,000\.50 a favor de PROVEEDOR con EMPRESA\. No cuenta como gasto hasta que lo apliques a una factura\./);
 f.enviar();const [e]=f.enviados;assert.deepEqual([e.monto,e.proveedor_id,e.empresa,e.solicitud,e.origen,e.fecha],['1,000.50','p1','AAA010101AAA','s','transferencia','2026-12-11']);assert.equal(e.huella,f.campos().huella);
});
test('anticipo (formulario): un monto ambiguo no se adivina; fuera de día pide motivo',()=>{
 const f=deAnticipo();f.cambiar('monto',{value:'1.000,50'});assert.match(f.html(),/Escribe el monto con números/);assert.doesNotMatch(f.html(),/a favor de PROVEEDOR/);
 f.cambiar('fecha',{value:'2026-12-10'});assert.ok(f.uno('motivo_fuera_de_dia'));
});
test('anticipo (formulario): sin cuenta avisa, desactiva el botón y no envía',()=>{
 const f=deAnticipo({empresa:{...EMPRESA,cuenta:null}});assert.match(f.html(),/EMPRESA no tiene cuenta de pagos\. Captúrala en Finanzas → Catálogos → Razones sociales\.<\/p>/);assert.equal(guardar(f).props.disabled,true);
 f.enviar();assert.equal(f.enviados.length,0);
});
test('anticipo (formulario): muestra el error y «Es otro pago» vale solo para los datos advertidos',()=>{
 const f=deAnticipo();f.cambiar('monto',{value:'100'});f.props.solicitud='otra';f.responder(null);assert.equal(f.campos().solicitud,'s');
 f.responder({error:'Esa referencia ya está',para:f.campos().huella});assert.match(f.html(),/role="alert"[^>]*>Esa referencia ya está/);assert.equal(f.uno('otro_pago'),undefined);
 const advertir=()=>f.responder({error:'Banca ya registró un pago.',pide:'otro_pago',para:f.campos().huella});
 advertir();f.cambiar('otro_pago',{checked:true});assert.equal(f.campos().otro_pago,'si');assert.ok(f.uno('nota_otro_pago'));
 f.cambiar('monto',{value:'120'});assert.equal(f.campos().otro_pago,undefined);assert.doesNotMatch(f.html(),/Banca ya registró/);
 f.cambiar('monto',{value:'100'});assert.equal(f.uno('otro_pago'),undefined);
});

// ─── Página ───
async function pagina(query,{facturas=[],razones=[{rfc:'AAA010101AAA',razon_social:'EMPRESA',activa:true,principal:true,cuenta_banco:'Banco',cuenta_terminacion:'1234'}],consultas=[],saldos={data:[],error:null}}={}){
 const supabase=base({saldos_favor:saldos,proveedores:{data:[{id:'p1',razon_social:'PROVEEDOR',nombre_comercial:null,forma_pago_habitual:'transferencia',activo:true}],error:null},
  razones_sociales:{data:razones,error:null},facturas_saldo:{data:facturas,error:null},ordenes_compra:{data:[{id:'o1',folio:'OC-0001'}],error:null},
  empresa:{data:{dias_pago:[5]},error:null},sucursales:{data:[],error:null},turnos:{data:[],error:null}},{rpc:async()=>({data:null,error:null})},consultas);
 const Pagina=cargar('app/compras/pagos/nuevo/page.tsx',{'next/navigation':navegacion,'../acciones':{registrarPago(){},registrarAnticipo(){}},'@/lib/contexto':{obtenerPerfil:async()=>({supabase,perfil:{rol:'admin'}})}}).default;
 return renderToStaticMarkup(await Pagina({searchParams:Promise.resolve(query)})).replaceAll('&amp;','&');
}
test('página: el anticipo se ofrece aunque el proveedor no tenga facturas',async()=>{
 const consultas=[],h=await pagina({tipo:'anticipo',proveedor:'p1'},{consultas});
 for(const c of ['monto','motivo_anticipo','orden'])assert.match(h,new RegExp(`name="${c}"`));
 assert.match(h,/OC-0001/);assert.match(h,/<input[^>]*name="tipo"[^>]*value="anticipo"/);assert.match(h,/<option value="AAA010101AAA" selected/);
 const q=consultas.find(c=>c.tabla==='ordenes_compra').pasos;
 assert.deepEqual(q.filter(([k])=>['eq','in','limit'].includes(k)),[['eq','proveedor_id','p1'],['eq','rfc_receptor','AAA010101AAA'],['in','estado',['confirmada','cerrada']],['limit',50]]);
});
test('página: sin facturas por pagar ofrece registrar un anticipo y conserva proveedor y razón social',async()=>{
 const h=await pagina({proveedor:'p1',empresa:'AAA010101AAA'});
 assert.match(h,/no tiene facturas por pagar/);assert.match(h,/class="segmentos"/);assert.match(h,/href="\/compras\/pagos\/nuevo\?tipo=anticipo&proveedor=p1&empresa=AAA010101AAA"/);
});
test('página: sin tipo muestra el pago de facturas con «Total pagado»',async()=>{
 const h=await pagina({proveedor:'p1'},{facturas:[{id:'f1',uuid:null,serie:'A',folio:'1',saldo:100,neto:100,pagado:0,metodo_pago:'PUE',vence_el:'2026-12-20',pago_programado_el:null,estado:'por_pagar',revisada:false,rfc_receptor:'AAA010101AAA'}]});
 assert.match(h,/Total pagado/);assert.ok(!h.includes('motivo_anticipo'));
});
test('página: con dos cuentas no se preselecciona; una razón social sin cuenta puede elegirse y avisa',async()=>{
 const razones=[{rfc:'AAA010101AAA',razon_social:'EMPRESA',activa:true,cuenta_banco:'Banco',cuenta_terminacion:'1234'},{rfc:'BBB010101BBB',razon_social:'SEGUNDA',activa:true,cuenta_banco:null,cuenta_terminacion:null}];
 assert.match(await pagina({tipo:'anticipo',proveedor:'p1'},{razones:[razones[0],{...razones[0],rfc:'CCC010101CCC'}]}),/Elige la razón social desde la que pagas/);
 assert.match(await pagina({tipo:'anticipo',proveedor:'p1',empresa:'BBB010101BBB'},{razones}),/SEGUNDA no tiene cuenta de pagos/);
});

test('página: el pago de facturas lee el saldo del proveedor y la razón social elegidos; el anticipo no avisa',async()=>{
 const facturas=[{id:'f1',uuid:null,serie:'A',folio:'1',saldo:100,neto:100,pagado:0,metodo_pago:'PUE',vence_el:'2026-12-20',pago_programado_el:null,estado:'por_pagar',revisada:false,rfc_receptor:'AAA010101AAA'}];
 const saldos={data:[{id:'s1',disponible:'10.10'},{id:'s2',disponible:'20.20'}],error:null},consultas=[];
 assert.match(await pagina({proveedor:'p1'},{facturas,saldos,consultas}),/tiene \$30\.30 a favor.*href="\/compras\/facturas\/f1\?pestana=pagos"/);
 assert.deepEqual(consultas.find(c=>c.tabla==='saldos_favor').pasos.filter(([k])=>k==='eq'),[['eq','proveedor_id','p1'],['eq','rfc','AAA010101AAA']]);
 assert.doesNotMatch(await pagina({proveedor:'p1',tipo:'anticipo'},{facturas,saldos}),/Aplícalo a la factura/);
 const antes=console.error;console.error=()=>{};
 try{const h=await pagina({proveedor:'p1'},{facturas,saldos:{data:null,error:{message:'x'}}});assert.match(h,/No se pudo consultar el saldo a favor\. Recarga/);assert.match(h,/Revisar y confirmar/)}finally{console.error=antes}
});
