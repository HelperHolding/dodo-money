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
