import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Extensión explícita para las pruebas con Node strip-types.
import {precioVigente,preciosVigentes,claveMenu,primeraFechaPosterior} from './vigente.ts';
// @ts-expect-error Extensión explícita para las pruebas con Node strip-types.
import {CANALES,esCanal} from './canales.ts';
const p=(canal:string,precio:number|null,desde:string,se_vende=true)=>({articulo_id:'a',sucursal_id:'s',canal,precio,se_vende,vigente_desde:desde,nota:null});
const lista=[p('tienda',149,'2026-12-01'),p('tienda',159,'2026-12-18'),p('rappi',165,'2026-11-01'),p('rappi',null,'2026-12-10',false)];
test('canales: los seis, en orden, con su comisión',()=>{
 assert.deepEqual(CANALES.map((c:{clave:string})=>c.clave),['tienda','entrega','rappi','rappi_turbo','didi','uber']);
 assert.ok(esCanal('didi'));assert.ok(!esCanal('telefono'));
});
test('precio vigente: el de mayor fecha que ya empezó; uno de mañana no cuenta',()=>{
 assert.equal(precioVigente(lista,'a','s','tienda','2026-12-17')!.precio,149);
 assert.equal(precioVigente(lista,'a','s','tienda','2026-12-18')!.precio,159);
 assert.equal(precioVigente(lista,'a','s','tienda','2026-11-30'),null);
});
test('precio vigente: el historial de un canal no tapa al otro',()=>{
 assert.equal(precioVigente(lista,'a','s','rappi','2026-12-17')!.se_vende,false);
 assert.equal(precioVigente(lista,'a','s','rappi','2026-12-09')!.precio,165);
 const m=preciosVigentes(lista,'2026-12-17');
 assert.equal(m.get(claveMenu('a','s','tienda'))!.precio,149);
 assert.equal(m.get(claveMenu('a','s','rappi'))!.precio,null);
 assert.equal(m.size,2);
});
test('precio posterior: la primera fecha futura de ese artículo, sucursal y canal; null si no hay',()=>{
 const f=(canal:string,vigente_desde:string,articulo_id='A')=>({articulo_id,sucursal_id:'s',canal,precio:100,se_vende:true,vigente_desde,nota:null});
 const ps=[f('tienda','2026-12-01'),f('tienda','2027-02-01'),f('tienda','2027-01-01'),f('entrega','2026-12-20'),f('tienda','2026-12-25','B')];
 assert.equal(primeraFechaPosterior(ps,'A','s','tienda','2026-12-10'),'2027-01-01');
 assert.equal(primeraFechaPosterior(ps,'A','s','tienda','2027-02-01'),null);
 assert.equal(primeraFechaPosterior(ps,'A','s','didi','2026-12-10'),null);
});
