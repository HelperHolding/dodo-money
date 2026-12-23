/** El panel del movimiento en uso: escribir, tocar botones y guardar, con un React mínimo porque las pruebas no tienen navegador. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react');
function cargar(archivo,dobles={}){
 const codigo=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,mod={exports:{}};
 const req=id=>{if(dobles[id])return dobles[id];if(id.endsWith('.css'))return {default:{}};if(id==='next/link')return {default:({scroll,...p})=>React.createElement('a',p)};if(id.startsWith('@/')||id.startsWith('.')){let d=id.startsWith('@/')?path.resolve(id.slice(2)):path.resolve(path.dirname(archivo),id);if(!path.extname(d))d+=fs.existsSync(d+'.tsx')?'.tsx':'.ts';return cargar(d,dobles)}return require(id)};
 new Function('require','module','exports','FormData','document','HTMLElement',codigo)(req,mod,mod.exports,Datos,documento,class{});return mod.exports;
}
/** Un formulario del árbol → FormData, como lo arma el navegador. */
class Datos extends FormData{constructor(form){super();for(const [k,v] of form?.campos??[])this.append(k,v)}}
let teclas=new Set();const documento={activeElement:null,body:null,addEventListener:(t,f)=>teclas.add(f),removeEventListener:(t,f)=>teclas.delete(f)};
/** Monta el panel: estado por componente y posición, efectos tras pintar y acciones de formulario pendientes hasta que respondan. */
function abrir(datos,{guardar=async()=>({}),deshacer=async()=>({}),solicitud='s1'}={}){
 teclas.clear();
 const memoria=new Map(),visitas=[],enviados=[];let ganchos,n,sucio,efectos,arbol,ultima,actual={datos,solicitud},recargas=0;
 const usar=ini=>{const h=ganchos,k=n++;if(!(k in h))h[k]=ini();return [h,k]};
 const react={...React,startTransition:f=>f(),useTransition:()=>{usar(()=>0);return [false,f=>f()]},useRef:v=>{const [h,k]=usar(()=>({current:v}));return h[k]},
  useState:v=>{const [h,k]=usar(()=>typeof v==='function'?v():v);return [h[k],x=>{const y=typeof x==='function'?x(h[k]):x;if(!Object.is(y,h[k])){h[k]=y;sucio=true}}]},
  useEffect:(f,deps)=>{const [h,k]=usar(()=>({}));efectos.push(()=>{const c=h[k];if(deps&&c.deps?.every((x,i)=>Object.is(x,deps[i])))return;c.limpiar?.();c.deps=deps;c.limpiar=f()})},
  useActionState:(accion,ini)=>{const [h,k]=usar(()=>({estado:ini,pendiente:false})),c=h[k];return [c.estado,fd=>{c.pendiente=true;sucio=true;ultima=Promise.resolve(accion(c.estado,fd)).then(e=>{c.estado=e;c.pendiente=false;pintar()})},c.pendiente]}};
 const accion=f=>(previo,fd)=>{enviados.push(Object.fromEntries([...new Set(fd.keys())].map(k=>[k,fd.getAll(k).join(',')])));return f(fd)};
 const {PanelMovimiento}=cargar('app/banca/cuentas/[id]/PanelMovimiento.tsx',{react,'react-dom':{useFormStatus:()=>({pending:false})},'next/navigation':{useRouter:()=>({push:u=>visitas.push(u),refresh:()=>{recargas++}}),unstable_rethrow(){}},'./acciones':{guardarMovimiento:accion(guardar),deshacerMovimiento:accion(deshacer)}});
 const expandir=(e,ruta,vivos)=>{
  if(Array.isArray(e))return e.flatMap((x,i)=>expandir(x,`${ruta}.${x?.key??i}`,vivos));
  if(e==null||typeof e==='boolean')return [];if(typeof e!=='object')return [String(e)];
  if(typeof e.type!=='function')return e.type===React.Fragment?expandir(e.props.children,ruta+'f',vivos):[{tipo:e.type,p:e.props,hijos:expandir(e.props.children,`${ruta}/${String(e.type)}`,vivos)}];
  const id=`${ruta}<${e.type.name}>`;vivos.add(id);if(!memoria.has(id))memoria.set(id,[]);let r,vueltas=0;
  do{assert.ok(vueltas++<20,'el panel se pinta sin fin');ganchos=memoria.get(id);n=0;sucio=false;efectos.length=efectos.length;r=e.type(e.props)}while(sucio);
  return expandir(r,id,vivos);
 };
 const pintar=()=>{let v=0;do{assert.ok(v++<20,'el panel se pinta sin fin');sucio=false;efectos=[];const vivos=new Set();arbol=expandir(React.createElement(PanelMovimiento,{...actual,cuentaId:'c',edita:true,cerrar:'/lista',volver:''}),'',vivos);
  for(const [k,h] of memoria)if(!vivos.has(k)){h.forEach(x=>x?.limpiar?.());memoria.delete(k)}efectos.forEach(f=>f())}while(sucio)};
 const todos=(cond,de=arbol)=>de.flatMap(x=>typeof x==='string'?[]:[...(cond(x)?[x]:[]),...todos(cond,x.hijos)]),texto=(x=arbol)=>Array.isArray(x)?x.map(y=>texto(y)).join(''):typeof x==='string'?x:texto(x.hijos);
 const uno=(cond,que)=>{const r=todos(cond);assert.equal(r.length,1,`${que}: ${r.length}`);return r[0]};
 const form=()=>uno(x=>x.tipo==='form','form'),campo=name=>uno(x=>x.p.name===name&&x.p.type!=='hidden',name),boton=t=>uno(x=>x.tipo==='button'&&texto(x)===t,t),casilla=t=>uno(x=>x.tipo==='label'&&x.p.className==='casilla'&&texto(x).includes(t),t).hijos[0];
 // El cambio de un campo sube hasta el formulario.
 const cambiar=(x,valor)=>{const target={type:x.p.type,name:x.p.name,value:valor,checked:valor};x.p.onChange({target});form().p.onChange?.({target});pintar()};
 const tecla=(x,key)=>{const e={key,defaultPrevented:false,isComposing:false,nativeEvent:{isComposing:false},preventDefault(){this.defaultPrevented=true}};x?.p.onKeyDown?.(e);[...teclas].forEach(f=>f(e));pintar();return e};
 const campos=()=>todos(x=>['input','select'].includes(x.tipo)&&x.p.name&&(x.p.type!=='checkbox'||x.p.checked),form().hijos).map(x=>[x.p.name,x.p.value??'']);
 pintar();
 return {texto:()=>texto(),todos,campo,boton,casilla,cambiar,tecla,visitas,enviados,oculto:k=>todos(x=>x.p.type==='hidden'&&x.p.name===k)[0]?.p.value,avisos:()=>todos(x=>x.p.role==='alert').map(x=>texto(x)),
  pulsar:t=>{boton(t).p.onClick();pintar()},enviar:()=>{form().p.onSubmit({preventDefault(){},currentTarget:{campos:campos()}});pintar();return ultima},recargas:()=>recargas,recargar:x=>{actual={...actual,...x};pintar()},buscador:()=>uno(x=>x.p.type==='search','buscador')};
}
const mov=(id,x={})=>({id,fecha:'2026-12-15',fila:1,descripcion:'SPEI QUESOS',referencia:'48213',cargo:100,abono:0,...x});
const libre={tipo:'libre',elegido:'m',sugerencia:null,movimientos:[mov('m')],proveedores:[{id:'p',nombre:'Quesos',activo:true}],proveedorSugerido:'p',proveedorBanco:null,
 facturas:[{id:'f',proveedor_id:'p',serie:null,folio:'77',uuid:null,saldo:100,vence_el:'2026-12-20'}],sucursales:[],admiteOficina:true,candidatos:[],ordenes:[],saldosFavor:{}};
const pagoZ={clave:'pago:z',texto:'Harinas',fecha:'2026-12-10',monto:90};
const sug=(x)=>({tipo:'sin_documento',movimientos:['m'],documentos:[],concepto:'imss_impuestos',diferencia:null,exacta:false,nota:'Pago SUA/SIPARE (regla de texto).',...x});
const conPago={...libre,candidatos:[pagoZ],sugerencia:sug({tipo:'pago_proveedor',concepto:'proveedores',nota:'',documentos:[{tipo:'pago',id:'z',monto:90,texto:''}]})};
const comision={...libre,movimientos:[mov('m',{descripcion:'*Com. SPEI',cargo:10}),mov('i',{descripcion:'*IVA de Com. SPEI',cargo:1.6})],proveedorSugerido:null,proveedorBanco:'p',
 sugerencia:sug({tipo:'comision_bancaria',movimientos:['m','i'],movimientoIva:'i',concepto:'comisiones_bancarias',nota:'Comisión bancaria.'})};

test('uso: Enter en el buscador no registra la coincidencia ya marcada',()=>{
 const p=abrir(conPago);assert.equal(p.tecla(p.buscador(),'Enter').defaultPrevented,true);assert.equal(p.tecla(p.buscador(),'a').defaultPrevented,false);assert.deepEqual(p.enviados,[]);
});
test('uso: sin sugerencia la categoría empieza en «Elige…» en los dos lados y es obligatoria',()=>{
 for(const x of [{},{cargo:0,abono:100}]){const p=abrir({...libre,movimientos:[mov('m',x)]}),c=p.campo('categoria');
  assert.equal(c.p.value,'');assert.equal(c.p.required,true);assert.deepEqual([c.hijos[0].p.value,c.hijos[0].hijos],['',['Elige…']]);assert.match(p.texto(),/Elige una categoría para ver qué se registrará/);
  assert.equal(p.todos(q=>q.p.name==='proveedor').length,0);}
 // Un depósito con coincidencia tampoco cae en efectivo al pasar a Categorizar.
 const d=abrir({...libre,movimientos:[mov('m',{cargo:0,abono:100})],candidatos:[{clave:'venta_dia:v',texto:'Venta',fecha:'2026-12-14',monto:100}],sugerencia:sug({tipo:'cobro_tarjeta',concepto:'cobranza_tarjeta',nota:'',documentos:[{tipo:'venta_dia',id:'v',monto:100,texto:''}]})});
 d.pulsar('Categorizar');assert.equal(d.campo('categoria').p.value,'');
 // Con sugerencia sigue abriendo la suya.
 assert.equal(abrir({...libre,sugerencia:sug()}).campo('categoria').p.value,'imss');
});
test('uso: la nota sugerida es de su categoría; lo que se escribió se conserva',()=>{
 const p=abrir({...libre,sugerencia:sug()});assert.equal(p.campo('nota').p.value,'Pago SUA/SIPARE (regla de texto).');
 p.cambiar(p.campo('categoria'),'capital');assert.equal(p.campo('nota').p.value,'');
 p.cambiar(p.campo('nota'),'Abono a capital');p.cambiar(p.campo('categoria'),'intereses');assert.equal(p.campo('nota').p.value,'Abono a capital');
});
test('uso: «Actualizar lista» trae al proveedor nuevo y conserva lo capturado y la solicitud',async()=>{
 const p=abrir(libre);p.cambiar(p.campo('categoria'),'gasto');p.cambiar(p.campo('cuenta_pl'),'renta');p.cambiar(p.campo('concepto'),'Renta de diciembre');p.cambiar(p.campo('iva'),'13.79');
 assert.match(p.texto(),/lo que ya escribiste se conserva/);assert.equal(p.boton('Actualizar lista').p.type,'button');p.pulsar('Actualizar lista');assert.equal(p.recargas(),1);assert.deepEqual(p.enviados,[]);
 // Lo que hace Next: los mismos componentes con datos nuevos y otra solicitud del servidor.
 p.recargar({solicitud:'s2',datos:{...libre,proveedores:[...libre.proveedores,{id:'nuevo',nombre:'Recién dado de alta',activo:true}]}});
 assert.match(p.texto(),/Recién dado de alta/);p.cambiar(p.campo('proveedor'),'nuevo');await p.enviar();
 const {solicitud,categoria,proveedor,cuenta_pl,concepto,iva}=p.enviados[0];assert.deepEqual({solicitud,categoria,proveedor,cuenta_pl,concepto,iva},{solicitud:'s1',categoria:'gasto',proveedor:'nuevo',cuenta_pl:'renta',concepto:'Renta de diciembre',iva:'13.79'});
});
test('uso: cada factura abre su detalle en otra pestaña, fuera de la casilla',()=>{
 const p=abrir(libre);p.cambiar(p.campo('categoria'),'pago_factura');const a=x=>x.tipo==='a'&&x.p.href==='/compras/facturas/f',[e]=p.todos(a);
 assert.equal(e.p.target,'_blank');assert.match(e.p['aria-label'],/77/);assert.equal(p.todos(x=>x.tipo==='label'&&p.todos(a,x.hijos).length>0).length,0,'dentro de una etiqueta marcaría la casilla');
});
test('uso: el IVA de una comisión se puede registrar solo',async()=>{
 const p=abrir({...comision,elegido:'i'});assert.deepEqual([p.oculto('movimientos'),p.oculto('movimiento_iva')],['m,i','i']);
 p.cambiar(p.casilla('Registrar juntos'),false);assert.match(p.texto(),/gasto pagado de \$1\.60\. En el P&L entran \$1\.60/);await p.enviar();
 assert.equal(p.enviados[0].movimientos,'i');assert.ok(!('movimiento_iva' in p.enviados[0]));
});
test('uso: Escape borra la búsqueda antes de cerrar y no cierra mientras se guarda',async()=>{
 let responder;const p=abrir(conPago,{guardar:()=>new Promise(r=>{responder=r})});
 p.cambiar(p.buscador(),'hari');p.tecla(p.buscador(),'Escape');assert.deepEqual(p.visitas,[]);assert.equal(p.buscador().p.value,'');
 p.cambiar(p.buscador(),'hari');p.tecla(null,'Escape');assert.deepEqual(p.visitas,[],'tampoco con el foco en otro lado');
 const fin=p.enviar();p.tecla(null,'Escape');assert.deepEqual(p.visitas,[]);responder({error:'x'});await fin;
 p.tecla(null,'Escape');assert.deepEqual(p.visitas,['/lista']);
 // Un texto que quedó en Emparejar no estorba en Categorizar.
 const q=abrir(conPago);q.cambiar(q.buscador(),'hari');q.pulsar('Categorizar');q.tecla(null,'Escape');assert.deepEqual(q.visitas,['/lista']);
});
test('uso: Escape tampoco cierra mientras se deshace; si se pierde la respuesta, pide recargar',async()=>{
 let fallar;const p=abrir(hecho(),{deshacer:()=>new Promise((_,no)=>{fallar=no})});p.cambiar(p.campo('motivo'),'Me equivoqué');
 const fin=p.enviar();p.tecla(null,'Escape');assert.deepEqual(p.visitas,[]);fallar(new TypeError('Failed to fetch'));await fin;
 assert.match(p.avisos()[0],/Recarga la página para ver si se deshizo/);assert.doesNotMatch(p.avisos()[0],/no se registra dos veces/);p.tecla(null,'Escape');assert.deepEqual(p.visitas,['/lista']);
 const g=abrir(conPago,{guardar:async()=>{throw new TypeError('Failed to fetch')}});await g.enviar();assert.match(g.avisos()[0],/no se registra dos veces/);
});
const hecho=(x={})=>({tipo:'hecho',liberadas:{pago:[],saldo:[]},movimientos:libre.movimientos,conciliacion:{id:'k',tipo:'pago_proveedor',concepto:'renta',nota:'',diferencia:0,creado_en:'2026-12-16T00:00:00Z',pago_creado_id:null,factura_creada_id:null,perfiles:null,banca_conciliacion_documentos:[],...x}});
test('uso: la diferencia tiene el mismo signo antes y después de guardar',()=>{
 // La base guarda movimientos − documentos con signo: un cargo de 100 contra un pago de 90 queda en −10.
 const signo=p=>p.texto().match(/[Dd]iferencia\s?([−-]?\$[\d.]+)/)[1];
 for(const monto of [90,110])assert.equal(signo(abrir(hecho({diferencia:monto-100}))),signo(abrir({...conPago,candidatos:[{...pagoZ,monto}]})));
 const venta={...conPago,movimientos:[mov('m',{cargo:0,abono:100})],candidatos:[{clave:'venta_dia:v',texto:'Venta',fecha:'2026-12-14',monto:90}],sugerencia:sug({tipo:'cobro_tarjeta',concepto:'cobranza_tarjeta',nota:'',documentos:[{tipo:'venta_dia',id:'v',monto:90,texto:''}]})};
 assert.equal(signo(abrir({...hecho({tipo:'cobro_tarjeta',diferencia:10}),movimientos:venta.movimientos})),signo(abrir(venta)));
});
test('uso: un error viejo se quita al cambiar de modo o de datos, no al buscar',async()=>{
 const con=async()=>{const p=abrir(conPago,{guardar:async()=>({error:'Escribe una nota.'})});await p.enviar();assert.deepEqual(p.avisos(),['Escribe una nota.']);return p};
 let p=await con();p.cambiar(p.buscador(),'x');assert.equal(p.avisos().length,1);p.cambiar(p.campo('nota'),'Se cobró de menos');assert.deepEqual(p.avisos(),[]);
 await p.enviar();assert.equal(p.avisos().length,1,'el mismo error vuelve a mostrarse si se repite');
 p=await con();p.pulsar('Categorizar');assert.deepEqual(p.avisos(),[]);p.pulsar('Emparejar');assert.deepEqual(p.avisos(),[]);
});
test('uso: la advertencia que pide confirmar sigue mientras se escribe la nota y se quita al cambiar lo advertido',async()=>{
 const p=abrir({...libre,sugerencia:null},{guardar:async fd=>({error:'Ya hay un pago',pide:'otro_pago',para:fd.get('huella')})});
 p.cambiar(p.campo('categoria'),'gasto');await p.enviar();p.cambiar(p.casilla('Es otro pago'),true);p.cambiar(p.campo('nota'),'Segunda entrega');
 assert.deepEqual(p.avisos(),['Ya hay un pago']);p.pulsar('Emparejar');assert.deepEqual(p.avisos(),[]);p.pulsar('Categorizar');assert.deepEqual(p.avisos(),['Ya hay un pago']);
 p.cambiar(p.campo('categoria'),'comision_bancaria');assert.deepEqual(p.avisos(),[]);
});
test('uso: pago de factura propone al proveedor de la CLABE con sus facturas, y a un inactivo solo si le deben',()=>{
 const baja={id:'baja',nombre:'Dado de baja',activo:false},ver=x=>{const p=abrir({...libre,proveedores:[...libre.proveedores,baja],...x});p.cambiar(p.campo('categoria'),'pago_factura');return p};
 const p=ver();assert.equal(p.campo('proveedor').p.value,'p');assert.match(p.texto(),/77/);assert.match(p.texto(),/la factura ya cuenta/);assert.doesNotMatch(p.texto(),/Dado de baja/);
 assert.match(ver({facturas:[{...libre.facturas[0],proveedor_id:'baja'}]}).texto(),/Dado de baja/);
});

const factura950={...libre.facturas[0],saldo:950};
const deMil={...libre,movimientos:[mov('m',{cargo:1000})],facturas:[factura950,{...factura950,id:'g',folio:'88',saldo:20}]};
const conFactura=(datos=deMil,o)=>{const p=abrir(datos,o);p.cambiar(p.campo('categoria'),'pago_factura');p.cambiar(factura(p,'77'),true);return p};
const factura=(p,folio)=>p.todos(x=>x.tipo==='label'&&p.todos(y=>y.p.type==='checkbox',x.hijos).length===1&&x.hijos[1]?.tipo==='span'&&JSON.stringify(x.hijos[1].hijos).includes(folio))[0].hijos[0];
const favor=p=>p.todos(x=>x.tipo==='input'&&x.p.name==='dejar_a_favor');
test('uso: con las facturas liquidadas se puede dejar la diferencia a favor; se envía el mismo importe que se ve',async()=>{
 const p=conFactura();assert.match(p.texto(),/Dejar \$50\.00 a favor de este proveedor/);assert.match(p.texto(),/Márcala para poder guardar, o ajusta los montos\./);assert.match(p.texto(),/faltan \$50\.00/);
 assert.equal(favor(p)[0].p.checked,false);assert.equal(p.oculto('a_favor'),undefined);
 await p.enviar();assert.ok(!('dejar_a_favor' in p.enviados[0])&&!('a_favor' in p.enviados[0]),'sin marcar no viaja nada: la base lo rechaza como hoy');
 p.cambiar(p.casilla('Dejar $50.00 a favor'),true);assert.doesNotMatch(p.texto(),/faltan|Márcala/);assert.match(p.texto(),/Aplicado \$950\.00 de \$1,000\.00 · \$50\.00 a favor/);
 assert.match(p.texto(),/\$950\.00 a la factura y \$50\.00 a favor del proveedor/);assert.equal(p.oculto('a_favor'),'50.00');
 // La nota no cambia cuánto queda a favor.
 p.cambiar(p.campo('nota'),'Pagué de más');assert.equal(favor(p)[0].p.checked,true);
 await p.enviar();assert.deepEqual([p.enviados[1].dejar_a_favor,p.enviados[1].a_favor],['si','50.00']);
});
test('uso: cambiar monto, facturas o proveedor desmarca lo que queda a favor, y no regresa',()=>{
 const monto=p=>p.todos(x=>x.p.name==='aplicar_f')[0],marcado=()=>{const p=conFactura({...deMil,proveedores:[...deMil.proveedores,{id:'q',nombre:'Otro',activo:true}]});p.cambiar(p.casilla('a favor'),true);return p};
 let p=marcado();p.cambiar(monto(p),'940');assert.equal(favor(p).length,0);p.cambiar(monto(p),'950');assert.equal(favor(p)[0].p.checked,false);assert.equal(p.oculto('a_favor'),undefined);
 p=marcado();p.cambiar(factura(p,'88'),true);assert.match(p.texto(),/Dejar \$30\.00 a favor/);assert.equal(favor(p)[0].p.checked,false);p.cambiar(p.casilla('a favor'),true);assert.match(p.texto(),/\$970\.00 a las facturas y \$30\.00 a favor/);p.cambiar(factura(p,'88'),false);assert.equal(favor(p)[0].p.checked,false);
 p=marcado();p.cambiar(p.campo('proveedor'),'q');assert.equal(favor(p).length,0);p.cambiar(p.campo('proveedor'),'p');assert.equal(favor(p)[0].p.checked,false);
});
test('uso: sin facturas o con una sin liquidar no se ofrece dejar dinero a favor',()=>{
 const p=abrir(deMil);p.cambiar(p.campo('categoria'),'pago_factura');assert.equal(favor(p).length,0);
 p.cambiar(factura(p,'77'),true);p.cambiar(p.todos(x=>x.p.name==='aplicar_f')[0],'900');assert.equal(favor(p).length,0);assert.match(p.texto(),/faltan \$100\.00/);
 assert.equal(favor(conFactura(libre)).length,0,'sin sobrante');
});
const conOrdenes={...libre,proveedores:[...libre.proveedores,{id:'q',nombre:'Otro',activo:true}],ordenes:[{id:'o1',folio:'OC-1',proveedor_id:'p'},{id:'o2',folio:'OC-2',proveedor_id:'q'}]};
const opciones=c=>c.hijos.map(o=>o.p.value);
test('uso: el anticipo pide motivo y ofrece solo las órdenes del proveedor elegido; cambiarlo borra la orden',async()=>{
 const p=abrir(conOrdenes);p.cambiar(p.campo('categoria'),'anticipo');
 assert.equal(p.campo('motivo_anticipo').p.required,true);assert.deepEqual(opciones(p.campo('orden')),['','o1']);assert.equal(p.campo('orden').p.required,undefined);
 assert.match(p.texto(),/pago de \$100\.00 a favor de este proveedor/);assert.equal(p.todos(x=>x.p.name==='sucursal').length,0);
 p.cambiar(p.campo('orden'),'o1');p.cambiar(p.campo('proveedor'),'q');assert.deepEqual(opciones(p.campo('orden')),['','o2']);assert.equal(p.campo('orden').p.value,'');
 p.cambiar(p.campo('proveedor'),'p');assert.equal(p.campo('orden').p.value,'','no regresa');
 p.cambiar(p.campo('orden'),'o1');p.cambiar(p.campo('motivo_anticipo'),'Anticipo de obra');await p.enviar();
 const {categoria,proveedor,orden,motivo_anticipo}=p.enviados[0];assert.deepEqual({categoria,proveedor,orden,motivo_anticipo},{categoria:'anticipo',proveedor:'p',orden:'o1',motivo_anticipo:'Anticipo de obra'});
 // Al cambiar de categoría no se arrastran los campos del anticipo, ni al revés.
 p.cambiar(p.campo('categoria'),'gasto');p.cambiar(p.campo('cuenta_pl'),'renta');await p.enviar();assert.ok(!('orden' in p.enviados[1])&&!('motivo_anticipo' in p.enviados[1]));
 p.cambiar(p.campo('categoria'),'anticipo');await p.enviar();assert.ok(!('cuenta_pl' in p.enviados[2])&&!('sucursal' in p.enviados[2]));
});
test('uso: si no se pudieron leer las órdenes, el anticipo sigue disponible y lo dice',()=>{
 const p=abrir({...libre,ordenes:null});p.cambiar(p.campo('categoria'),'anticipo');
 assert.match(p.texto(),/No se pudieron cargar las órdenes de compra/);assert.equal(p.todos(x=>x.p.name==='orden').length,0);assert.ok(p.campo('motivo_anticipo'));
});
test('uso: un pago de anticipo ya registrado se sigue ofreciendo para emparejar',()=>{
 const p=abrir({...libre,candidatos:[{...pagoZ,monto:100}]});p.cambiar(p.campo('categoria'),'anticipo');
 assert.match(p.texto(),/Ya hay un pago de \$100\.00 a Harinas/);p.pulsar('Emparejar con ese pago');assert.equal(p.campo('documento').p.checked,true);
});
test('uso: Deshacer dice de qué facturas se quita el saldo aplicado, o que no se pudo confirmar',()=>{
 const ver=x=>abrir({...hecho({tipo:'anticipo',pago_creado_id:'pg'}),...x}).texto();
 assert.match(ver({liberadas:{pago:[],saldo:['F-22','A7']}}),/También se quita el saldo a favor que se aplicó después a: F-22, A7\. Esas facturas vuelven a deber ese monto\./);
 assert.match(ver({}),/Se anula el pago y se quita su saldo a favor\./);assert.doesNotMatch(ver({}),/recupera|También se quita|No se pudo/);
 assert.match(ver({liberadas:null}),/No se pudo consultar qué facturas vuelven a quedar por pagar\. Recarga la página antes de deshacer\./);
 // Pago de factura: todas las que pagó y, aparte, a las que se les aplicó el saldo después.
 const pago=l=>abrir({...hecho({tipo:'pago_factura',pago_creado_id:'pg'}),liberadas:l}).texto();
 assert.match(pago({pago:['F-10','F-11'],saldo:['F-22']}),/Se anula el pago\. Recuperan el saldo que cubrió este pago: F-10, F-11\. También se quita el saldo a favor que se aplicó después a: F-22\./);
 assert.match(pago({pago:['F-10'],saldo:[]}),/Recupera el saldo que cubrió este pago: F-10\./);
 assert.match(pago(null),/No se pudo consultar qué facturas/);assert.doesNotMatch(abrir({...hecho(),liberadas:null}).texto(),/Se anula el pago/);
});

test('uso: al elegir proveedor en Pago de factura avisa del saldo a favor que ya hay, sin bloquear',async()=>{
 const con={...deMil,proveedores:[...deMil.proveedores,{id:'q',nombre:'Otro',activo:true}],saldosFavor:{p:30.5}},p=abrir(con),TEXTO=/Este proveedor tiene \$30\.50 a favor\. Aplícalo a la factura antes de pagar\./;
 const liga=()=>p.todos(x=>x.tipo==='a'&&/^Ver (la factura|el proveedor) en otra pestaña$/.test(x.hijos.join(''))).map(x=>[x.p.href,x.p.target]);
 assert.doesNotMatch(p.texto(),TEXTO);p.cambiar(p.campo('categoria'),'pago_factura');assert.match(p.texto(),TEXTO);
 assert.deepEqual(liga(),[['/compras/proveedores/p','_blank']]);p.cambiar(factura(p,'88'),true);assert.deepEqual(liga(),[['/compras/facturas/g?pestana=pagos','_blank']]);
 await p.enviar();assert.equal(p.enviados.length,1);
 p.cambiar(p.campo('proveedor'),'q');assert.doesNotMatch(p.texto(),/tiene .* a favor/);p.cambiar(p.campo('proveedor'),'p');
 p.cambiar(p.campo('categoria'),'anticipo');assert.doesNotMatch(p.texto(),TEXTO);
 // Una sola factura pendiente: ya se sabe a cuál aplicarlo.
 const u=abrir({...libre,saldosFavor:{p:1}});u.cambiar(u.campo('categoria'),'pago_factura');assert.equal(u.todos(x=>x.tipo==='a'&&x.p.href==='/compras/facturas/f?pestana=pagos').length,1);
});
test('uso: si no se pudo leer el saldo a favor lo dice y el panel sigue en uso',()=>{
 const p=abrir({...deMil,saldosFavor:null});p.cambiar(p.campo('categoria'),'pago_factura');
 assert.deepEqual(p.avisos(),['No se pudo consultar el saldo a favor. Recarga la página.']);assert.ok(p.boton('Guardar'));assert.ok(factura(p,'77'));
 p.cambiar(p.campo('categoria'),'anticipo');assert.deepEqual(p.avisos(),[]);
});
