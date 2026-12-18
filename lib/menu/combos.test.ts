import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Extensión explícita para las pruebas con Node strip-types.
import {costoCombo} from './combos.ts';
const costos=new Map<number,number|null>([[1,40],[2,55.5],[3,12],[4,null]]);
test('combo: suma por grupo la opción más cara por su cantidad',()=>{
 const r=costoCombo([{grupo:1,dodo_id:1,cantidad:2},{grupo:1,dodo_id:2,cantidad:2},{grupo:2,dodo_id:3,cantidad:1}],costos);
 assert.equal(r.costo,123);
 assert.equal(r.elegidas.get(1),2);
 assert.deepEqual(r.sinCosto,[]);
});
test('combo: una opción sin costo deja pendiente todo el combo (podría ser la más cara)',()=>{
 const r=costoCombo([{grupo:1,dodo_id:1,cantidad:1},{grupo:1,dodo_id:4,cantidad:1}],costos);
 assert.equal(r.costo,null);assert.deepEqual(r.sinCosto,[4]);
});
test('combo: sin piezas, cantidades inválidas o producto desconocido → pendiente',()=>{
 assert.equal(costoCombo([],costos).costo,null);
 assert.equal(costoCombo([{grupo:1,dodo_id:1,cantidad:0}],costos).costo,null);
 assert.equal(costoCombo([{grupo:1,dodo_id:99,cantidad:1}],costos).costo,null);
 assert.equal(costoCombo([{grupo:1,dodo_id:3,cantidad:1}],new Map([[3,0]])).costo,0);
});
