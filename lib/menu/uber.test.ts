import test from 'node:test';
import assert from 'node:assert/strict';
import {sugerirArticulo} from './uber.ts';
const A=(id:string,nombre:string,tipo:'producto'|'combo'='producto',nombre_dodo:string|null=null)=>({id,nombre,nombre_dodo,tipo});
const lista=[A('p1','Pepperoni'),A('p2','Pepperoni 35 cm'),A('c1','Combo Pareja','combo','Combo Pareja Dodo'),A('d1','Dip Ranch'),A('d2','Dip  Ranch')];
test('sugerirArticulo: nombre completo con « · » como espacio, sin acentos ni mayúsculas',()=>{
 assert.equal(sugerirArticulo('PEPPERONI · 35 cm',lista),'p2');
});
test('sugerirArticulo: sin coincidencia completa prueba el nombre sin opciones',()=>{
 assert.equal(sugerirArticulo('Pepperoni · Tradicional 30 cm',lista),'p1');
});
test('sugerirArticulo: un combo se reconoce por su nombre en Dodo IS',()=>{
 assert.equal(sugerirArticulo('Combo Pareja Dodo',lista),'c1');
 assert.equal(sugerirArticulo('combo pareja dodo · refresco',lista),'c1');
});
test('sugerirArticulo: null si no hay coincidencia o hay más de una',()=>{
 assert.equal(sugerirArticulo('Hawaiana',lista),null);
 assert.equal(sugerirArticulo('Dip Ranch',lista),null);
});
