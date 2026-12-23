import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Extensión explícita para las pruebas con Node strip-types.
import {margenCanal,estadoMargen,UMBRAL_MARGEN} from './margen.ts';
test('margen por canal: bruto y con comisión sobre el precio con IVA',()=>{
 const m=margenCanal(116,30,18);
 assert.equal(Math.round(m.bruto!*100)/100,70);
 assert.equal(Math.round(m.conComision!*100)/100,49.12);
 assert.equal(Math.round(m.comision!*100)/100,20.88);
});
test('margen por canal: sin comisión vigente → con comisión pendiente; sin precio o costo → todo pendiente',()=>{
 assert.deepEqual(margenCanal(116,30,null),{bruto:margenCanal(116,30,0).bruto,conComision:null,comision:null});
 assert.deepEqual(margenCanal(null,30,18),{bruto:null,conComision:null,comision:null});
 assert.deepEqual(margenCanal(116,null,18),{bruto:null,conComision:null,comision:null});
});
test('estado del margen contra el umbral de 60 %',()=>{
 assert.equal(UMBRAL_MARGEN,60);
 assert.equal(estadoMargen(60),'bien');assert.equal(estadoMargen(59.99),'bajo');assert.equal(estadoMargen(null),null);
 assert.equal(estadoMargen(50,45),'bien');
});
