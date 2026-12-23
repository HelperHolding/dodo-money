import test from "node:test";
import assert from "node:assert/strict";
import {shareRappiPos} from "./shareRappi.ts";

const dia=(fecha:string,total:number,sucursal_id="s")=>({sucursal_id,fecha,total});

test("share Rappi vs POS: POS es Dodo IS menos el agregador y el share es Rappi entre Rappi + POS",()=>{
 // Dodo IS: 1,000 + 1,200; ese segundo día trae 200 de agregador (Rappi capturado en Dodo IS) → POS 2,000.
 const r=shareRappiPos({rappi:500,turbo:100,dodo:[dia("2026-11-01",1000),dia("2026-11-02",1200)],agregador:[dia("2026-11-02",200)]});
 assert.deepEqual(r,{pos:2000,rappi:500,full:400,turbo:100,share:.2});
});

test("share Rappi vs POS: centavos exactos, agregador de otra sucursal no resta y sin venta no hay share",()=>{
 const r=shareRappiPos({rappi:10.1,turbo:0,dodo:[dia("2026-11-01",0.1),dia("2026-11-01",0.2,"t")],agregador:[dia("2026-11-01",0.2,"x")]});
 assert.equal(r.pos,0.3);assert.equal(r.full,10.1);assert.equal(r.turbo,0);
 assert.equal(shareRappiPos({rappi:0,turbo:0,dodo:[],agregador:[]}).share,null);
});

test("share Rappi vs POS: nunca da POS negativo ni Turbo mayor que Rappi",()=>{
 const r=shareRappiPos({rappi:50,turbo:80,dodo:[dia("2026-11-01",100)],agregador:[dia("2026-11-01",150)]});
 assert.equal(r.pos,0);assert.equal(r.turbo,50);assert.equal(r.full,0);assert.equal(r.share,1);
});
