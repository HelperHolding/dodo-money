import test from 'node:test';
import assert from 'node:assert/strict';
import {cobrosDodo} from './cobros.ts';
const L=(pedido_id:string,origen:string|undefined)=>({pedido_id,dodo_id:1,nombre:'P1',precio_sin_descuento:149,combo:null,
 pedidos:{sucursal_id:'s1',fecha:'2026-12-10',hora:'12:00:00',tipo:'en_tienda',estado:'entregado',agregador:null,origen}});
test('cobrosDodo: solo origenes de cliente como Costeo; otro (comida de personal) se omite',()=>{
 const c=cobrosDodo([L('a','mostrador'),L('b','kiosco'),L('c','app'),L('d','sitio'),L('e','otro')],new Map(),new Map());
 assert.deepEqual(c.map(x=>x.precio),[149,149,149,149]);
 assert.equal(c.length,4);
});
import {cobrosUber} from './cobros.ts';
const U=(over:Partial<{cantidad:number;importe:number;estado:string;producto_id:number}>={})=>({uber_id:'u1',producto_id:over.producto_id??1,nombre:'Pepperoni · 35 cm',cantidad:over.cantidad??1,importe:over.importe??149,
 uber_ordenes:{sucursal_id:'s1',fecha:'2026-12-17',hora:'21:33:00',estado:over.estado??'Finalizado'}});
test('cobrosUber: precio = importe ÷ cantidad en centavos, canal uber y artículo del producto ligado',()=>{
 const c=cobrosUber([U({cantidad:3,importe:100}),U({producto_id:2})],new Map([[1,{menu_articulo_id:'a1'}],[2,{menu_articulo_id:null}]]));
 assert.deepEqual(c,[
  {articulo_id:'a1',nombre:'Pepperoni · 35 cm',sucursal_id:'s1',canal:'uber',fecha:'2026-12-17',hora:'21:33:00',precio:33.33,dodo_id:null},
  {articulo_id:null,nombre:'Pepperoni · 35 cm',sucursal_id:'s1',canal:'uber',fecha:'2026-12-17',hora:'21:33:00',precio:149,dodo_id:null}]);
});
test('cobrosUber: omite cancelados, cantidad o importe en cero y productos desconocidos quedan sin artículo',()=>{
 const c=cobrosUber([U({estado:'Cancelado'}),U({cantidad:0}),U({importe:0}),U({producto_id:9})],new Map());
 assert.equal(c.length,1);assert.equal(c[0].articulo_id,null);
});
