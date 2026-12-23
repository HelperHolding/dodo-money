import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Node strip-types requiere extensión explícita.
import { resumenBancos, resumenEfectivo } from './efectivo.ts';

const sucursales=[{id:'b',nombre:'Zapopan-10 Otra'},{id:'a',nombre:'Zapopan-1 La Calma'},{id:'c',nombre:'Zapopan-2 Tec'}];
test('efectivo: bóveda y caja chica por sucursal, sin morralla y con centavos exactos',()=>{
 const r=resumenEfectivo([{sucursal_id:'a',tipo:'boveda',saldo:'0.10'},{sucursal_id:'a',tipo:'caja_chica',saldo:0.2},{sucursal_id:'a',tipo:'cambios',saldo:3000},
  {sucursal_id:'b',tipo:'boveda',saldo:1000.5},{sucursal_id:'c',tipo:'boveda',saldo:0}],sucursales);
 assert.deepEqual(r,{filas:[{id:'a',nombre:'Zapopan-1 La Calma',boveda:0.1,cajaChica:0.2,total:0.3},{id:'b',nombre:'Zapopan-10 Otra',boveda:1000.5,cajaChica:0,total:1000.5}],
  sinEfectivo:['Zapopan-2 Tec'],boveda:1000.6,cajaChica:0.2,total:1000.8});
});
test('efectivo: un saldo negativo se ve y resta; dos que se cancelan no se esconden',()=>{
 const r=resumenEfectivo([{sucursal_id:'a',tipo:'boveda',saldo:50},{sucursal_id:'a',tipo:'caja_chica',saldo:-50}],sucursales);
 assert.equal(r.filas.length,1);assert.equal(r.filas[0].cajaChica,-50);assert.equal(r.total,0);
});
test('bancos: suma solo cuentas con saldo y dice de qué fechas es',()=>{
 assert.deepEqual(resumenBancos([{saldo_final:'100.10',ultima_fecha:'2026-12-20'},{saldo_final:200.2,ultima_fecha:'2026-11-17'},{saldo_final:null,ultima_fecha:null}]),
  {total:300.3,cuentas:2,sinSaldo:1,desde:'2026-11-17',hasta:'2026-12-20'});
 assert.deepEqual(resumenBancos([]),{total:0,cuentas:0,sinSaldo:0,desde:null,hasta:null});
});
