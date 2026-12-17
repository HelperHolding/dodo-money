import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Extensión explícita para las pruebas con Node strip-types.
import {proponerPrecios} from './propuesta.ts';
// @ts-expect-error Extensión explícita para las pruebas con Node strip-types.
import {aplicarLote} from './lote.ts';
// @ts-expect-error Extensión explícita para las pruebas con Node strip-types.
import {claveMenu} from './vigente.ts';
const c=(canal:string,precio:number,fecha:string,hora='12:00:00',articulo_id:string|null='A1')=>({articulo_id,nombre:'P',sucursal_id:'s',canal,fecha,hora,precio,dodo_id:1});
test('propuesta: el último cobro por artículo, sucursal y canal; tienda y entrega por separado',()=>{
 const p=proponerPrecios([c('tienda',139,'2026-12-01'),c('tienda',149,'2026-12-10'),c('tienda',145,'2026-12-10','09:00:00'),c('entrega',159,'2026-12-05'),c('tienda',99,'2026-12-11','12:00:00',null)],new Map());
 assert.deepEqual(p.map((x:{canal:string;precio:number;fuente:string})=>[x.canal,x.precio,x.fuente]).sort(),[['entrega',159,'cobrado'],['tienda',149,'cobrado']]);
});
test('propuesta: no toca lo que ya tiene precio vigente (la copia de la lista Rappi manda)',()=>{
 const existentes=new Map([[claveMenu('A1','s','rappi'),{articulo_id:'A1',sucursal_id:'s',canal:'rappi',precio:165,se_vende:true,vigente_desde:'2026-12-01',nota:null}]]);
 assert.deepEqual(proponerPrecios([c('rappi',150,'2026-12-10')],existentes),[]);
});
test('lote: fijar o sumar, a centavos; un resultado ≤ 0 o sin precio actual al sumar rechaza todo',()=>{
 assert.deepEqual(aplicarLote([{articulo_id:'a',precio:100},{articulo_id:'b',precio:120.5}],{modo:'sumar',monto:10}),{ok:true,nuevos:[{articulo_id:'a',precio:110},{articulo_id:'b',precio:130.5}]});
 assert.deepEqual(aplicarLote([{articulo_id:'a',precio:null}],{modo:'fijar',monto:99}),{ok:true,nuevos:[{articulo_id:'a',precio:99}]});
 assert.equal(aplicarLote([{articulo_id:'a',precio:40},{articulo_id:'b',precio:100}],{modo:'sumar',monto:-50}).ok,false);
 assert.equal(aplicarLote([{articulo_id:'a',precio:null}],{modo:'sumar',monto:10}).ok,false);
 assert.equal(aplicarLote([{articulo_id:'a',precio:100}],{modo:'fijar',monto:10.005}).ok,false);
 assert.equal(aplicarLote([],{modo:'fijar',monto:10}).ok,false);
});
test('lote: límites de precio',()=>{
 const a=[{articulo_id:'a',precio:100}];
 assert.equal(aplicarLote(a,{modo:'fijar',monto:100000}).ok,false);
 assert.equal(aplicarLote(a,{modo:'sumar',monto:99900}).ok,false);
 assert.equal(aplicarLote(a,{modo:'fijar',monto:0}).ok,false);
 assert.equal(aplicarLote(a,{modo:'fijar',monto:-5}).ok,false);
 assert.equal(aplicarLote(a,{modo:'fijar',monto:99999.99}).ok,true);
});
test('propuesta: sin tienda Rappi Turbo marcada no se propone el canal rappi (se mezclaría con Turbo)',()=>{
 const cobros=[c('rappi',189,'2026-12-10'),c('tienda',149,'2026-12-10'),c('rappi_turbo',179,'2026-12-10')];
 const sin=proponerPrecios(cobros,new Map(),{turboMarcado:false}).map((x:{canal:string})=>x.canal).sort();
 assert.deepEqual(sin,['rappi_turbo','tienda']);
 const con=proponerPrecios(cobros,new Map(),{turboMarcado:true}).map((x:{canal:string})=>x.canal).sort();
 assert.deepEqual(con,['rappi','rappi_turbo','tienda']);
});
