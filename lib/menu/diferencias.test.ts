import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Extensión explícita para las pruebas con Node strip-types.
import {cobrosDodo,cobrosRappi,normalizarNombre} from './cobros.ts';
// @ts-expect-error Extensión explícita para las pruebas con Node strip-types.
import {diferencias} from './diferencias.ts';
const ped=(id:string,tipo='en_tienda',extra={})=>({sucursal_id:'s',fecha:'2026-12-16',hora:'13:00:00',tipo,estado:'entregado',agregador:null,origen:'mostrador',...extra});
const L=(pedido_id:string,dodo_id:number,precio:number,combo:string|null=null,p=ped(pedido_id))=>({pedido_id,dodo_id,nombre:'P'+dodo_id,precio_sin_descuento:precio,combo,pedidos:p});
const porDodo=new Map([[1,'A1'],[2,'A2']]),combos=new Map([[normalizarNombre('Solo Dodo'),'C1']]);
test('cobros Dodo IS: tienda y entrega por tipo; personal, cancelados y agregador fuera',()=>{
 const c=cobrosDodo([L('p1',1,149),L('p2',1,159,null,ped('p2','entrega')),L('p3',1,1,null,ped('p3','personal')),
  L('p4',1,149,null,ped('p4','en_tienda',{estado:'cancelado'})),L('p5',1,180,null,ped('p5','entrega',{agregador:'Rappi'}))],porDodo,combos);
 assert.deepEqual(c.map((x:{canal:string;precio:number})=>[x.canal,x.precio]),[['tienda',149],['entrega',159]]);
});
test('cobros Dodo IS: un combo suma sus piezas; dos combos iguales en un pedido son dos cobros',()=>{
 const c=cobrosDodo([L('p1',1,150,'Solo Dodo'),L('p1',2,30,'Solo Dodo'),L('p1',1,150,'Solo Dodo'),L('p1',2,30,'Solo Dodo')],porDodo,combos);
 assert.deepEqual(c.map((x:{articulo_id:string;precio:number})=>[x.articulo_id,x.precio]),[['C1',180],['C1',180]]);
});
test('cobros Rappi: precio unitario, canal por tienda, artículo por producto o combo; solo Finalizado',()=>{
 const o=(t:string,estado='Finalizado')=>({sucursal_id:'s',fecha:'2026-12-16',hora:'20:00:00',estado,tienda_id:t});
 const c=cobrosRappi([{rappi_id:'1',producto_id:10,nombre:'Pepperoni',cantidad:2,importe:330,rappi_ordenes:o('MX1')},
  {rappi_id:'2',producto_id:11,nombre:'Combo',cantidad:1,importe:240,rappi_ordenes:o('MX2')},
  {rappi_id:'3',producto_id:10,nombre:'Pepperoni',cantidad:1,importe:165,rappi_ordenes:o('MX1','Cancelado')}],
  new Map([['MX1','rappi'],['MX2','rappi_turbo']]),new Map([[10,{dodo_id:1,menu_articulo_id:null}],[11,{dodo_id:null,menu_articulo_id:'C1'}]]),porDodo);
 assert.deepEqual(c.map((x:{canal:string;articulo_id:string;precio:number})=>[x.canal,x.articulo_id,x.precio]),[['rappi','A1',165],['rappi_turbo','C1',240]]);
});
const precio=(canal:string,precio:number|null,se_vende=true,desde='2026-12-01')=>({articulo_id:'A1',sucursal_id:'s',canal,precio,se_vende,vigente_desde:desde,nota:null});
const cobro=(canal:string,precio:number,fecha='2026-12-16',articulo_id:string|null='A1')=>({articulo_id,nombre:'Pepperoni',sucursal_id:'s',canal,fecha,hora:'12:00:00',precio,dodo_id:1});
test('diferencias: precio distinto, vendido apagado, sin precio y sin artículo',()=>{
 const d=diferencias([cobro('tienda',139),cobro('tienda',139,'2026-12-15'),cobro('tienda',149),cobro('rappi',165),cobro('entrega',159),cobro('didi',100,'2026-12-16',null)],
  [precio('tienda',149),precio('rappi',null,false)]);
 const t=Object.fromEntries(d.map((x:{canal:string})=>[x.canal,x]));
 assert.equal(t.tienda.tipo,'precio');assert.equal(t.tienda.lista,149);assert.equal(t.tienda.cobrado,139);assert.equal(t.tienda.pedidos,2);assert.equal(t.tienda.fecha,'2026-12-16');
 assert.equal(t.rappi.tipo,'apagado');
 assert.equal(t.entrega.tipo,'sin_precio');
 assert.equal(t.didi.tipo,'sin_articulo');
});
test('diferencias: se compara contra el precio que regía el día del cobro, con tolerancia de un centavo',()=>{
 assert.deepEqual(diferencias([cobro('tienda',149.004,'2026-12-16')],[precio('tienda',149),precio('tienda',159,true,'2026-12-18')]),[]);
});
test('cobros Dodo IS: precio nulo, cero o no numérico no genera cobro; pieza de combo en 0 sí suma',()=>{
 const c=cobrosDodo([{...L('p1',1,149),precio_sin_descuento:null},L('p2',1,0),L('p3',1,NaN)],porDodo,combos);
 assert.deepEqual(c,[]);
 const k=cobrosDodo([L('p4',1,0,'Solo Dodo'),L('p4',2,180,'Solo Dodo'),{...L('p4',1,0,'Solo Dodo'),precio_sin_descuento:null}],porDodo,combos);
 assert.deepEqual(k.map((x:{precio:number})=>x.precio),[180]);
 assert.deepEqual(cobrosDodo([L('p5',1,0,'Solo Dodo')],porDodo,combos),[]);
});
test('cobros Rappi: importe cero o inválido no genera cobro',()=>{
 const o={sucursal_id:'s',fecha:'2026-12-16',hora:'20:00:00',estado:'Finalizado',tienda_id:'MX1'};
 const c=cobrosRappi([{rappi_id:'1',producto_id:10,nombre:'P',cantidad:1,importe:0,rappi_ordenes:o},{rappi_id:'2',producto_id:10,nombre:'P',cantidad:1,importe:NaN,rappi_ordenes:o}],
  new Map([['MX1','rappi']]),new Map([[10,{dodo_id:1,menu_articulo_id:null}]]),porDodo);
 assert.deepEqual(c,[]);
});
test('cobros Dodo IS: con el tamaño del combo conocido, piezas repetidas siguen siendo un solo cobro',()=>{
 const pc=new Map([['C1',3]]);
 const una=[L('p1',1,100,'Solo Dodo'),L('p1',1,100,'Solo Dodo'),L('p1',2,30,'Solo Dodo')];
 assert.deepEqual(cobrosDodo(una,porDodo,combos,pc).map((x:{precio:number})=>x.precio),[230]);
 assert.deepEqual(cobrosDodo([...una,...una],porDodo,combos,pc).map((x:{precio:number})=>x.precio),[230,230]);
});
test('diferencias: tolerancia en centavos enteros (149.01 pasa, 149.02 no)',()=>{
 assert.deepEqual(diferencias([cobro('tienda',149.01)],[precio('tienda',149)]),[]);
 assert.equal(diferencias([cobro('tienda',149.02)],[precio('tienda',149)]).length,1);
});
