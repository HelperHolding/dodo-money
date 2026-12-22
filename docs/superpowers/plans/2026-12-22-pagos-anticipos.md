# Pagos realizados y saldo a favor · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que administración consulte todos los pagos en una sola lista y registre, aplique y siga el dinero a favor con cada proveedor.

**Architecture:** El pago conserva lo que sobra en `pagos.a_favor`; lo que reconoce un proveedor sin que salga dinero vive en `proveedor_saldos`. Los dos se consumen con `saldo_aplicaciones` y se leen juntos en la vista `saldos_favor`. `pagado_factura` suma las dos tablas de aplicaciones, así que saldos, estados y candados existentes siguen valiendo. Las reglas de pantalla son funciones puras en `lib/compras/`.

**Tech Stack:** Next.js (App Router, server actions), React 19 `useActionState`, Supabase/Postgres, `node:test`, PGlite.

**Spec:** `docs/superpowers/specs/2026-12-22-pagos-anticipos-design.md`

## Global Constraints

- Rama `feat/pagos-anticipos` en `../wt-pagos-anticipos`. Nunca commit ni push a `main`; nunca `--allow-empty` ni omitir hooks.
- Cada commit termina con `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.
- Solo `admin` escribe (`exigir_admin_compras()`); `corporativo` consulta (`ve_compras()`).
- El saldo es de un proveedor **y** una razón social, en pesos. Nunca se aplica solo.
- Anticipo y pago de más: solo `transferencia` y `tarjeta`.
- Siempre: aplicado al registrar + `a_favor` = monto. Disponible = original − aplicaciones con `quitada_en` nulo.
- Solo se deja saldo a favor si las facturas elegidas quedan liquidadas.
- Los pagos existentes quedan con `a_favor = 0`; no se corrige nada hacia atrás, tampoco Sigma.
- Motivos: 5 a 500 caracteres al registrar, 5 a 1,000 al quitar o anular. Referencia: 3 a 200.
- Textos en español, tarjetas y renglones existentes, sin desplazamiento horizontal a 375 px.
- Cada prueba nueva se agrega a la lista `test` de `package.json`; si no, `npm test` no la corre.
- La migración la ejecuta Sebastián; su «PRUEBAS OK» se exige antes de integrar el PR.
- Sin datos bancarios, RFC ni nombres reales de proveedores en pruebas o documentos.

## Review Focus

- Dos personas aplican el mismo saldo a la vez, o se reenvía el formulario: no se gasta dos veces (Tarea 1).
- Se anula un pago cuyo saldo ya cubrió otra factura: esa factura vuelve a quedar por pagar, no «pagada» (Tarea 1).
- La búsqueda trae `%`, `_`, comillas, acentos o `$1,250.50`: se busca literal, encuentra el monto y no falla (Tarea 2).
- Falla la lectura del saldo a favor: la factura avisa; no muestra $0.00 ni oculta la sección (Tarea 6).
- El total pagado se escribe menor que lo aplicado, o ambiguo como `1.000,50`: se avisa y no se registra (Tareas 3 y 5).

## Archivos

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/20261223120000_pagos_saldo_favor.sql` | Columnas, tablas, vista, funciones y permisos |
| `supabase/pruebas/20261223120000_pagos_saldo_favor.sql` | Prueba que corre Sebastián |
| `tests/apoyo/baseBanca.mjs` | Base PGlite compartida (sale de `bancaCategorizar.test.mjs`) |
| `tests/pagosSaldoFavor.test.mjs` | Pruebas de la migración |
| `lib/compras/saldos.ts` | Orden de los orígenes, monto propuesto, sobrante del pago |
| `lib/compras/pagosRealizados.ts` | Filtros de URL y tipos de la lista |
| `app/compras/saldos/datos.ts`, `acciones.ts` | Leer y escribir saldos |
| `app/compras/saldos/AplicarSaldo.tsx`, `AplicacionesSaldo.tsx`, `SaldoProveedor.tsx` | Aplicar en factura y pago, historial, sección del proveedor |
| `app/compras/pagos/realizados/page.tsx` | Lista de pagos realizados |
| `app/compras/pagos/nuevo/FormAnticipo.tsx` | Captura del anticipo |

---

### Task 1: Base de datos del saldo a favor

**Files:**
- Create: `supabase/migrations/20261223120000_pagos_saldo_favor.sql`, `tests/apoyo/baseBanca.mjs`, `tests/pagosSaldoFavor.test.mjs`
- Modify: `tests/bancaCategorizar.test.mjs` (solo importa la base), `package.json`

**Interfaces:**
- Produces (SQL):
  - `registrar_pago_con_saldo(p_datos jsonb) → uuid`. Claves: `solicitud, proveedor, empresa, fecha, monto, a_favor, origen, referencia, comprobante, aplicaciones, motivo` (fuera de día), `motivo_anticipo, orden, otro_pago, nota_otro_pago`. Error con `hint='otro_pago'` cuando pide confirmar.
  - `registrar_saldo_reconocido(p_datos jsonb) → uuid`. Claves: `solicitud, proveedor, empresa, fecha, monto, motivo, referencia, documento`.
  - `aplicar_saldo(p_solicitud uuid, p_origen text, p_id uuid, p_factura uuid, p_monto numeric, p_fecha date) → uuid`; `p_origen` es `pago` o `reconocido`.
  - `quitar_saldo_aplicado(p_id uuid, p_motivo text)`, `anular_saldo_reconocido(p_id uuid, p_motivo text)`.
  - Vista `saldos_favor(origen, id, proveedor_id, rfc, fecha, original, aplicado, orden_id, motivo, referencia, anticipo, disponible)`.
  - Internas: `registrar_pago_favor(…9 parámetros de registrar_pago…, p_a_favor numeric) → uuid`, `validar_orden_anticipo(p_orden uuid, p_proveedor uuid, p_rfc text)`.
- Produces (pruebas): `tests/apoyo/baseBanca.mjs` exporta `load, real, M, A, C, S, S2, P, P2, BANCO, CTA, CTA2, IMP, construir({previo, extra}), ser, mov`.

- [ ] **Step 1: Mover la base compartida.** De `tests/bancaCategorizar.test.mjs` pasan a `tests/apoyo/baseBanca.mjs`, sin cambiar su contenido: `load`, `migraciones`, `real`, los identificadores, `CUENTAS`, `BASE`, `reales`, `TRIGGERS`, `construir`, `ser` y `mov` con su contador `fila`. Al bajar una carpeta, `load` y `readdirSync` usan `'../../'`. `real(nombre, antes)` conserva su firma; `construir(previo)` pasa a `construir({previo, extra=''}={})` y ejecuta `extra` justo después de `BASE`. Se exportan todos. En `proveedores` se agregan `activo boolean not null default true` y `nombre_comercial text`. Antes de `factura_ordenes` se agrega:

```sql
create type estado_orden as enum('borrador','enviada','confirmada','cerrada','cancelada');
create table ordenes_compra(id uuid primary key default gen_random_uuid(),folio text not null unique,proveedor_id uuid not null references proveedores(id),
 sucursal_id uuid references sucursales(id),estado estado_orden not null default 'borrador',rfc_receptor text references razones_sociales(rfc));
create table orden_sucursal_correcciones(id uuid primary key,orden_id uuid not null references ordenes_compra(id),sucursal_anterior uuid references sucursales(id),sucursal_nueva uuid references sucursales(id),
 motivo text not null,facturas uuid[] not null,recepciones jsonb not null,usuario_id uuid not null references perfiles(id),creado_en timestamptz not null default now());
create table capex_presupuestos(id uuid primary key default gen_random_uuid(),proyecto_id uuid not null,revision integer not null,categoria text not null,monto numeric(16,2) not null);
create table capex_asignaciones(id uuid primary key default gen_random_uuid(),orden_id uuid references ordenes_compra(id),factura_id uuid references facturas(id),proyecto_id uuid not null,categoria text not null,
 monto numeric(16,2) not null check(monto>0),check(num_nonnulls(orden_id,factura_id)=1));
```

- [ ] **Step 2: Comprobar que mover no rompió nada**

Run: `node --experimental-strip-types --test tests/bancaCategorizar.test.mjs`
Expected: PASS, el mismo número de pruebas que antes de mover.

- [ ] **Step 3: Prueba que falla** — `tests/pagosSaldoFavor.test.mjs`. Agregarla a `package.json`.

```js
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {construir,load,mov,ser,M,A,C,P,P2,S,S2} from './apoyo/baseBanca.mjs';
const NUEVA='20261223120000_pagos_saldo_favor.sql',E='AAA010101AA1',E2='BBB010101BB1';
let copia;
const volcado=()=>copia??=construir().then(async db=>{try{
 // Un pago anterior a la migración: debe quedar con $0.00 a favor.
 await db.exec(`insert into pagos(id,proveedor_id,fecha,monto,forma) values('00000000-0000-0000-0000-0000000000f0','${P2}','2026-12-01',50,'transferencia')`);
 await db.exec(load(M+NUEVA));return await db.dumpDataDir('none');}finally{await db.close();}});
const probar=(n,fn)=>test('saldo a favor: '+n,async()=>{const db=new PGlite({loadDataDir:await volcado()});try{await ser(db,A);await fn(db);}finally{await db.close();}});
const uno=async(db,q,p)=>(await db.query(q,p)).rows[0];
const fac=async(db,total,{prov=P,rfc=E,metodo=null}={})=>(await uno(db,`insert into facturas(uuid,xml_ruta,tipo,fecha_emision,rfc_emisor,nombre_emisor,regimen_emisor,rfc_receptor,subtotal,total,proveedor_id,vence_el,cuenta_pl,sucursal_id,metodo_pago)
 values(gen_random_uuid()::text,'x','ingreso','2026-12-01','R','N','601',$1,$2,$2,$3,'2026-12-10','renta',$4,$5) returning id`,[rfc,total,prov,rfc===E2?S2:null,metodo])).id;
let n=0;
const datos=(x={})=>({solicitud:crypto.randomUUID(),proveedor:P,empresa:E,fecha:'2026-12-11',monto:1000,a_favor:1000,origen:'transferencia',referencia:'REF-'+(++n),comprobante:'pagos/x.pdf',aplicaciones:[],motivo_anticipo:'Anticipo de obra',...x});
const pagar=async(db,x)=>(await uno(db,'select registrar_pago_con_saldo($1) id',[JSON.stringify(datos(x))])).id;
const recon=async(db,x={})=>(await uno(db,'select registrar_saldo_reconocido($1) id',[JSON.stringify({solicitud:crypto.randomUUID(),proveedor:P,empresa:E,fecha:'2026-12-10',monto:400,motivo:'Bonificación',referencia:'NC-'+(++n),documento:'saldos/x.pdf',...x})])).id;
const aplicar=async(db,origen,id,f,monto,{sol=crypto.randomUUID(),fecha='2026-12-12'}={})=>(await uno(db,'select aplicar_saldo($1,$2,$3,$4,$5,$6) id',[sol,origen,id,f,monto,fecha])).id;
const saldo=async(db,id)=>(await uno(db,'select original,aplicado,disponible from saldos_favor where id=$1',[id]));
const estado=async(db,f)=>(await uno(db,'select estado::text e,saldo_factura(id) s from facturas where id=$1',[f]));

probar('lo anterior queda sin saldo a favor',async db=>{
 assert.equal((await uno(db,`select a_favor from pagos`)).a_favor,'0.00');
 assert.equal((await uno(db,'select count(*)::int n from saldos_favor')).n,0);
});
probar('anticipo: sin factura, todo a favor, con cuenta de la razón social',async db=>{
 const id=await pagar(db),p=await uno(db,'select monto,a_favor,rfc_pagador,cuenta_origen,origen_fondos,motivo_anticipo from pagos where id=$1',[id]);
 assert.deepEqual(p,{monto:'1000.00',a_favor:'1000.00',rfc_pagador:E,cuenta_origen:'Banregio ••1234',origen_fondos:'transferencia',motivo_anticipo:'Anticipo de obra'});
 assert.equal((await uno(db,'select anticipo from saldos_favor where id=$1',[id])).anticipo,true);
});
probar('pago de más: liquida la factura y deja la diferencia',async db=>{
 const f=await fac(db,950),id=await pagar(db,{a_favor:50,aplicaciones:[{factura_id:f,monto:950}],motivo_anticipo:''});
 assert.equal((await estado(db,f)).e,'pagada');assert.equal((await saldo(db,id)).disponible,'50.00');
});
probar('pago de más: no deja saldo si una factura queda debiendo, ni si no suma',async db=>{
 const f=await fac(db,950);
 await assert.rejects(pagar(db,{a_favor:100,aplicaciones:[{factura_id:f,monto:900}]}),/primero liquida/i);
 await assert.rejects(pagar(db,{a_favor:40,aplicaciones:[{factura_id:f,monto:950}]}),/no suma/);
 await assert.rejects(pagar(db,{a_favor:0,aplicaciones:[{factura_id:f,monto:950}],monto:950}),/a favor/);
 assert.equal((await uno(db,'select count(*)::int n from pagos')).n,1);
});
probar('anticipo: exige motivo, comprobante, referencia y origen de banco',async db=>{
 await assert.rejects(pagar(db,{motivo_anticipo:'x'}),/motivo/i);
 await assert.rejects(pagar(db,{comprobante:''}),/comprobante/);
 await assert.rejects(pagar(db,{referencia:'a'}),/referencia/);
 for(const origen of ['boveda_acumulado','ventas',null])await assert.rejects(pagar(db,{origen}),/transferencia o tarjeta/);
 await assert.rejects(pagar(db,{fecha:'2026-12-09'}),/día de pago/);
});
probar('anticipo: la orden es del mismo proveedor y razón social, confirmada o cerrada',async db=>{
 const o=async(prov,rfc,e)=>(await uno(db,`insert into ordenes_compra(folio,proveedor_id,rfc_receptor,estado) values($1,$2,$3,$4) returning id`,['OC-'+(++n),prov,rfc,e])).id;
 for(const x of [await o(P2,E,'confirmada'),await o(P,E2,'confirmada'),await o(P,E,'borrador')])await assert.rejects(pagar(db,{orden:x}),/orden/i);
 const buena=await o(P,E,'confirmada'),id=await pagar(db,{orden:buena});
 assert.equal((await uno(db,'select orden_id from saldos_favor where id=$1',[id])).orden_id,buena);
});
probar('repetir la solicitud no duplica; otros datos con la misma se rechazan',async db=>{
 const x=datos(),r=y=>uno(db,'select registrar_pago_con_saldo($1) id',[JSON.stringify(y)]);
 const a=await r(x);assert.deepEqual(await r({...x,comprobante:'pagos/otro.pdf'}),a);
 await assert.rejects(r({...x,monto:900,a_favor:900}),/otro pago/);
});
probar('avisa del pago que Banca ya registró y de la referencia repetida',async db=>{
 const x=datos({referencia:'MISMA'});await uno(db,'select registrar_pago_con_saldo($1)',[JSON.stringify(x)]);
 await assert.rejects(pagar(db,{referencia:'misma',monto:10,a_favor:10}),/referencia ya está/);
 await assert.rejects(pagar(db,{}),/hace .* min/);
});
probar('aplica por partes, no excede el saldo ni la factura y quitar lo devuelve',async db=>{
 const id=await pagar(db),f=await fac(db,600),g=await fac(db,900);
 await assert.rejects(aplicar(db,'pago',id,f,600.01),/debe \$600\.00/);
 const a=await aplicar(db,'pago',id,f,600);
 assert.deepEqual(await estado(db,f),{e:'pagada',s:'0.00'});
 await assert.rejects(aplicar(db,'pago',id,g,500),/solo tiene \$400\.00/);
 await aplicar(db,'pago',id,g,400);assert.deepEqual(await estado(db,g),{e:'parcial',s:'500.00'});
 await assert.rejects(uno(db,'select quitar_saldo_aplicado($1,$2)',[a,'x']),/motivo/i);
 await uno(db,'select quitar_saldo_aplicado($1,$2)',[a,'Factura equivocada']);
 assert.deepEqual(await estado(db,f),{e:'por_pagar',s:'600.00'});assert.equal((await saldo(db,id)).disponible,'600.00');
 await assert.rejects(uno(db,'select quitar_saldo_aplicado($1,$2)',[a,'Otra vez']),/ya se quitó/);
});
probar('aplicar: reenvío, otra razón social, otro proveedor, fecha y factura sin revisar',async db=>{
 const id=await pagar(db),f=await fac(db,300),sol=crypto.randomUUID();
 const a=await aplicar(db,'pago',id,f,100,{sol});assert.equal(await aplicar(db,'pago',id,f,100,{sol}),a);
 assert.equal((await saldo(db,id)).aplicado,'100.00');
 await assert.rejects(aplicar(db,'pago',id,f,50,{sol}),/otros datos/);
 await assert.rejects(aplicar(db,'pago',id,await fac(db,300,{rfc:E2}),10),/razón social/);
 await assert.rejects(aplicar(db,'pago',id,await fac(db,300,{prov:P2}),10),/proveedor/);
 await assert.rejects(aplicar(db,'pago',id,f,10,{fecha:'2026-12-10'}),/fecha/i);
 await assert.rejects(aplicar(db,'pago',id,f,10,{fecha:'2999-01-01'}),/fecha/i);
 await db.query(`insert into reservas_boveda(sucursal_id,factura_id,monto,motivo,fecha_pago) values($1,$2,10,'Reserva','2026-12-12')`,[S,f]);
 await assert.rejects(aplicar(db,'pago',id,f,10),/reserva/);
});
probar('anular el pago devuelve a por pagar todas las facturas que cubrió',async db=>{
 const f=await fac(db,900),g=await fac(db,100),id=await pagar(db,{a_favor:100,aplicaciones:[{factura_id:f,monto:900}]});
 await aplicar(db,'pago',id,g,100);assert.equal((await estado(db,g)).e,'pagada');
 await uno(db,'select anular_pago($1,$2)',[id,'Se registró dos veces']);
 assert.equal((await estado(db,f)).e,'por_pagar');assert.equal((await estado(db,g)).e,'por_pagar');
 assert.equal(await saldo(db,id),undefined);
 assert.match((await uno(db,'select motivo_quitar m from saldo_aplicaciones')).m,/Pago anulado: Se registró/);
});
probar('saldo reconocido: no crea pago, se aplica, y no se anula mientras esté aplicado',async db=>{
 const id=await recon(db),f=await fac(db,404.91,{metodo:'PPD'});
 assert.equal((await uno(db,'select count(*)::int n from pagos')).n,1);
 const a=await aplicar(db,'reconocido',id,f,400);
 assert.equal((await uno(db,'select falta_complemento($1) x',[f])).x,true);
 await assert.rejects(uno(db,'select anular_saldo_reconocido($1,$2)',[id,'Error de captura']),/quita/i);
 await uno(db,'select quitar_saldo_aplicado($1,$2)',[a,'Error de captura']);
 await uno(db,'select anular_saldo_reconocido($1,$2)',[id,'Error de captura']);
 assert.equal(await saldo(db,id),undefined);
});
probar('saldo reconocido: documento obligatorio y referencia sin repetir',async db=>{
 await assert.rejects(recon(db,{documento:''}),/documento/);
 await recon(db,{referencia:'NC-UNICA'});await assert.rejects(recon(db,{referencia:' nc-unica '}),/ya está registrada/);
});
probar('la factura con saldo aplicado no se cancela y su CFDI hereda el saldo',async db=>{
 const id=await pagar(db),f=await fac(db,100);await aplicar(db,'pago',id,f,100);
 await assert.rejects(uno(db,'select cancelar_factura($1,$2)',[f,'Prueba']),/saldo aplicado/);
 const m=(await uno(db,`insert into facturas(origen,folio,tipo,fecha_emision,rfc_emisor,nombre_emisor,regimen_emisor,rfc_receptor,subtotal,total,proveedor_id,vence_el,cuenta_pl) values('manual','G-1','ingreso','2026-12-01','R','N','601','${E}',80,80,'${P}','2026-12-10','renta') returning id`)).id;
 const a=await aplicar(db,'pago',id,m,80),cfdi=await fac(db,80);
 await uno(db,'select sustituir_factura_manual($1,$2)',[cfdi,m]);
 assert.equal((await uno(db,'select factura_id from saldo_aplicaciones where id=$1',[a])).factura_id,cfdi);
 assert.equal((await estado(db,cfdi)).e,'pagada');
});
probar('inversiones: el saldo aplicado cuenta como pagado',async db=>{
 const id=await pagar(db),f=await fac(db,116),pr=crypto.randomUUID();await db.query('update facturas set subtotal=100,iva=16 where id=$1',[f]);
 await db.query(`insert into capex_asignaciones(factura_id,proyecto_id,categoria,monto) values($1,$2,'obra_civil',100)`,[f,pr]);
 await aplicar(db,'pago',id,f,58);
 assert.deepEqual(await uno(db,'select pagado,pagado_con_iva from capex_resumen where proyecto_id=$1',[pr]),{pagado:'50.00',pagado_con_iva:'58.00'});
});
probar('no se corrige la sucursal de una orden cuya factura tiene saldo aplicado',async db=>{
 const id=await pagar(db),f=await fac(db,100),o=(await uno(db,`insert into ordenes_compra(folio,proveedor_id,rfc_receptor,estado) values('OC-X',$1,$2,'confirmada') returning id`,[P,E])).id;
 await db.exec('create table orden_renglones(id uuid,orden_id uuid);create table recepciones_dodo(orden_renglon_id uuid);create table recepciones_app(id uuid,orden_renglon_id uuid,conciliada_en timestamptz)');
 await aplicar(db,'pago',id,f,50);await db.query('insert into factura_ordenes values($1,$2)',[f,o]);
 await assert.rejects(uno(db,'select corregir_sucursal_orden($1,$2,null,$3,$4)',[crypto.randomUUID(),o,S,'Sucursal equivocada']),/saldo a favor aplicado/);
});
probar('permisos: corporativo consulta y no escribe; nadie escribe directo',async db=>{
 const id=await pagar(db);await ser(db,C);
 await assert.rejects(pagar(db),/Corporativo/);await assert.rejects(recon(db),/Corporativo/);
 await db.exec('set role authenticated');
 assert.equal((await saldo(db,id)).disponible,'1000.00');
 await assert.rejects(db.exec('delete from saldo_aplicaciones'),/permission denied/);
 for(const f of ['registrar_pago_favor(uuid,date,numeric,text,text,text,text,jsonb,text,numeric)','validar_orden_anticipo(uuid,uuid,text)'])
  assert.equal((await uno(db,`select has_function_privilege('authenticated','public.${f}','execute') x`)).x,false);
});
```

`authenticated` necesita leer las tablas base en PGlite: en `tests/apoyo/baseBanca.mjs` se agrega `grant usage on schema public,auth to authenticated;grant select on all tables in schema public to authenticated;` al final de `construir`, antes de devolver `db`.

- [ ] **Step 4: Verla fallar**

Run: `node --experimental-strip-types --test tests/pagosSaldoFavor.test.mjs`
Expected: FAIL, `ENOENT … 20261223120000_pagos_saldo_favor.sql`.

- [ ] **Step 5: Migración**

```sql
-- Compras: anticipos, pagos de más y saldos que reconoce el proveedor. No modifica pagos ni facturas anteriores.
-- Ejecutar completo, una sola vez, en el proyecto de dodo-money. O se guarda todo o no se guarda nada.
--  · Si el SQL Editor pide confirmar porque el script puede ser destructivo, es lo esperado: reemplaza una restricción. No borra datos.
--  · Si aparece «lock timeout», alguien estaba usando esas tablas y no se guardó nada: ejecútalo otra vez.
--  · Si aparece «column "a_favor" of relation "pagos" already exists», ya estaba instalado: sigue con la prueba SQL.
begin;
set local lock_timeout='5s';
alter table public.pagos add column a_favor numeric(14,2) not null default 0,
 add column orden_id uuid references public.ordenes_compra(id),
 add column motivo_anticipo text check(motivo_anticipo is null or length(trim(motivo_anticipo)) between 5 and 500);
alter table public.pagos add constraint pagos_a_favor check(a_favor between 0 and monto);
create index pagos_con_saldo on public.pagos(proveedor_id,rfc_pagador) where a_favor>0 and anulado_en is null;
create index pagos_por_fecha on public.pagos(fecha desc,id);

create table public.proveedor_saldos(
 id uuid primary key,proveedor_id uuid not null references public.proveedores(id),rfc text not null references public.razones_sociales(rfc),
 fecha date not null,monto numeric(14,2) not null check(monto>0),motivo text not null check(length(trim(motivo)) between 5 and 500),
 referencia text not null check(length(trim(referencia)) between 3 and 200),documento_ruta text not null check(trim(documento_ruta)<>''),
 creado_por uuid not null default auth.uid() references public.perfiles(id),creado_en timestamptz not null default now(),
 anulado_por uuid references public.perfiles(id),anulado_en timestamptz,motivo_anulacion text,
 check(anulado_en is null or length(trim(coalesce(motivo_anulacion,'')))>=5));
create unique index proveedor_saldos_referencia on public.proveedor_saldos(proveedor_id,lower(trim(referencia))) where anulado_en is null;

create table public.saldo_aplicaciones(
 id uuid primary key,pago_id uuid references public.pagos(id),saldo_id uuid references public.proveedor_saldos(id),
 factura_id uuid not null references public.facturas(id),monto numeric(14,2) not null check(monto>0),fecha date not null,
 creado_por uuid not null default auth.uid() references public.perfiles(id),creado_en timestamptz not null default now(),
 quitada_por uuid references public.perfiles(id),quitada_en timestamptz,motivo_quitar text,
 check(num_nonnulls(pago_id,saldo_id)=1),check(quitada_en is null or length(trim(coalesce(motivo_quitar,'')))>=5));
create index saldo_aplicaciones_factura on public.saldo_aplicaciones(factura_id);
create index saldo_aplicaciones_pago on public.saldo_aplicaciones(pago_id) where pago_id is not null;
create index saldo_aplicaciones_saldo on public.saldo_aplicaciones(saldo_id) where saldo_id is not null;

alter table public.proveedor_saldos enable row level security;
alter table public.saldo_aplicaciones enable row level security;
create policy proveedor_saldos_consulta on public.proveedor_saldos for select to authenticated using(public.ve_compras());
create policy saldo_aplicaciones_consulta on public.saldo_aplicaciones for select to authenticated using(public.ve_compras());
revoke all on public.proveedor_saldos,public.saldo_aplicaciones from public,anon,authenticated;
grant select on public.proveedor_saldos,public.saldo_aplicaciones to authenticated;

create view public.saldos_favor with(security_invoker=true) as
select x.*,x.original-x.aplicado as disponible from(
 select 'pago'::text as origen,p.id,p.proveedor_id,p.rfc_pagador as rfc,p.fecha,p.a_favor as original,
  coalesce((select sum(s.monto) from public.saldo_aplicaciones s where s.pago_id=p.id and s.quitada_en is null),0) as aplicado,
  p.orden_id,p.motivo_anticipo as motivo,p.referencia,p.a_favor=p.monto as anticipo
 from public.pagos p where p.a_favor>0 and p.anulado_en is null
 union all
 select 'reconocido',r.id,r.proveedor_id,r.rfc,r.fecha,r.monto,
  coalesce((select sum(s.monto) from public.saldo_aplicaciones s where s.saldo_id=r.id and s.quitada_en is null),0),
  null,r.motivo,r.referencia,false
 from public.proveedor_saldos r where r.anulado_en is null) x;
revoke all on public.saldos_favor from public,anon,authenticated;
grant select on public.saldos_favor to authenticated;

-- Lo pagado de una factura: sus pagos vigentes más el saldo a favor aplicado. De aquí salen saldo, estado y candados.
create or replace function public.pagado_factura(p_id uuid) returns numeric
language sql stable security definer set search_path=public as $$
 select case when not ve_compras() then null else
  coalesce((select sum(a.monto) from pago_aplicaciones a join pagos p on p.id=a.pago_id where a.factura_id=p_id and p.anulado_en is null),0)
  +coalesce((select sum(s.monto) from saldo_aplicaciones s where s.factura_id=p_id and s.quitada_en is null),0) end
$$;

create function public.validar_orden_anticipo(p_orden uuid,p_proveedor uuid,p_rfc text) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if p_orden is not null and not exists(select 1 from public.ordenes_compra o where o.id=p_orden and o.proveedor_id=p_proveedor and o.rfc_receptor=p_rfc and o.estado::text in ('confirmada','cerrada')) then
  raise exception 'La orden debe estar confirmada o cerrada y ser del mismo proveedor y razón social.';
 end if;
end$$;

-- Mismas reglas de siempre más lo que queda a favor. registrar_pago conserva su firma y siempre deja cero.
create function public.registrar_pago_favor(p_proveedor uuid,p_fecha date,p_monto numeric,p_forma text,p_cuenta text,p_referencia text,p_comprobante text,p_aplicaciones jsonb,p_motivo_fuera_de_dia text,p_a_favor numeric) returns uuid
language plpgsql security definer set search_path=public as $$
declare a record;f facturas;v_suma numeric:=0;v_id uuid;v_cotejo text;v_favor numeric:=coalesce(p_a_favor,0);
begin
 perform exigir_admin_compras();
 if p_monto is null or p_monto<=0 then raise exception 'Escribe el monto del pago';end if;
 if v_favor<0 or v_favor>p_monto or v_favor<>round(v_favor,2) then raise exception 'Revisa lo que queda a favor.';end if;
 if p_fecha is null or p_fecha>hoy_mx() then raise exception 'La fecha del pago no puede ser futura';end if;
 if not es_dia_de_pago(p_fecha) and coalesce(trim(p_motivo_fuera_de_dia),'')='' then
  raise exception 'El % no es día de pago autorizado: escribe el motivo del pago.',to_char(p_fecha,'DD/MM/YYYY');
 end if;
 if jsonb_array_length(coalesce(p_aplicaciones,'[]'::jsonb))=0 and v_favor<>p_monto then raise exception 'Elige al menos una factura';end if;
 if (select count(*) from jsonb_to_recordset(p_aplicaciones) x(factura_id uuid,monto numeric))
  <>(select count(distinct factura_id) from jsonb_to_recordset(p_aplicaciones) x(factura_id uuid,monto numeric)) then raise exception 'Una factura viene dos veces en el pago';end if;
 for a in select * from jsonb_to_recordset(p_aplicaciones) x(factura_id uuid,monto numeric) order by factura_id loop
  select * into f from facturas where id=a.factura_id for update;
  if not found then raise exception 'Factura no encontrada';end if;
  if f.proveedor_id<>p_proveedor then raise exception 'Todas las facturas del pago deben ser del mismo proveedor';end if;
  if f.tipo<>'ingreso' or f.estado='cancelada' then raise exception 'La factura % no se puede pagar',coalesce(f.serie||'-','')||coalesce(f.folio,f.uuid);end if;
  if a.monto is null or a.monto<=0 then raise exception 'Cada factura del pago debe llevar un monto mayor a cero';end if;
  if a.monto>saldo_factura(f.id)+0.005 then raise exception 'A la factura % se le aplican % pero su saldo es %',coalesce(f.serie||'-','')||coalesce(f.folio,f.uuid),a.monto,saldo_factura(f.id);end if;
  if v_favor>0 and a.monto<saldo_factura(f.id)-0.005 then raise exception 'Para dejar dinero a favor, primero liquida las facturas elegidas.';end if;
  v_cotejo:=cotejo_factura(f.id);
  if v_cotejo not in ('cuadra','sin_orden') and not f.revisada then raise exception 'La factura % no cuadra con su orden: márcala como revisada antes de pagarla',coalesce(f.serie||'-','')||coalesce(f.folio,f.uuid);end if;
  v_suma:=v_suma+a.monto;
 end loop;
 if abs(v_suma+v_favor-p_monto)>0.005 then raise exception 'Lo aplicado (%) no suma el monto del pago (%)',v_suma+v_favor,p_monto;end if;
 insert into pagos(proveedor_id,fecha,monto,forma,cuenta_origen,referencia,comprobante_ruta,motivo_fuera_de_dia,a_favor)
 values(p_proveedor,p_fecha,round(p_monto,2),p_forma::forma_pago,nullif(trim(p_cuenta),''),nullif(trim(p_referencia),''),nullif(p_comprobante,''),nullif(trim(p_motivo_fuera_de_dia),''),v_favor) returning id into v_id;
 insert into pago_aplicaciones(pago_id,factura_id,monto) select v_id,x.factura_id,round(x.monto,2) from jsonb_to_recordset(p_aplicaciones) x(factura_id uuid,monto numeric);
 perform actualizar_estado_factura(x.factura_id) from jsonb_to_recordset(p_aplicaciones) x(factura_id uuid,monto numeric);
 return v_id;
end$$;
create or replace function public.registrar_pago(p_proveedor uuid,p_fecha date,p_monto numeric,p_forma text,p_cuenta text,p_referencia text,p_comprobante text,p_aplicaciones jsonb,p_motivo_fuera_de_dia text default null) returns uuid
language sql security definer set search_path=public as $$
 select registrar_pago_favor(p_proveedor,p_fecha,p_monto,p_forma,p_cuenta,p_referencia,p_comprobante,p_aplicaciones,p_motivo_fuera_de_dia,0)
$$;

create function public.registrar_pago_con_saldo(p_datos jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare v_solicitud uuid:=nullif(p_datos->>'solicitud','')::uuid;v_proveedor uuid:=nullif(p_datos->>'proveedor','')::uuid;v_orden uuid:=nullif(p_datos->>'orden','')::uuid;
 v_rfc text:=upper(trim(coalesce(p_datos->>'empresa','')));v_origen text:=p_datos->>'origen';v_fecha date:=nullif(p_datos->>'fecha','')::date;
 v_monto numeric:=(p_datos->>'monto')::numeric;v_favor numeric:=(p_datos->>'a_favor')::numeric;v_aplicaciones jsonb:=coalesce(p_datos->'aplicaciones','[]'::jsonb);
 v_motivo text:=nullif(trim(coalesce(p_datos->>'motivo_anticipo','')),'');v_ref text:=trim(coalesce(p_datos->>'referencia',''));
 previo public.pagos;razon public.razones_sociales;v_ya date;v_creado timestamptz;v_pago uuid;
begin
 perform public.exigir_admin_compras();
 if v_solicitud is null then raise exception 'Falta solicitud de pago.';end if;
 perform pg_advisory_xact_lock(hashtextextended('pago-origen:'||v_solicitud,0));
 select * into previo from public.pagos where solicitud_id=v_solicitud;
 if found then
  -- Al reintentar se vuelve a subir el comprobante: su ruta cambia, el pago no.
  if previo.solicitud_datos-'comprobante' is distinct from p_datos-'comprobante' then raise exception 'Esta solicitud ya corresponde a otro pago.';end if;
  return previo.id;
 end if;
 if v_origen is null or v_origen not in ('transferencia','tarjeta') then raise exception 'El saldo a favor solo se registra por transferencia o tarjeta.';end if;
 if v_monto is null or v_monto<=0 or v_monto>=1e10 or v_monto<>round(v_monto,2) then raise exception 'Monto inválido.';end if;
 if v_favor is null or v_favor<=0 or v_favor>v_monto then raise exception 'Este registro es para pagos con dinero a favor.';end if;
 if jsonb_typeof(v_aplicaciones)<>'array' then raise exception 'Revisa las facturas del pago.';end if;
 if not coalesce((select activo from public.proveedores where id=v_proveedor),false) then raise exception 'Elige un proveedor activo.';end if;
 select * into razon from public.razones_sociales where rfc=v_rfc and activa;
 if not found then raise exception 'Elige la razón social que paga.';end if;
 if razon.cuenta_banco is null or razon.cuenta_terminacion is null then raise exception 'Configura la cuenta de % en Razones sociales antes de pagar por transferencia o tarjeta.',razon.razon_social;end if;
 if nullif(trim(coalesce(p_datos->>'comprobante','')),'') is null then raise exception 'Adjunta el comprobante de la transferencia o del cargo.';end if;
 if length(v_ref) not between 3 and 200 then raise exception 'Escribe la referencia o clave de rastreo.';end if;
 if v_favor=v_monto then
  if coalesce(length(v_motivo),0) not between 5 and 500 then raise exception 'Escribe el motivo del anticipo (5 a 500 caracteres).';end if;
  perform public.validar_orden_anticipo(v_orden,v_proveedor,v_rfc);
 else v_motivo:=null;v_orden:=null;
 end if;
 -- Mismo candado que registrar_pago_simple y categorizar_banca.
 perform pg_advisory_xact_lock(hashtextextended('pago-proveedor:'||v_proveedor,0));
 perform 1 from public.facturas f where f.id in(select x.factura_id from jsonb_to_recordset(v_aplicaciones) x(factura_id uuid)) order by f.id for update;
 if exists(select 1 from jsonb_to_recordset(v_aplicaciones) x(factura_id uuid) left join public.facturas f on f.id=x.factura_id where f.rfc_receptor is distinct from v_rfc) then raise exception 'Las facturas deben ser de la razón social que paga.';end if;
 if exists(select 1 from jsonb_to_recordset(v_aplicaciones) x(factura_id uuid) join public.reservas_boveda_saldo r on r.factura_id=x.factura_id where r.anulado_en is null and r.pendiente>0) then raise exception 'Libera la reserva de bóveda antes de pagar por banco.';end if;
 select p.fecha into v_ya from public.pagos p where p.proveedor_id=v_proveedor and p.anulado_en is null and lower(trim(p.referencia))=lower(v_ref) limit 1;
 if found then raise exception 'Esa referencia ya está en el pago del % a este proveedor.',to_char(v_ya,'DD/MM/YYYY');end if;
 select p.creado_en into v_creado from public.pagos p where p.proveedor_id=v_proveedor and p.anulado_en is null and p.fecha=v_fecha and p.monto=v_monto and p.a_favor=v_favor and p.rfc_pagador=v_rfc and p.creado_en>now()-interval '10 minutes' limit 1;
 if found then raise exception 'Ya registraste este pago hace % min. Revisa Pagos realizados antes de repetirlo.',greatest(1,ceil(extract(epoch from now()-v_creado)/60))::int;end if;
 if v_origen='transferencia' then
  select p.fecha into v_ya from public.pagos p join public.banca_conciliaciones c on c.pago_creado_id=p.id and c.anulada_en is null
   where p.proveedor_id=v_proveedor and p.anulado_en is null and p.monto=v_monto and p.rfc_pagador=v_rfc and p.fecha between v_fecha-7 and v_fecha+7 limit 1;
  if found then
   if coalesce(p_datos->>'otro_pago','false')<>'true' then raise exception using message=format('Banca ya registró un pago a este proveedor por el mismo monto, del %s.',to_char(v_ya,'DD/MM/YYYY')),hint='otro_pago';end if;
   if length(trim(coalesce(p_datos->>'nota_otro_pago','')))<5 then raise exception 'Escribe una nota que explique por qué es otro pago.';end if;
  end if;
 end if;
 v_pago:=public.registrar_pago_favor(v_proveedor,v_fecha,v_monto,v_origen,razon.cuenta_banco||' ••'||razon.cuenta_terminacion,v_ref,p_datos->>'comprobante',v_aplicaciones,p_datos->>'motivo',v_favor);
 update public.pagos set origen_fondos=v_origen,rfc_pagador=v_rfc,solicitud_id=v_solicitud,solicitud_datos=p_datos,orden_id=v_orden,motivo_anticipo=v_motivo where id=v_pago;
 return v_pago;
end$$;

create function public.registrar_saldo_reconocido(p_datos jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid:=nullif(p_datos->>'solicitud','')::uuid;v_proveedor uuid:=nullif(p_datos->>'proveedor','')::uuid;v_rfc text:=upper(trim(coalesce(p_datos->>'empresa','')));
 v_fecha date:=nullif(p_datos->>'fecha','')::date;v_monto numeric:=(p_datos->>'monto')::numeric;v_motivo text:=trim(coalesce(p_datos->>'motivo',''));v_ref text:=trim(coalesce(p_datos->>'referencia',''));previo public.proveedor_saldos;
begin
 perform public.exigir_admin_compras();
 if v_id is null then raise exception 'Recarga la página e inténtalo de nuevo.';end if;
 perform pg_advisory_xact_lock(hashtextextended('saldo-reconocido:'||v_id,0));
 select * into previo from public.proveedor_saldos where id=v_id;
 if found then
  if (previo.proveedor_id,previo.rfc,previo.fecha,previo.monto,previo.referencia) is distinct from (v_proveedor,v_rfc,v_fecha,v_monto,v_ref) then raise exception 'Esta solicitud ya se utilizó con otros datos.';end if;
  return previo.id;
 end if;
 if not exists(select 1 from public.proveedores where id=v_proveedor) then raise exception 'Elige el proveedor.';end if;
 if not exists(select 1 from public.razones_sociales where rfc=v_rfc and activa) then raise exception 'Elige la razón social.';end if;
 if v_monto is null or v_monto<=0 or v_monto>=1e10 or v_monto<>round(v_monto,2) then raise exception 'Monto inválido.';end if;
 if v_fecha is null or v_fecha>public.hoy_mx() then raise exception 'La fecha no puede ser futura.';end if;
 if length(v_motivo) not between 5 and 500 then raise exception 'Escribe el motivo (5 a 500 caracteres).';end if;
 if length(v_ref) not between 3 and 200 then raise exception 'Escribe la referencia del documento.';end if;
 if nullif(trim(coalesce(p_datos->>'documento','')),'') is null then raise exception 'Adjunta el documento del proveedor.';end if;
 perform pg_advisory_xact_lock(hashtextextended('pago-proveedor:'||v_proveedor,0));
 if exists(select 1 from public.proveedor_saldos where proveedor_id=v_proveedor and anulado_en is null and lower(trim(referencia))=lower(v_ref)) then raise exception 'Esa referencia ya está registrada en otro saldo de este proveedor.';end if;
 insert into public.proveedor_saldos(id,proveedor_id,rfc,fecha,monto,motivo,referencia,documento_ruta) values(v_id,v_proveedor,v_rfc,v_fecha,v_monto,v_motivo,v_ref,trim(p_datos->>'documento'));
 return v_id;
end$$;

create function public.aplicar_saldo(p_solicitud uuid,p_origen text,p_id uuid,p_factura uuid,p_monto numeric,p_fecha date) returns uuid language plpgsql security definer set search_path='' as $$
declare previa public.saldo_aplicaciones;f public.facturas;s record;v_debe numeric;v_cotejo text;
begin
 perform public.exigir_admin_compras();
 if p_solicitud is null or p_origen is null or p_origen not in ('pago','reconocido') then raise exception 'Recarga la página e inténtalo de nuevo.';end if;
 perform pg_advisory_xact_lock(hashtextextended('saldo-aplicacion:'||p_solicitud,0));
 select * into previa from public.saldo_aplicaciones where id=p_solicitud;
 if found then
  if (coalesce(previa.pago_id,previa.saldo_id),previa.factura_id,previa.monto,previa.fecha) is distinct from (p_id,p_factura,p_monto,p_fecha) then raise exception 'Esta solicitud ya se utilizó con otros datos.';end if;
  if previa.quitada_en is not null then raise exception 'Esa aplicación ya se quitó. Recarga la página.';end if;
  return previa.id;
 end if;
 -- El renglón del origen es el candado: quien llegue después ve el saldo ya gastado.
 if p_origen='pago' then perform 1 from public.pagos where id=p_id for update;else perform 1 from public.proveedor_saldos where id=p_id for update;end if;
 select * into s from public.saldos_favor x where x.origen=p_origen and x.id=p_id;
 if not found then raise exception 'Ese saldo a favor ya no existe. Recarga la página.';end if;
 select * into f from public.facturas where id=p_factura for update;
 if not found or f.tipo<>'ingreso' or f.estado='cancelada' then raise exception 'Esa factura no se puede pagar.';end if;
 if f.proveedor_id<>s.proveedor_id then raise exception 'La factura es de otro proveedor.';end if;
 if f.rfc_receptor is distinct from s.rfc then raise exception 'La factura es de otra razón social.';end if;
 if p_fecha is null or p_fecha<s.fecha or p_fecha>public.hoy_mx() then raise exception 'La fecha de aplicación va del % a hoy.',to_char(s.fecha,'DD/MM/YYYY');end if;
 if p_monto is null or p_monto<=0 or p_monto<>round(p_monto,2) then raise exception 'Escribe un monto mayor a cero.';end if;
 if p_monto>s.disponible then raise exception 'Este saldo ya solo tiene $% disponibles. Recarga y elige otro monto.',to_char(s.disponible,'FM999,999,999,990.00');end if;
 v_debe:=public.saldo_factura(f.id);
 if p_monto>v_debe then raise exception 'La factura solo debe $%. Recarga y elige otro monto.',to_char(v_debe,'FM999,999,999,990.00');end if;
 v_cotejo:=public.cotejo_factura(f.id);
 if v_cotejo not in ('cuadra','sin_orden') and not f.revisada then raise exception 'La factura no cuadra con su orden: márcala como revisada antes de aplicar el saldo.';end if;
 if exists(select 1 from public.reservas_boveda_saldo r where r.factura_id=f.id and r.anulado_en is null and r.pendiente>0) then raise exception 'Libera la reserva de bóveda de la factura antes de aplicar el saldo.';end if;
 insert into public.saldo_aplicaciones(id,pago_id,saldo_id,factura_id,monto,fecha) values(p_solicitud,case when p_origen='pago' then p_id end,case when p_origen='reconocido' then p_id end,p_factura,p_monto,p_fecha);
 perform public.actualizar_estado_factura(p_factura);
 return p_solicitud;
end$$;

create function public.quitar_saldo_aplicado(p_id uuid,p_motivo text) returns void language plpgsql security definer set search_path='' as $$
declare a public.saldo_aplicaciones;v_motivo text:=trim(coalesce(p_motivo,''));
begin
 perform public.exigir_admin_compras();
 if length(v_motivo) not between 5 and 1000 then raise exception 'Escribe el motivo (5 a 1,000 caracteres).';end if;
 -- Mismo orden de candados que aplicar_saldo: origen, factura, aplicación.
 select * into a from public.saldo_aplicaciones where id=p_id;
 if not found then raise exception 'Esa aplicación no existe.';end if;
 perform 1 from public.pagos where id=a.pago_id for update;perform 1 from public.proveedor_saldos where id=a.saldo_id for update;
 perform 1 from public.facturas where id=a.factura_id for update;
 update public.saldo_aplicaciones set quitada_en=now(),quitada_por=auth.uid(),motivo_quitar=v_motivo where id=p_id and quitada_en is null returning * into a;
 if not found then raise exception 'Esa aplicación ya se quitó.';end if;
 perform public.actualizar_estado_factura(a.factura_id);
end$$;

create function public.anular_saldo_reconocido(p_id uuid,p_motivo text) returns void language plpgsql security definer set search_path='' as $$
declare v_motivo text:=trim(coalesce(p_motivo,''));
begin
 perform public.exigir_admin_compras();
 if length(v_motivo) not between 5 and 1000 then raise exception 'Escribe el motivo de la anulación (5 a 1,000 caracteres).';end if;
 perform 1 from public.proveedor_saldos where id=p_id and anulado_en is null for update;
 if not found then raise exception 'Ese saldo no existe o ya estaba anulado.';end if;
 if exists(select 1 from public.saldo_aplicaciones where saldo_id=p_id and quitada_en is null) then raise exception 'Primero quita este saldo de las facturas donde se aplicó.';end if;
 update public.proveedor_saldos set anulado_en=now(),anulado_por=auth.uid(),motivo_anulacion=v_motivo where id=p_id;
end$$;

create or replace function public.anular_pago(p_id uuid,p_motivo text) returns void language plpgsql security definer set search_path=public as $$
begin
 perform exigir_admin_compras();
 if coalesce(trim(p_motivo),'')='' then raise exception 'Escribe el motivo de la anulación';end if;
 perform 1 from pagos where id=p_id for update;
 if exists(select 1 from banca_conciliacion_documentos z where z.pago_id=p_id and z.activa) then raise exception 'Este pago está ligado a un movimiento bancario. Ábrelo en Banca y usa Deshacer.';end if;
 update pagos set anulado_por=auth.uid(),anulado_en=now(),motivo_anulacion=trim(p_motivo) where id=p_id and anulado_en is null;
 if not found then raise exception 'El pago no existe o ya estaba anulado';end if;
 update saldo_aplicaciones set quitada_en=now(),quitada_por=auth.uid(),motivo_quitar='Pago anulado: '||trim(p_motivo) where pago_id=p_id and quitada_en is null;
 perform actualizar_estado_factura(x.factura_id) from(select a.factura_id from pago_aplicaciones a where a.pago_id=p_id union select s.factura_id from saldo_aplicaciones s where s.pago_id=p_id) x;
end$$;

-- [Aquí van las cuatro copias del Step 6.]

revoke all on function public.registrar_pago_favor(uuid,date,numeric,text,text,text,text,jsonb,text,numeric),public.registrar_pago(uuid,date,numeric,text,text,text,text,jsonb,text),public.validar_orden_anticipo(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.registrar_pago_con_saldo(jsonb),public.registrar_saldo_reconocido(jsonb),public.aplicar_saldo(uuid,text,uuid,uuid,numeric,date),public.quitar_saldo_aplicado(uuid,text),public.anular_saldo_reconocido(uuid,text) from public,anon;
grant execute on function public.registrar_pago_con_saldo(jsonb),public.registrar_saldo_reconocido(jsonb),public.aplicar_saldo(uuid,text,uuid,uuid,numeric,date),public.quitar_saldo_aplicado(uuid,text),public.anular_saldo_reconocido(uuid,text) to authenticated;
commit;
```

- [ ] **Step 6: Lectores que copian la última definición.** En el lugar marcado, copiar íntegra cada definición como `create or replace` y cambiar solo lo indicado:

| Definición | Archivo de origen | Cambio |
|---|---|---|
| `cancelar_factura(uuid,text)` | `0052_cancelacion_facturas.sql` | Antes de la revisión de `pagado_factura(p_id)>0`, agregar la línea A |
| `sustituir_factura_manual(uuid,uuid)` | `0068_razones_sociales_compras.sql` | Tras `update pago_aplicaciones set factura_id = p_cfdi where factura_id = p_manual;`, agregar la línea B |
| `corregir_sucursal_orden(uuid,uuid,uuid,uuid,text)` | `0069_corregir_sucursal_orden.sql` | Antes de la revisión de `pago_aplicaciones`, agregar la línea C |
| vista `capex_resumen` | `20261109180000_capex_aperturas.sql` | Reemplazar el CTE `pag` por D; conservar columnas y orden |

```sql
-- A
 if exists(select 1 from public.saldo_aplicaciones where factura_id=p_id and quitada_en is null) then raise exception 'La factura tiene saldo aplicado: quítalo antes de cancelarla.';end if;
-- B
  update saldo_aplicaciones set factura_id = p_cfdi where factura_id = p_manual;
-- C
  if exists(select 1 from public.saldo_aplicaciones s where s.factura_id=f.id and s.quitada_en is null) then raise exception 'Una factura tiene saldo a favor aplicado. Quítalo antes de cambiar la sucursal.';end if;
-- D
),pag as(
 select x.factura_id,sum(x.monto) pagado from(
  select pa.factura_id,pa.monto from public.pago_aplicaciones pa join public.pagos g on g.id=pa.pago_id where g.anulado_en is null
  union all select s.factura_id,s.monto from public.saldo_aplicaciones s where s.quitada_en is null) x group by x.factura_id
```

La vista se copia con `create or replace view … with(security_invoker=true)`. Las tablas que usan las dos últimas ya quedaron en la base compartida del Step 1.

- [ ] **Step 7: Verlas pasar**

Run: `node --experimental-strip-types --test tests/pagosSaldoFavor.test.mjs tests/bancaCategorizar.test.mjs tests/pagosRazonSocial.test.mjs tests/pagoParcialPPD.test.mjs tests/pagoHistoricoOficina.test.mjs`
Expected: PASS.

- [ ] **Step 8: Commit** — `feat(pagos): saldo a favor en la base de datos`

---

### Task 2: Anticipo desde Banca, búsqueda de pagos y prueba SQL

**Files:**
- Modify: `supabase/migrations/20261223120000_pagos_saldo_favor.sql`, `tests/pagosSaldoFavor.test.mjs`
- Create: `supabase/pruebas/20261223120000_pagos_saldo_favor.sql`

**Interfaces:**
- Consumes: `registrar_pago_favor`, `validar_orden_anticipo` (Tarea 1).
- Produces:
  - `categorizar_banca`: categoría `anticipo` con `proveedor, motivo_anticipo, orden`; `pago_factura` acepta `a_favor`.
  - `buscar_pagos(p_filtros jsonb, p_pagina integer) → jsonb`: `{total, suma, pagina, filas:[{id,fecha,proveedor,referencia,forma,monto,a_favor,disponible,anulado,emparejado,facturas:[{id,serie,folio,uuid}]}]}`. Filtros: `q, desde, hasta, proveedor, empresa, forma, estado` (`saldo`, `sin_emparejar`, `anulados`). `emparejado` es `null` si no aplica.

- [ ] **Step 1: Pruebas que fallan** (agregar al archivo de la Tarea 1):

```js
const cat=async(db,m,d)=>(await uno(db,'select categorizar_banca($1,$2,$3) id',[crypto.randomUUID(),[m],JSON.stringify(d)])).id;
const buscar=async(db,f={},p=1)=>(await uno(db,'select buscar_pagos($1,$2) r',[JSON.stringify(f),p])).r;
probar('Banca: anticipo crea el pago emparejado y Deshacer libera las facturas',async db=>{
 await db.query(`update proveedores set cuenta_pl='renta' where id=$1`,[P]);
 const m=await mov(db,500);
 await assert.rejects(cat(db,m,{categoria:'anticipo',proveedor:P,motivo_anticipo:'x'}),/motivo/i);
 const k=await cat(db,m,{categoria:'anticipo',proveedor:P,motivo_anticipo:'Anticipo de obra'});
 const c=await uno(db,'select tipo,concepto,pago_creado_id p,factura_creada_id f from banca_conciliaciones where id=$1',[k]);
 assert.deepEqual([c.tipo,c.concepto,c.f],['anticipo','renta',null]);assert.equal((await saldo(db,c.p)).disponible,'500.00');
 const f=await fac(db,500);await aplicar(db,'pago',c.p,f,500,{fecha:'2026-12-15'});
 await uno(db,'select anular_conciliacion($1,$2)',[k,'Era otro proveedor']);
 assert.equal((await estado(db,f)).e,'por_pagar');
});
probar('Banca: un cargo mayor que la factura deja la diferencia solo si se pide',async db=>{
 const f=await fac(db,950),m=await mov(db,1000),d={categoria:'pago_factura',proveedor:P,aplicaciones:[{factura_id:f,monto:950}]};
 await assert.rejects(cat(db,m,d),/no suma/);
 const k=await cat(db,m,{...d,a_favor:50}),p=(await uno(db,'select pago_creado_id p from banca_conciliaciones where id=$1',[k])).p;
 assert.equal((await saldo(db,p)).disponible,'50.00');assert.equal((await estado(db,f)).e,'pagada');
});
probar('buscar_pagos: texto literal, monto, folio y filtros',async db=>{
 await db.query(`update proveedores set razon_social='QUESERÍA 100%_"A"' where id=$1`,[P]);
 const f=await fac(db,1250.5);await db.query(`update facturas set serie='F',folio='778' where id=$1`,[f]);
 const id=await pagar(db,{monto:1300,a_favor:49.5,aplicaciones:[{factura_id:f,monto:1250.5}],referencia:'RASTREO-9'});
 for(const q of ['queseria 100%_"a"','rastreo-9','f778','$1,300.00','1300'])assert.deepEqual((await buscar(db,{q})).filas.map(x=>x.id),[id],q);
 for(const q of ['%%%','___','130'])assert.equal((await buscar(db,{q})).total,0,q);
 const x=(await buscar(db,{estado:'saldo'})).filas[0];
 assert.equal(x.disponible,49.5);assert.equal(x.facturas[0].folio,'778');assert.equal(x.emparejado,null);
 assert.equal((await buscar(db,{desde:'2026-12-12'})).total,0);assert.equal((await buscar(db,{empresa:E2})).total,0);
});
probar('buscar_pagos: el total del filtro excluye anulados y la página fuera de rango se corrige',async db=>{
 const a=await pagar(db),b=await pagar(db,{monto:10,a_favor:10});await uno(db,'select anular_pago($1,$2)',[b,'Prueba de anular']);
 const r=await buscar(db,{},99);
 assert.deepEqual([r.total,r.suma,r.pagina],[3,1050,1]);assert.equal(r.filas.find(x=>x.id===b).anulado,true);assert.ok(r.filas.some(x=>x.id===a));
 assert.deepEqual((await buscar(db,{estado:'anulados'})).filas.map(x=>x.id),[b]);
});
probar('buscar_pagos: sin emparejar solo cuenta desde que hay movimientos de esa cuenta',async db=>{
 await mov(db,1,{fecha:'2026-12-05'});const id=await pagar(db);
 assert.deepEqual((await buscar(db,{estado:'sin_emparejar'})).filas.map(x=>x.id),[id]);
});
```

- [ ] **Step 2: Verlas fallar.** Run: `node --experimental-strip-types --test tests/pagosSaldoFavor.test.mjs`. Expected: FAIL con «Revisa los datos del movimiento» y `buscar_pagos` inexistente.

- [ ] **Step 3: Tipos de conciliación.** Reemplazar en la migración las dos restricciones:

```sql
alter table public.banca_conciliaciones drop constraint banca_conciliaciones_tipo_check,drop constraint banca_conciliaciones_pago_creado;
alter table public.banca_conciliaciones add constraint banca_conciliaciones_tipo_check check(tipo in ('pago_proveedor','cobro_tarjeta','cobro_rappi','nomina','sin_documento','pago_factura','gasto','comision_bancaria','anticipo')),
 add constraint banca_conciliaciones_pago_creado check((tipo in ('pago_factura','gasto','comision_bancaria','anticipo'))=(pago_creado_id is not null));
```

- [ ] **Step 4: `categorizar_banca`.** Copiar íntegra la de `20261222120000_banca_categorizar.sql` como `create or replace` y cambiar solo:

```sql
-- declare: agregar
 a_favor numeric:=coalesce(nullif(p_datos->>'a_favor','')::numeric,0);orden uuid:=nullif(p_datos->>'orden','')::uuid;motivo_anticipo text:=nullif(trim(coalesce(p_datos->>'motivo_anticipo','')),'');
-- lista de categorías
 categoria not in ('pago_factura','gasto','comision_bancaria','anticipo')
-- sucursal
 if categoria not in ('pago_factura','anticipo') and not public.razon_admite_sucursal(cta.rfc,sucursal) then
-- después de «if proveedor is null then raise exception 'Elige el proveedor.'»
 if categoria='anticipo' then
  if coalesce(length(motivo_anticipo),0) not between 5 and 500 then raise exception 'Escribe el motivo del anticipo (5 a 500 caracteres).';end if;
  if not coalesce((select v.activo from public.proveedores v where v.id=cat.proveedor),false) then raise exception 'Elige un proveedor activo.';end if;
  perform public.validar_orden_anticipo(orden,proveedor,cta.rfc);
  a_favor:=total;
 elsif categoria<>'pago_factura' and a_favor<>0 then raise exception 'Solo un pago de factura o un anticipo deja dinero a favor.';
 end if;
-- rama nueva, antes del «else» que crea el gasto
 elsif categoria='anticipo' then
  aplicaciones:='[]'::jsonb;
  select case v.cuenta_pl when 'renta' then 'renta' when 'servicios' then 'servicios' when 'marketing' then 'marketing' when 'marketing_agregadores' then 'marketing' when 'inversiones' then 'capex' when 'regalias' then 'regalias' else 'proveedores' end
   into concepto from public.proveedores v where v.id=cat.proveedor;
-- registro del pago
 pago:=public.registrar_pago_favor(proveedor,m.fecha,total,'transferencia','Banregio ••'||right(cta.numero,4),referencia,null,aplicaciones,
  case when not public.es_dia_de_pago(m.fecha) then 'Movimiento bancario del '||to_char(m.fecha,'DD/MM/YYYY') end,a_favor);
 update public.pagos set origen_fondos='transferencia',rfc_pagador=cta.rfc,solicitud_id=p_solicitud,solicitud_datos=sol,orden_id=cat.orden,motivo_anticipo=case when categoria='anticipo' then cat.motivo_anticipo end where id=pago;
```

`orden` y `motivo_anticipo` coinciden con columnas: dentro de SQL van siempre con el prefijo `cat.`. Fuera de un anticipo, `orden` se guarda nulo: `orden_id=case when categoria='anticipo' then cat.orden end`.

- [ ] **Step 5: `buscar_pagos`**

```sql
create function public.buscar_pagos(p_filtros jsonb,p_pagina integer) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_q text:=translate(lower(trim(coalesce(p_filtros->>'q',''))),'áéíóúüñ','aeiouun');v_num text:=replace(replace(replace(v_q,'$',''),',',''),' ','');v_monto numeric;
 v_estado text:=coalesce(p_filtros->>'estado','');v_total integer;v_suma numeric;v_pagina integer;v_filas jsonb;v_por constant integer:=50;v_ids uuid[];
begin
 if not public.ve_compras() then raise exception 'Sin permiso para consultar pagos.';end if;
 if v_num ~ '^\d{1,12}(\.\d{1,2})?$' then v_monto:=v_num::numeric;end if;
 with banco as(select c.rfc,min(m.fecha) as desde from public.banca_cuentas c join public.banca_movimientos m on m.cuenta_id=c.id group by c.rfc)
 select array_agg(p.id order by p.fecha desc,p.creado_en desc,p.id),count(*),coalesce(sum(p.monto) filter(where p.anulado_en is null),0) into v_ids,v_total,v_suma
 from public.pagos p join public.proveedores v on v.id=p.proveedor_id left join banco b on b.rfc=p.rfc_pagador
 where (nullif(p_filtros->>'desde','') is null or p.fecha>=(p_filtros->>'desde')::date) and (nullif(p_filtros->>'hasta','') is null or p.fecha<=(p_filtros->>'hasta')::date)
  and (nullif(p_filtros->>'proveedor','') is null or p.proveedor_id=(p_filtros->>'proveedor')::uuid)
  and (nullif(p_filtros->>'empresa','') is null or p.rfc_pagador=p_filtros->>'empresa') and (nullif(p_filtros->>'forma','') is null or p.forma::text=p_filtros->>'forma')
  and (v_estado<>'anulados' or p.anulado_en is not null)
  and (v_estado<>'saldo' or exists(select 1 from public.saldos_favor s where s.origen='pago' and s.id=p.id and s.disponible>0))
  and (v_estado<>'sin_emparejar' or (p.anulado_en is null and p.forma='transferencia' and p.fecha>=b.desde and not exists(select 1 from public.banca_conciliacion_documentos z where z.pago_id=p.id and z.activa)))
  and (v_q='' or p.monto=v_monto
   or strpos(translate(lower(v.razon_social||' '||coalesce(v.nombre_comercial,'')||' '||coalesce(p.referencia,'')),'áéíóúüñ','aeiouun'),v_q)>0
   or exists(select 1 from public.facturas f where strpos(lower(coalesce(f.serie,'')||coalesce(f.folio,'')),v_q)>0
    and (exists(select 1 from public.pago_aplicaciones a where a.pago_id=p.id and a.factura_id=f.id) or exists(select 1 from public.saldo_aplicaciones s where s.pago_id=p.id and s.factura_id=f.id and s.quitada_en is null))));
 v_pagina:=least(greatest(coalesce(p_pagina,1),1),greatest(1,ceil(v_total::numeric/v_por)::integer));
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'fecha',p.fecha,'proveedor',coalesce(nullif(v.nombre_comercial,''),v.razon_social),'referencia',p.referencia,'forma',p.forma,'monto',p.monto,'a_favor',p.a_favor,
   'disponible',coalesce((select s.disponible from public.saldos_favor s where s.origen='pago' and s.id=p.id),0),'anulado',p.anulado_en is not null,
   'emparejado',case when p.anulado_en is null and p.forma='transferencia' and exists(select 1 from public.banca_cuentas c join public.banca_movimientos m on m.cuenta_id=c.id where c.rfc=p.rfc_pagador and m.fecha<=p.fecha)
     then exists(select 1 from public.banca_conciliacion_documentos z where z.pago_id=p.id and z.activa) end,
   'facturas',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'serie',f.serie,'folio',f.folio,'uuid',f.uuid) order by f.fecha_emision,f.id) from public.facturas f
     where f.id in(select a.factura_id from public.pago_aplicaciones a where a.pago_id=p.id union select s.factura_id from public.saldo_aplicaciones s where s.pago_id=p.id and s.quitada_en is null)),'[]'::jsonb)) order by i.n),'[]'::jsonb) into v_filas
 from unnest(v_ids[(v_pagina-1)*v_por+1:v_pagina*v_por]) with ordinality i(id,n) join public.pagos p on p.id=i.id join public.proveedores v on v.id=p.proveedor_id;
 return jsonb_build_object('total',v_total,'suma',v_suma,'pagina',v_pagina,'filas',v_filas);
end$$;
revoke all on function public.buscar_pagos(jsonb,integer) from public,anon;
grant execute on function public.buscar_pagos(jsonb,integer) to authenticated;
```

`'130'` no debe encontrar `1300`: el monto se compara completo. «Sin emparejar» se muestra solo desde el primer movimiento importado de esa razón social; antes de esa fecha no hay banco contra qué comparar.

- [ ] **Step 6: Verlas pasar.** Run: `node --experimental-strip-types --test tests/pagosSaldoFavor.test.mjs tests/bancaCategorizar.test.mjs`. Expected: PASS.

- [ ] **Step 7: Prueba SQL para producción.** Mismo formato que `supabase/pruebas/20261222120000_banca_categorizar.sql`: bloque `do $$`, `lock_timeout`, admin activo, proveedor `PRUEBA SALDO (se revierte)` con RFC `ZZP990101…`, cuenta y movimiento propios, y final `raise exception 'PRUEBAS OK'`, que revierte todo. Pasos, cada uno con su `FALLÓ: …`:
  1. La migración está instalada (`to_regprocedure('public.aplicar_saldo(uuid,text,uuid,uuid,numeric,date)')`) y ningún pago anterior tiene `a_favor<>0`.
  2. Anticipo de $100 con fecha de ayer y `motivo` «Prueba»; disponible 100. Si la razón principal no tiene cuenta configurada, `FALTAN DATOS`.
  3. Gasto manual de $60 con `registrar_gasto_manual`; aplicar $60 → `pagada`; disponible 40; aplicar $50 a otro gasto → rechazo «solo tiene $40.00».
  4. `anular_pago` → el gasto queda `por_pagar`.
  5. Saldo reconocido de $25, aplicarlo, rechazo al anular, quitar y anular.
  6. `categorizar_banca` con `anticipo` sobre el movimiento de prueba y `anular_conciliacion`.
  7. `buscar_pagos('{"q":"PRUEBA SALDO"}',1)` devuelve total 2.
  8. Permisos: `anon` no ejecuta ninguna; `authenticated` no ejecuta `registrar_pago_favor`; un usuario sin perfil recibe error.

- [ ] **Step 8: Correr la prueba SQL en PGlite.** Caso nuevo: `construir()` + migración + `load('supabase/pruebas/'+NUEVA)` debe rechazar con `/^PRUEBAS OK/`; y sin la migración, con `/falta la migración/`. Run igual al Step 6. Expected: PASS.

- [ ] **Step 9: Commit** — `feat(pagos): anticipo desde Banca, búsqueda de pagos y prueba SQL`

---

### Task 3: Reglas puras y lectores

**Files:**
- Create: `lib/compras/saldos.ts`, `lib/compras/saldos.test.ts`, `lib/compras/pagosRealizados.ts`, `lib/compras/pagosRealizados.test.ts`
- Modify: `lib/compras/pagos.ts` y su prueba, `app/finanzas/retenciones/datos.ts`, `lib/finanzas/retenciones.ts` y su prueba, `app/finanzas/retenciones/page.tsx:59`, `lib/banca/conciliacion.ts` y su prueba, `app/banca/sugerencias.ts`, `app/banca/cuentas/[id]/acciones.ts`, `lib/mcp/compras.ts` y su prueba, `lib/mcp/comprasDatos.ts`, `package.json`

**Interfaces:**
- Produces:
  - `type SaldoFavor = { origen: "pago" | "reconocido"; id: string; proveedor_id: string; rfc: string; fecha: string; original: number; aplicado: number; disponible: number; orden_id: string | null; motivo: string | null; referencia: string | null; anticipo: boolean }`
  - `nombreSaldo(s): string`, `ordenarSaldos(saldos, ordenes: readonly string[]): SaldoFavor[]`, `montoPropuesto(disponible, debe): number`
  - `sobranteDelPago(texto: string, aplicado: number, liquidadas: boolean): { total: number; aFavor: number; error: string | null }`
  - `aFavorDelFiltro(pagos, { proveedor, empresa, sucursal }): { pago_id: string; fecha: string; monto: number; anulado: boolean }[]` en `lib/compras/pagos.ts`
  - `FiltrosPagos`, `leerFiltrosPagos(q)`, `queryPagos(f, cambios?)`, `type PagoRealizado`, `type PaginaPagos`
  - `cuentaDelPago(p: { pago_aplicaciones: AplicacionPago[]; proveedores: { cuenta_pl: CuentaPl | null } | null }): CuentaPl | null` en `lib/banca/conciliacion.ts`
  - `aplicacionDeSaldo(fila): Aplicacion` en `lib/finanzas/retenciones.ts`; `RenglonRetencion.enlace: string`

- [ ] **Step 1: Pruebas que fallan**

```ts
// lib/compras/saldos.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { montoPropuesto, nombreSaldo, ordenarSaldos, sobranteDelPago, type SaldoFavor } from "./saldos.ts";
const s = (x: Partial<SaldoFavor>): SaldoFavor => ({ origen: "pago", id: "a", proveedor_id: "p", rfc: "R", fecha: "2026-12-01", original: 100, aplicado: 0, disponible: 100, orden_id: null, motivo: null, referencia: null, anticipo: false, ...x });
test("saldos: primero el de la orden de la factura, luego el más antiguo; sin disponible no aparece", () => {
  const r = ordenarSaldos([s({ id: "nuevo", fecha: "2026-12-05" }), s({ id: "viejo" }), s({ id: "orden", fecha: "2026-12-09", orden_id: "o1" }), s({ id: "usado", disponible: 0 })], ["o1"]);
  assert.deepEqual(r.map((x) => x.id), ["orden", "viejo", "nuevo"]);
});
test("saldos: propone el menor entre lo disponible y lo que debe, al centavo", () => {
  assert.equal(montoPropuesto(100.1, 200), 100.1); assert.equal(montoPropuesto(100, 33.33), 33.33); assert.equal(montoPropuesto(100, 0), 0);
});
test("saldos: nombre de cada origen", () => {
  assert.equal(nombreSaldo(s({ anticipo: true })), "Anticipo"); assert.equal(nombreSaldo(s({})), "Pago de más"); assert.equal(nombreSaldo(s({ origen: "reconocido" })), "Saldo reconocido");
});
test("saldos: total pagado mayor deja la diferencia; vacío no deja nada", () => {
  assert.deepEqual(sobranteDelPago("1,000", 950, true), { total: 1000, aFavor: 50, error: null });
  assert.deepEqual(sobranteDelPago("", 950, true), { total: 950, aFavor: 0, error: null });
  assert.deepEqual(sobranteDelPago("950.00", 950, true), { total: 950, aFavor: 0, error: null });
});
test("saldos: total menor, ambiguo o con factura sin liquidar avisa", () => {
  assert.match(sobranteDelPago("900", 950, true).error!, /menor/); assert.match(sobranteDelPago("1.000,50", 950, true).error!, /números/);
  assert.match(sobranteDelPago("1000", 950, false).error!, /liquida/);
});
```

```ts
// lib/compras/pagosRealizados.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { leerFiltrosPagos, queryPagos } from "./pagosRealizados.ts";
const U = "00000000-0000-4000-8000-000000000001";
test("pagos realizados: filtros inválidos se ignoran", () => {
  assert.deepEqual(leerFiltrosPagos({ desde: "2026-02-30", hasta: "x", proveedor: "1", forma: "oro", estado: "raro", empresa: "<b>", pagina: "-4", q: ["a\u0000b", "c"] }),
    { q: "ab", desde: "", hasta: "", proveedor: "", empresa: "", forma: "", estado: "", pagina: 1 });
});
test("pagos realizados: cambiar un filtro conserva los demás y vuelve a la página 1", () => {
  const f = leerFiltrosPagos({ q: "luz", proveedor: U, empresa: "aaa010101aa1", forma: "tarjeta", estado: "saldo", desde: "2026-12-01", pagina: "3" });
  assert.equal(f.empresa, "AAA010101AA1");
  assert.equal(new URLSearchParams(queryPagos(f, { estado: "" })).get("pagina"), null);
  assert.equal(new URLSearchParams(queryPagos(f, { pagina: 4 })).get("pagina"), "4");
  assert.equal(new URLSearchParams(queryPagos(f, { pagina: 4 })).get("q"), "luz");
});
```

En las pruebas existentes, agregar:

```ts
// lib/compras/pagos.test.ts
test("pagado del mes: suma lo que quedó a favor una sola vez y cuenta el pago una vez", () => {
  const pagos = [{ id: "p1", fecha: "2026-12-11", a_favor: 50, anulado_en: null, proveedor_id: "x", rfc_pagador: "R" }, { id: "p2", fecha: "2026-12-11", a_favor: 9, anulado_en: "2026-12-12", proveedor_id: "x", rfc_pagador: "R" }];
  const aplicado = [{ pago_id: "p1", fecha: "2026-12-11", monto: 950, anulado: false }], todo = { proveedor: "", empresa: "", sucursal: "" };
  assert.deepEqual(pagadoDelMes([...aplicado, ...aFavorDelFiltro(pagos, todo)], "2026-12-22"), { monto: 1000, pagos: 1 });
  assert.deepEqual(aFavorDelFiltro(pagos, { ...todo, sucursal: "s" }), []); assert.deepEqual(aFavorDelFiltro(pagos, { ...todo, empresa: "OTRA" }), []);
  assert.deepEqual(aFavorDelFiltro(pagos, { ...todo, proveedor: "y" }), []);
});
// lib/finanzas/retenciones.test.ts — usa la fábrica de facturas del archivo
test("retenciones: el saldo aplicado cuenta en el mes de la aplicación, no en el del pago", () => {
  const a = aplicacionDeSaldo({ id: "x", monto: 580, fecha: "2026-12-04", pago_id: "p1", facturas: facturaConRetencion });
  const [r] = retencionesDePagos([a]);
  assert.equal(r.fecha, "2026-12-04"); assert.equal(r.enlace, "/compras/pagos/p1");
  assert.equal(retencionesDePagos([aplicacionDeSaldo({ id: "x", monto: 580, fecha: "2026-12-04", pago_id: null, facturas: facturaConRetencion })])[0].enlace, `/compras/facturas/${facturaConRetencion.id}`);
});
// lib/banca/conciliacion.test.ts
test("cuenta del pago: sin facturas usa la del proveedor; con facturas manda la factura", () => {
  assert.equal(cuentaDelPago({ pago_aplicaciones: [], proveedores: { cuenta_pl: "renta" } }), "renta");
  assert.equal(cuentaDelPago({ pago_aplicaciones: [], proveedores: null }), null);
  assert.equal(cuentaDelPago({ pago_aplicaciones: [{ factura_id: "f", monto: 1, facturas: { cuenta_pl: "servicios" } }], proveedores: { cuenta_pl: "renta" } }), "servicios");
});
// lib/mcp/compras.test.ts — usa el contexto y mapa de proveedores del archivo
test("pagos hechos: lo que quedó a favor suma aparte y no se atribuye a una sucursal", () => {
  const aFavor = [{ id: "p9", fecha: "2026-12-01", monto: 50, proveedor_id: "prov", rfc_pagador: "AAA010101AA1" }];
  assert.deepEqual(resumenPagosHechos([], proveedores, ctx, aFavor).aFavor, { monto: 50, pagos: 1 });
  assert.deepEqual(resumenPagosHechos([], proveedores, { ...ctx, filtro: { ...ctx.filtro, sucursal: "s1" } }, aFavor).aFavor, { monto: 0, pagos: 0 });
});
```

`facturaConRetencion`, `proveedores` y `ctx` se arman con las fábricas que ya tiene cada archivo de prueba: una factura CFDI con retención, un mapa `prov → nombre` y un contexto sin filtros.

- [ ] **Step 2: Verlas fallar.** Run: `node --experimental-strip-types --test lib/compras/pagos.test.ts lib/compras/saldos.test.ts lib/compras/pagosRealizados.test.ts lib/finanzas/retenciones.test.ts lib/banca/conciliacion.test.ts lib/mcp/compras.test.ts`. Expected: FAIL por módulos y exportaciones inexistentes.

- [ ] **Step 3: Implementar**

```ts
// lib/compras/saldos.ts
/** Saldo a favor con un proveedor (puro): de dónde sale, en qué orden se ofrece y cuánto se propone. La base vuelve a validar todo. */
// @ts-expect-error Node strip-types requiere extensión explícita.
import { leerMonto } from "./pagos.ts";

export type SaldoFavor = {
  origen: "pago" | "reconocido"; id: string; proveedor_id: string; rfc: string; fecha: string; original: number; aplicado: number; disponible: number;
  orden_id: string | null; motivo: string | null; referencia: string | null; anticipo: boolean;
};
const centavos = (n: number) => Math.round(Number(n) * 100);

export const nombreSaldo = (s: Pick<SaldoFavor, "origen" | "anticipo">) => (s.origen === "reconocido" ? "Saldo reconocido" : s.anticipo ? "Anticipo" : "Pago de más");

/** Primero el anticipo de la orden de la factura; después, el más antiguo. */
export function ordenarSaldos(saldos: readonly SaldoFavor[], ordenes: readonly string[]): SaldoFavor[] {
  const deOrden = (s: SaldoFavor) => (s.orden_id && ordenes.includes(s.orden_id) ? 0 : 1);
  return saldos.filter((s) => centavos(s.disponible) > 0).sort((a, b) => deOrden(a) - deOrden(b) || a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id));
}

export const montoPropuesto = (disponible: number, debe: number) => Math.max(0, Math.min(centavos(disponible), centavos(debe))) / 100;

/** Total que salió del banco, escrito a mano. Vacío: lo mismo que se aplica. */
export function sobranteDelPago(texto: string, aplicado: number, liquidadas: boolean): { total: number; aFavor: number; error: string | null } {
  const nada = { total: aplicado, aFavor: 0 };
  if (!texto.trim()) return { ...nada, error: null };
  const total = leerMonto(texto);
  if (total === null) return { ...nada, error: "Escribe el total pagado con números, por ejemplo 1,250.50." };
  const dif = centavos(total) - centavos(aplicado);
  if (dif < 0) return { ...nada, error: "El total pagado es menor que lo aplicado. Baja la cantidad de alguna factura." };
  if (dif > 0 && !liquidadas) return { ...nada, error: "Para dejar dinero a favor, primero liquida las facturas elegidas." };
  return { total, aFavor: dif / 100, error: null };
}
```

```ts
// lib/compras/pagosRealizados.ts
/** Lista de pagos realizados (puro): filtros en la URL y forma de la respuesta de `buscar_pagos`. */
import type { FormaPago } from "./proveedores";

export const FORMAS = ["transferencia", "efectivo", "tarjeta", "cheque"] as const;
export const ESTADOS = { "": "Todos", saldo: "Con saldo a favor", sin_emparejar: "Sin emparejar", anulados: "Anulados" } as const;
export type FiltrosPagos = { q: string; desde: string; hasta: string; proveedor: string; empresa: string; forma: string; estado: keyof typeof ESTADOS; pagina: number };
export type PagoRealizado = {
  id: string; fecha: string; proveedor: string; referencia: string | null; forma: FormaPago; monto: number; a_favor: number; disponible: number; anulado: boolean;
  emparejado: boolean | null; facturas: { id: string; serie: string | null; folio: string | null; uuid: string | null }[];
};
export type PaginaPagos = { total: number; suma: number; pagina: number; filas: PagoRealizado[] };

const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i, RFC = /^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/;
const fecha = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v ? v : "");

export function leerFiltrosPagos(p: Record<string, string | string[] | undefined>): FiltrosPagos {
  const uno = (k: string) => { const v = p[k]; return (Array.isArray(v) ? v[0] : v) ?? ""; };
  const empresa = uno("empresa").trim().toUpperCase(), estado = uno("estado");
  return {
    q: uno("q").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 100), desde: fecha(uno("desde")), hasta: fecha(uno("hasta")),
    proveedor: UUID.test(uno("proveedor")) ? uno("proveedor") : "", empresa: RFC.test(empresa) ? empresa : "",
    forma: (FORMAS as readonly string[]).includes(uno("forma")) ? uno("forma") : "", estado: Object.hasOwn(ESTADOS, estado) ? (estado as FiltrosPagos["estado"]) : "",
    pagina: Math.max(1, Math.min(10000, Number.parseInt(uno("pagina"), 10) || 1)),
  };
}
/** Cambiar cualquier filtro regresa a la primera página. */
export function queryPagos(f: FiltrosPagos, cambios: Partial<FiltrosPagos> = {}): string {
  const x = { ...f, pagina: 1, ...cambios }, p = new URLSearchParams();
  for (const k of ["q", "desde", "hasta", "proveedor", "empresa", "forma", "estado"] as const) if (x[k]) p.set(k, x[k]);
  if (x.pagina > 1) p.set("pagina", String(x.pagina));
  return p.toString();
}
```

```ts
// lib/compras/pagos.ts, después de pagadoDelMes
/** Lo que quedó a favor al pagar, con la forma de pagadoDelMes. No es de ninguna sucursal: con ese filtro no cuenta. */
export function aFavorDelFiltro(pagos: readonly { id: string; fecha: string; a_favor: number; anulado_en: string | null; proveedor_id: string; rfc_pagador: string | null }[], f: { proveedor: string; empresa: string; sucursal: string }) {
  if (f.sucursal) return [];
  return pagos.filter((p) => Number(p.a_favor) > 0 && (!f.proveedor || p.proveedor_id === f.proveedor) && (!f.empresa || p.rfc_pagador === f.empresa))
    .map((p) => ({ pago_id: p.id, fecha: p.fecha, monto: Number(p.a_favor), anulado: !!p.anulado_en }));
}
```

```ts
// lib/banca/conciliacion.ts, después de cuentaDePago
/** Un anticipo no tiene factura: su cuenta es la del proveedor. Misma regla que categorizar_banca. */
export const cuentaDelPago = (p: { pago_aplicaciones: readonly AplicacionPago[]; proveedores: { cuenta_pl: CuentaPl | null } | null }): CuentaPl | null =>
  p.pago_aplicaciones.length ? cuentaDePago(p.pago_aplicaciones) : p.proveedores?.cuenta_pl ?? null;
```

```ts
// lib/finanzas/retenciones.ts
export type AplicacionSaldo = { id: string; monto: number | string; fecha: string; pago_id: string | null; facturas: Aplicacion["facturas"] };
/** El saldo a favor retiene cuando se aplica a la factura, no cuando salió el dinero. */
export const aplicacionDeSaldo = (s: AplicacionSaldo): Aplicacion => ({
  pago_id: s.pago_id ?? s.id, monto: s.monto, pagos: { fecha: s.fecha, anulado_en: null }, facturas: s.facturas,
  enlace: s.pago_id ? `/compras/pagos/${s.pago_id}` : `/compras/facturas/${s.facturas.id}`,
});
```

  - `Aplicacion` gana `enlace?: string`; `RenglonRetencion` gana `enlace: string`, con valor `a.enlace ?? \`/compras/pagos/${a.pago_id}\``. `page.tsx:59` usa `r.enlace`.
  - `cargarRetenciones` lee también, en el mismo `Promise.all`, `saldo_aplicaciones` con `select("id, monto, fecha, pago_id, facturas!inner(…mismas columnas…)")`, `.is("quitada_en", null)`, mismos filtros de factura y `order("id")`; pasa `[...aplicaciones, ...saldos.map(aplicacionDeSaldo)]`.
  - `app/banca/sugerencias.ts`: `proveedores(razon_social,nombre_comercial,clabe,cuenta_pl)` y `cuenta: cuentaDelPago(p)`.
  - `app/banca/cuentas/[id]/acciones.ts`, `completar`: leer `${COLS_APLICACIONES},proveedores(cuenta_pl)`; con las aplicaciones de todos los pagos juntas usar `cuentaDelPago({ pago_aplicaciones: p.data.flatMap((x) => x.pago_aplicaciones), proveedores: p.data[0].proveedores })`.
  - `resumenPagosHechos(aplicaciones, proveedores, ctx, aFavor = [])` devuelve además `aFavor: { monto, pagos }`, filtrado por proveedor; con filtro de sucursal es cero. `comprasDatos.ts` lee `pagos` con `a_favor > 0`, sin anular, en el periodo, y la nota agrega: «aFavor es dinero pagado que aún no correspondía a una factura al registrarse; no está en total».

- [ ] **Step 4: Verlas pasar.** Mismo comando del Step 2, más `tests/bancaPanelUso.cjs tests/bancaCompras.cjs`. Expected: PASS. Luego `npm run typecheck`: sin errores.
- [ ] **Step 5: Commit** — `feat(pagos): reglas de saldo a favor y lectores de pagos`

---

### Task 4: Pagos realizados

**Files:**
- Create: `app/compras/pagos/realizados/page.tsx`, `app/compras/pagos/realizados/loading.tsx`, `tests/pagosRealizados.cjs`
- Modify: `app/compras/pagos/page.tsx`, `app/compras/pagos/MenuMas.tsx`, `lib/migas.ts`, `lib/migas.test.ts`, `tests/pagosBandeja.cjs`, `package.json`

**Interfaces:**
- Consumes: `buscar_pagos` (Tarea 2); `leerFiltrosPagos`, `queryPagos`, `ESTADOS`, `FORMAS`, `PaginaPagos` (Tarea 3).
- Produces: ruta `/compras/pagos/realizados` con los parámetros `q, desde, hasta, proveedor, empresa, forma, estado, pagina`.

- [ ] **Step 1: Pruebas que fallan** — `tests/pagosRealizados.cjs`, con el cargador y los dobles de `tests/bancaCompras.cjs` (`cargar`, `base`, `navegacion`, `U`). La página se carga con `rpc` doble que guarda los argumentos:

```js
const PAGINA={total:120,suma:1300,pagina:2,filas:[
 {id:U(1),fecha:'2026-12-11',proveedor:'QUESOS',referencia:'R-1',forma:'transferencia',monto:1300,a_favor:50,disponible:20,anulado:false,emparejado:false,facturas:[{id:U(7),serie:'F',folio:'778',uuid:null}]},
 {id:U(2),fecha:'2026-11-06',proveedor:'OTRO',referencia:null,forma:'efectivo',monto:10,a_favor:0,disponible:0,anulado:true,emparejado:null,facturas:[]}]};
test('realizados: manda los filtros a la base y pinta cada renglón',async()=>{
 const {html,rpcs}=await ver({q:'luz',estado:'saldo',pagina:'2'},{data:PAGINA,error:null});
 assert.deepEqual(rpcs[0],['buscar_pagos',{p_filtros:{q:'luz',desde:'',hasta:'',proveedor:'',empresa:'',forma:'',estado:'saldo'},p_pagina:2}]);
 assert.match(html,/120 pagos/);assert.match(html,/\$1,300\.00/);assert.match(html,new RegExp(`href="/compras/pagos/${U(1)}"`));
 assert.match(html,new RegExp(`href="/compras/facturas/${U(7)}"`));assert.match(html,/A favor \$20\.00/);assert.match(html,/Sin emparejar/);assert.match(html,/Anulado/);
 assert.match(html,/Página 2 de 3/);assert.match(html,/q=luz&amp;estado=saldo&amp;pagina=3/);
});
test('realizados: si la base falla avisa y no dice que no hay pagos',async()=>{
 const {html}=await ver({},{data:null,error:{message:'x'}});
 assert.match(html,/role="alert"/);assert.doesNotMatch(html,/No hay pagos/);
});
test('realizados: fechas al revés avisan sin consultar',async()=>{
 const {html,rpcs}=await ver({desde:'2026-12-31',hasta:'2026-12-01'},{data:PAGINA,error:null});
 assert.equal(rpcs.length,0);assert.match(html,/fecha inicial/);
});
test('pagos: la dirección anterior lleva a los pagos del mes y conserva filtros',async()=>{
 const destino=await abrirPagos({pestana:'pagado',empresa:'AAA010101AA1',proveedor:U(3)},'2026-12-22');
 assert.equal(destino,`/compras/pagos/realizados?desde=2026-12-01&hasta=2026-12-22&proveedor=${U(3)}&empresa=AAA010101AA1`);
});
```

`ver(consulta, respuesta)` devuelve `{html, rpcs}`; `abrirPagos` captura el `redirect`. En `lib/migas.test.ts`: `migas("/compras/pagos/realizados", admin)` → `Compras › Pagos(/compras/pagos) › Pagos realizados`. En `tests/pagosBandeja.cjs`: el menú Más conserva sus enlaces.

- [ ] **Step 2: Verlas fallar.** Run: `node --experimental-strip-types --test tests/pagosRealizados.cjs lib/migas.test.ts`. Expected: FAIL.

- [ ] **Step 3: Página**

```tsx
// app/compras/pagos/realizados/page.tsx
import Link from "next/link";
import { Aviso } from "@/components/Aviso";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { EstadoVacio } from "@/components/EstadoVacio";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaTexto, pesos } from "@/lib/formato";
import { nombreFactura } from "@/lib/compras/facturas";
import { ESTADOS, FORMAS, leerFiltrosPagos, queryPagos, type FiltrosPagos, type PaginaPagos } from "@/lib/compras/pagosRealizados";
import { NOMBRE_FORMA_PAGO } from "@/lib/compras/proveedores";
import { leerRazonesSociales } from "@/lib/compras/razonesSociales";
import { puedeEditarCompras } from "@/lib/roles";

const POR_PAGINA = 50, RUTA = "/compras/pagos/realizados";

export default async function PagosRealizados({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const consulta = await searchParams, f = leerFiltrosPagos(consulta), { pagina, ...filtros } = f;
  const { supabase, perfil } = await obtenerPerfil();
  const alReves = !!f.desde && !!f.hasta && f.desde > f.hasta;
  const [r, proveedores, razones] = await Promise.all([
    alReves ? Promise.resolve({ data: null, error: null }) : supabase.rpc("buscar_pagos", { p_filtros: filtros, p_pagina: pagina }),
    supabase.from("proveedores").select("id, razon_social, nombre_comercial").order("razon_social").returns<{ id: string; razon_social: string; nombre_comercial: string | null }[]>(),
    leerRazonesSociales(supabase),
  ]);
  if (r.error) console.error("Pagos realizados", r.error);
  const d = r.data as PaginaPagos | null, paginas = d ? Math.max(1, Math.ceil(d.total / POR_PAGINA)) : 1, filtrada = Object.values(filtros).some(Boolean);
  const url = (c: Partial<FiltrosPagos>) => { const s = queryPagos(f, c); return s ? `${RUTA}?${s}` : RUTA; };
  return <>
    <EncabezadoPagina titulo="Pagos realizados" descripcion="Todo lo pagado a proveedores, de cualquier mes."
      acciones={puedeEditarCompras(perfil.rol) && <Link className="boton" href="/compras/pagos/nuevo">Registrar pago</Link>} />
    <Aviso error={alReves ? "La fecha inicial debe ser anterior a la final." : r.error ? "No se pudieron consultar los pagos. Recarga la página." : undefined} />
    <form className="barra-filtros pagos-filtros" role="search">
      <label className="campo">Buscar<input type="search" name="q" defaultValue={f.q} maxLength={100} placeholder="Proveedor, referencia, folio o monto" /></label>
      <label className="campo">Desde<input type="date" name="desde" defaultValue={f.desde} /></label>
      <label className="campo">Hasta<input type="date" name="hasta" defaultValue={f.hasta} /></label>
      <label className="campo">Proveedor<select name="proveedor" defaultValue={f.proveedor}><option value="">Todos</option>{(proveedores.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.nombre_comercial ?? p.razon_social}</option>)}</select></label>
      <label className="campo">Razón social<select name="empresa" defaultValue={f.empresa}><option value="">Todas</option>{razones.map((e) => <option key={e.rfc} value={e.rfc}>{e.razon_social}</option>)}</select></label>
      <label className="campo">Forma<select name="forma" defaultValue={f.forma}><option value="">Todas</option>{FORMAS.map((x) => <option key={x} value={x}>{NOMBRE_FORMA_PAGO[x]}</option>)}</select></label>
      <label className="campo">Estado<select name="estado" defaultValue={f.estado}>{Object.entries(ESTADOS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      <button className="boton boton-secundario boton-compacto" type="submit">Filtrar</button>
      {filtrada && <Link href={RUTA}>Quitar filtros</Link>}
    </form>
    {d && <section className="seccion">
      <p className="saldo-nota"><strong>{pesos(d.suma)}</strong> · {d.total} {d.total === 1 ? "pago" : "pagos"} · los anulados no suman</p>
      {!d.filas.length ? <EstadoVacio icono="bandeja" titulo={filtrada ? "No hay pagos con estos filtros" : "No hay pagos registrados"} descripcion={filtrada ? "Cambia las fechas o el texto de búsqueda." : "Aparecen al registrar un pago."} />
        : <ul className="pagos-renglones">{d.filas.map((p) => <li key={p.id} className="pagos-renglon pagos-renglon-pago" data-alerta={p.anulado ? "si" : undefined}>
          <span className="pagos-renglon-folio">{p.proveedor}</span>
          <span className="pagos-renglon-fechas">{fechaTexto(p.fecha)}{p.referencia && <> · ref. {p.referencia}</>}
            {p.facturas.map((x) => <span key={x.id}> · <Link href={`/compras/facturas/${x.id}`}>{nombreFactura(x)}</Link></span>)}</span>
          <span className="pagos-renglon-estados"><span className="insignia">{NOMBRE_FORMA_PAGO[p.forma]}</span>
            {p.disponible > 0 && <span className="insignia">{`A favor ${pesos(p.disponible)}`}</span>}
            {p.emparejado !== null && <span className="insignia">{p.emparejado ? "Emparejado" : "Sin emparejar"}</span>}
            {p.anulado && <span className="insignia" data-tono="peligro">Anulado</span>}</span>
          <strong className="pagos-renglon-monto"><Link href={`/compras/pagos/${p.id}`}>{pesos(p.monto)}</Link></strong>
          <span className="pagos-renglon-accion" />
        </li>)}</ul>}
      {paginas > 1 && <nav className="acciones" aria-label="Páginas">
        {d.pagina > 1 && <Link href={url({ pagina: d.pagina - 1 })}>← Anterior</Link>}<span>{`Página ${d.pagina} de ${paginas}`}</span>
        {d.pagina < paginas && <Link href={url({ pagina: d.pagina + 1 })}>Siguiente →</Link>}</nav>}
    </section>}
  </>;
}
```

`loading.tsx` copia el patrón de `app/banca/cuentas/[id]/loading.tsx`.

- [ ] **Step 4: Pagos**
  - Al inicio de `Pagos`, tras leer parámetros: si `pestanaParam === "pagado"`, `redirect(\`/compras/pagos/realizados?${queryPagos({ q: "", desde: \`${hoy.slice(0, 7)}-01\`, hasta: hoy, proveedor, empresa: empresaParam, forma: "", estado: "", pagina: 1 })}\`)`.
  - «Pagado este mes» enlaza a esa misma dirección con la razón social elegida. Se quitan la pestaña `pagado`, `pagosVisibles` e `idsDelFiltro`.
  - Encabezado: `<Link className="boton boton-secundario" href={…realizados?empresa=…}>Pagos realizados</Link>` junto a Más.
  - `pagos` lee solo `id, fecha, a_favor, anulado_en, proveedor_id, rfc_pagador` con `.gt("a_favor", 0)`. `pagado` recibe lo aplicado más `aFavorDelFiltro(pagos, { proveedor, empresa, sucursal })`.
  - `lib/migas.ts`: `{ patron: "/compras/pagos/realizados", texto: "Pagos realizados" }`, antes de `/compras/pagos/:id`.

- [ ] **Step 5: Verlas pasar.** Run: `node --experimental-strip-types --test tests/pagosRealizados.cjs tests/pagosBandeja.cjs tests/pagosVista.cjs lib/migas.test.ts` y `npm run typecheck`. Expected: PASS y sin errores.
- [ ] **Step 6: Commit** — `feat(pagos): lista de pagos realizados`

---

### Task 5: Registrar anticipo y pago de más

**Files:**
- Create: `app/compras/pagos/nuevo/FormAnticipo.tsx`, `tests/pagosAnticipo.cjs`
- Modify: `app/compras/pagos/nuevo/page.tsx`, `app/compras/pagos/nuevo/FormPago.tsx`, `app/compras/pagos/acciones.ts`, `package.json`

**Interfaces:**
- Consumes: `registrar_pago_con_saldo` (Tarea 1); `sobranteDelPago` (Tarea 3).
- Produces: `registrarAnticipo(previo: EstadoPago, fd: FormData): Promise<EstadoPago>`; `registrarPago` acepta `a_favor` y `confirma_favor=si`; `/compras/pagos/nuevo?tipo=anticipo&proveedor=…&empresa=…`.

- [ ] **Step 1: Pruebas que fallan** — `tests/pagosAnticipo.cjs`, con el cargador y `registrar()` de `tests/bancaCompras.cjs`:

```js
test('pago de más: con la confirmación llama a la función de saldo con lo que queda a favor',async()=>{
 const r=await registrar({monto:'150',a_favor:'50',confirma_favor:'si'});
 assert.equal(r.rpc,'registrar_pago_con_saldo');assert.equal(r.datos.monto,150);assert.equal(r.datos.a_favor,50);assert.equal(r.datos.empresa,'AAA010101AAA');
});
test('pago de más: sin confirmar, en efectivo o histórico no registra ni sube nada',async()=>{
 for(const x of [{confirma_favor:''},{origen:'ventas',nota_boveda:'Pago de luz'},{historico:'on',nota_boveda:'Pago de luz'}]){
  const r=await registrar({monto:'150',a_favor:'50',confirma_favor:'si',...x});assert.equal(r.rpc,undefined);assert.equal(r.subidos.length,0);assert.match(decodeURIComponent(r.destino),/a favor/);
 }
});
test('sin saldo a favor sigue usando registrar_pago_simple',async()=>{assert.equal((await registrar({})).rpc,'registrar_pago_simple')});
test('anticipo: manda motivo y orden, sin facturas, y va al detalle',async()=>{
 const r=await anticipo({monto:'1,000.50',motivo_anticipo:'  Anticipo de obra ',orden:U(5)});
 assert.deepEqual([r.rpc,r.datos.monto,r.datos.a_favor,r.datos.motivo_anticipo,r.datos.orden,r.datos.aplicaciones],['registrar_pago_con_saldo',1000.5,1000.5,'Anticipo de obra',U(5),[]]);
 assert.match(r.destino,new RegExp(`^/compras/pagos/${U(9)}\\?ok=`));
});
test('anticipo: monto ambiguo, sin comprobante o motivo corto responde en el formulario sin subir nada',async()=>{
 for(const x of [{monto:'1.000,50'},{comprobante:null},{motivo_anticipo:'x'},{referencia:'a'}]){const r=await anticipo(x);assert.ok(r.estado.error);assert.equal(r.destino,null);assert.equal(r.subidos.length,0);}
});
test('anticipo: si la base rechaza, borra el comprobante y conserva lo capturado',async()=>{
 const r=await anticipo({},{code:'P0001',message:'Esa referencia ya está'});assert.match(r.estado.error,/referencia/);assert.deepEqual(r.borrados,r.subidos);
});
```

`registrar` y `anticipo` guardan en `rpc` el nombre de la primera llamada. Además, dos pruebas de vista con `renderToStaticMarkup`: la página con `tipo=anticipo` muestra monto, motivo y orden aunque el proveedor no tenga facturas; sin `tipo` muestra «Total pagado».

- [ ] **Step 2: Verlas fallar.** Run: `node --experimental-strip-types --test tests/pagosAnticipo.cjs`. Expected: FAIL.

- [ ] **Step 3: Acciones.** Extraer de `registrarPago` la subida a una función local usada por las dos acciones:

```ts
/** Sube el comprobante; devuelve su ruta o el motivo por el que no se pudo. */
async function subirComprobante(supabase: SupabaseClient, archivo: File): Promise<{ ruta: string } | { error: string }> {
  const ext = COMPROBANTE[archivo.type];
  if (!ext) return { error: "El comprobante debe ser PDF o foto (JPG, PNG o HEIC)." };
  if (archivo.size > MAX_BYTES) return { error: "El comprobante pesa más de 5 MB." };
  const ruta = `pagos/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(ruta, archivo, { contentType: archivo.type, upsert: false });
  return error ? { error: `No se pudo subir el comprobante: ${error.message}` } : { ruta };
}

export async function registrarAnticipo(_: EstadoPago, fd: FormData): Promise<EstadoPago> {
  const txt = (k: string) => String(fd.get(k) ?? "").trim(), para = txt("huella");
  const falla = (error: string): EstadoPago => ({ error, para });
  const supabase = await clienteAdmin("/compras/pagos");
  const monto = leerMonto(txt("monto")), archivo = fd.get("comprobante"), motivo = txt("motivo_anticipo");
  const comprobante = archivo instanceof File && archivo.size > 0 ? archivo : null;
  if (!monto) return falla("Escribe el monto con números, por ejemplo 1,250.50.");
  if (motivo.length < 5 || motivo.length > 500) return falla("Escribe el motivo del anticipo (5 a 500 caracteres).");
  const falta = faltaParaBanco({ origen: txt("origen"), historico: false, referencia: txt("referencia"), comprobante: !!comprobante });
  if (falta || !comprobante) return falla(falta ?? "Adjunta el comprobante de la transferencia o del cargo.");
  const otroPago = txt("otro_pago") === "si", nota = txt("nota_otro_pago");
  if (otroPago && (nota.length < 5 || nota.length > 500)) return { error: "Banca ya registró un pago igual a este proveedor.", nota: "Explica por qué es otro pago (5 a 500 caracteres).", pide: "otro_pago", para };
  const subida = await subirComprobante(supabase, comprobante);
  if ("error" in subida) return falla(subida.error);
  const { data: id, error } = await supabase.rpc("registrar_pago_con_saldo", { p_datos: {
    solicitud: txt("solicitud"), proveedor: txt("proveedor_id"), empresa: txt("empresa"), fecha: txt("fecha"), monto, a_favor: monto, origen: txt("origen"),
    referencia: txt("referencia"), comprobante: subida.ruta, aplicaciones: [], motivo: txt("motivo_fuera_de_dia") || null, motivo_anticipo: motivo, orden: txt("orden") || null,
    ...(otroPago ? { otro_pago: true, nota_otro_pago: nota } : {}),
  } });
  if (error) {
    await supabase.storage.from(BUCKET).remove([subida.ruta]);
    return error.hint === "otro_pago" ? { error: error.message, pide: "otro_pago", para } : falla(error.code === "P0001" ? error.message : "No se pudo registrar el anticipo. Inténtalo de nuevo.");
  }
  revalidatePath("/compras", "layout"); revalidatePath("/", "layout");
  redirect(`/compras/pagos/${id as string}?ok=${encodeURIComponent("Anticipo registrado. Queda a favor hasta que lo apliques a una factura.")}`);
}
```

  - `EstadoPago` pasa a `{ error: string; nota?: string; pide?: "otro_pago"; para: string } | null`.
  - `registrarPago`: `const aFavor = leerMonto(String(fd.get("a_favor") ?? "")) ?? 0`. `revisarPago` recibe `monto - aFavor` redondeado a centavos. Si `aFavor > 0` y (origen no es transferencia ni tarjeta, es histórico, o falta `confirma_favor=si`), `volver(ruta, "error", "Confirma que quedan $… a favor; solo aplica a transferencia o tarjeta.")` antes de subir archivos.
  - Con `aFavor > 0` llama a `registrar_pago_con_saldo` con las claves de la Tarea 1; si no, la llamada actual queda igual.

- [ ] **Step 4: `FormPago`.** Tras «Total a pagar», solo si `banco && !historico`:

```tsx
<div className="campo"><label htmlFor="total-pagado">Total pagado (solo si salió más dinero)</label>
  <input id="total-pagado" inputMode="decimal" value={totalEscrito} onChange={(e) => { setTotalEscrito(e.target.value); setConfirmaFavor(false); }} placeholder={r.total.toFixed(2)} /></div>
{sobra.error && <p className="aviso aviso-error" role="status">{sobra.error}</p>}
{sobra.aFavor > 0 && <label className="casilla"><input type="checkbox" checked={confirmaFavor} onChange={(e) => setConfirmaFavor(e.target.checked)} /> Quedan {pesos(sobra.aFavor)} a favor de este proveedor</label>}
```

  Con:

```tsx
const [totalEscrito, setTotalEscrito] = useState(""), [confirmaFavor, setConfirmaFavor] = useState(false);
const sobra = banco && !historico ? sobranteDelPago(totalEscrito, r.total, !conAbono.length) : { total: r.total, aFavor: 0, error: null };
const bloqueo = r.error ?? sobra.error ?? (sobra.aFavor > 0 && !confirmaFavor ? "Confirma lo que queda a favor." : null);
```

  El campo oculto `monto` lleva `sobra.total`; se agregan `a_favor` y `confirma_favor`. `huella` incluye `sobra.total`. `bloqueo` sustituye a `r.error` en «Revisar y confirmar», `continuar` y `onSubmit`. El paso 2 muestra `sobra.total` y, si hay, el renglón «A favor · $50.00». `banco` y `conAbono` se calculan antes de `huella`.

- [ ] **Step 5: `FormAnticipo`.** Cliente, con `useActionState(registrarAnticipo, null)` y el mismo envío manual de `FormPago` para no perder lo capturado. Props: `{ proveedorId, proveedorNombre, empresa: { rfc, nombre, cuenta }, hoy, dias, ordenes: { id: string; folio: string }[], solicitud }`. Campos, en este orden: monto, motivo (`motivo_anticipo`, 5 a 500), orden opcional, forma (transferencia o tarjeta), fecha (máximo hoy), motivo fuera de día si aplica, referencia, comprobante. `huella = JSON.stringify([monto, fecha, origen])`; la confirmación «Es otro pago» usa `seguirConfirmaciones` igual que `FormPago`. Antes del botón: «Quedan {monto} a favor de {proveedor} con {razón social}. No cuenta como gasto hasta que lo apliques a una factura.» Sin cuenta configurada muestra el mismo aviso de `FormPago` y desactiva el botón. Botón: «Registrar anticipo».

- [ ] **Step 6: Página.** `tipo` se lee de la URL. Arriba, `nav.segmentos` con «Pago de facturas» y «Anticipo», conservando proveedor y razón social; el formulario de búsqueda lleva `tipo` oculto. En anticipo no se exige que haya facturas: con proveedor activo y razón social elegidos se leen `ordenes_compra` (`confirmada`, `cerrada`, mismo proveedor y RFC, 50 más recientes) y se muestra `FormAnticipo`. Si solo hay una razón social activa con cuenta, se preselecciona. La razón social secundaria sin cuenta puede elegirse y muestra el aviso.

- [ ] **Step 7: Verlas pasar.** Run: `node --experimental-strip-types --test tests/pagosAnticipo.cjs tests/bancaCompras.cjs tests/pagoParcialVista.cjs` y `npm run typecheck`. Expected: PASS y sin errores.
- [ ] **Step 8: Commit** — `feat(pagos): registrar anticipos y pagos de más`

---

### Task 6: Aplicar, quitar y saldo del proveedor

**Files:**
- Create: `app/compras/saldos/datos.ts`, `app/compras/saldos/acciones.ts`, `app/compras/saldos/AplicarSaldo.tsx`, `app/compras/saldos/AplicacionesSaldo.tsx`, `app/compras/saldos/SaldoProveedor.tsx`, `tests/saldosVista.cjs`
- Modify: `app/compras/facturas/[id]/page.tsx`, `app/compras/pagos/[id]/page.tsx`, `app/compras/proveedores/[id]/page.tsx`, `package.json`

**Interfaces:**
- Consumes: `aplicar_saldo`, `quitar_saldo_aplicado`, `registrar_saldo_reconocido`, `anular_saldo_reconocido`, `saldos_favor`; `SaldoFavor`, `ordenarSaldos`, `montoPropuesto`, `nombreSaldo`.
- Produces:
  - `leerSaldos(db, filtro: { proveedor: string; rfc?: string }): Promise<SaldoFavor[] | null>`; `null` si falló.
  - `leerAplicaciones(db, por: { factura: string } | { pago: string } | { reconocidos: string[] }): Promise<AplicacionHecha[] | null>` con `{ id, monto, fecha, creado_en, quitada_en, motivo_quitar, pago_id, saldo_id, factura: { id, serie, folio, uuid }, creador: string | null, quitador: string | null }`.
  - `aplicarSaldo(fd)`, `quitarSaldo(fd)`, `registrarReconocido(fd)`, `anularReconocido(fd)`; `volver_a` acepta solo `/compras/(facturas|pagos|proveedores)/<uuid>`.
  - `<AplicarSaldo opciones={{ clave, titulo, detalle, origen, saldoId, facturaId, disponible, debe, desde }[]} hoy volver />`, `<AplicacionesSaldo filas edita volver mira="factura"|"origen" />`, `<SaldoProveedor id edita />`.

- [ ] **Step 1: Pruebas que fallan** — `tests/saldosVista.cjs` (cargador y dobles de `tests/bancaCompras.cjs`):

```js
test('factura: ofrece los saldos de su razón social, primero el de su orden, con el monto propuesto',async()=>{
 const html=await verFactura({saldo:80,saldos:[S1({disponible:200,fecha:'2026-12-01'}),S2({disponible:50,orden_id:U(5),fecha:'2026-12-09'})],ordenes:[U(5)]});
 assert.match(html,/tiene \$250\.00 a favor/);assert.ok(html.indexOf('value="50.00"')<html.indexOf('value="80.00"'));
});
test('factura: si no se puede leer el saldo avisa y no muestra cero',async()=>{
 const html=await verFactura({saldo:80,saldos:null});assert.match(html,/No se pudo consultar el saldo a favor/);assert.doesNotMatch(html,/\$0\.00 a favor/);
});
test('factura: pagada, cancelada o para corporativo no ofrece aplicar',async()=>{
 for(const x of [{saldo:0,estado:'pagada'},{estado:'cancelada'},{rol:'corporativo'}])assert.doesNotMatch(await verFactura({saldo:80,saldos:[S1()],...x}),/>Aplicar saldo</);
});
test('pago: lista lo que vuelve a quedar por pagar antes de anular',async()=>{
 const html=await verPago({a_favor:100,aplicaciones:[{folio:'10',monto:900}],despues:[{folio:'22',monto:60}]});
 assert.match(html,/Disponible/);assert.match(html,/\$40\.00/);assert.match(html,/vuelven a quedar por pagar[^<]*10[^<]*22/i);
});
test('aplicarSaldo: manda los datos y regresa solo a Compras',async()=>{
 const r=await accion('aplicarSaldo',{solicitud:U(1),origen:'pago',saldo:U(2),factura:U(3),monto:'1,050.50',fecha:'2026-12-12',volver_a:`/compras/facturas/${U(3)}`});
 assert.deepEqual(r.rpc,['aplicar_saldo',{p_solicitud:U(1),p_origen:'pago',p_id:U(2),p_factura:U(3),p_monto:1050.5,p_fecha:'2026-12-12'}]);assert.match(r.destino,new RegExp(`^/compras/facturas/${U(3)}\\?ok=`));
 assert.match((await accion('aplicarSaldo',{monto:'5',volver_a:'https://otro.mx'})).destino,/^\/compras\/pagos\?/);
 assert.equal((await accion('aplicarSaldo',{solicitud:U(1),origen:'pago',saldo:U(2),factura:U(3),monto:'1,5',fecha:'2026-12-12',volver_a:`/compras/facturas/${U(3)}`})).rpc,undefined);
});
test('registrarReconocido: exige documento y lo borra si la base rechaza',async()=>{
 assert.equal((await accion('registrarReconocido',{...RECON,documento:null})).rpc,undefined);
 const r=await accion('registrarReconocido',RECON,{code:'P0001',message:'Esa referencia ya está registrada'});assert.deepEqual(r.borrados,r.subidos);assert.match(decodeURIComponent(r.destino),/referencia/);
});
```

Las fábricas `S1`, `S2`, `RECON`, `verFactura`, `verPago` y `accion` se definen al inicio del archivo; las páginas grandes se prueban a través de los componentes que usan (`AplicarSaldo`, `AplicacionesSaldo`, el bloque de anulación extraído como `AvisoAnulacion`) y no cargando la página de factura completa.

- [ ] **Step 2: Verlas fallar.** Run: `node --experimental-strip-types --test tests/saldosVista.cjs`. Expected: FAIL.

- [ ] **Step 3: Acciones y datos**

```ts
// app/compras/saldos/acciones.ts
"use server";
import { revalidatePath } from "next/cache";
import { leerMonto } from "@/lib/compras/pagos";
import { clienteAdmin, volver } from "../servidor";

const BUCKET = "facturas", MAX_BYTES = 5 * 1024 * 1024;
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif" };
const txt = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const destino = (fd: FormData) => (/^\/compras\/(facturas|pagos|proveedores)\/[a-f\d-]{36}$/i.test(txt(fd, "volver_a")) ? txt(fd, "volver_a") : "/compras/pagos");
function terminar(ruta: string, error: { code?: string; message: string } | null, ok: string): never {
  if (error && error.code !== "P0001") console.error("Saldo a favor", error);
  if (error) volver(ruta, "error", error.code === "P0001" ? error.message : "No se pudo guardar. Inténtalo de nuevo.");
  revalidatePath("/compras", "layout"); revalidatePath("/finanzas", "layout");
  return volver(ruta, "ok", ok);
}

export async function aplicarSaldo(fd: FormData) {
  const ruta = destino(fd), db = await clienteAdmin(ruta), monto = leerMonto(txt(fd, "monto"));
  if (!monto) volver(ruta, "error", "Escribe el monto con números, por ejemplo 1,250.50.");
  const { error } = await db.rpc("aplicar_saldo", { p_solicitud: txt(fd, "solicitud"), p_origen: txt(fd, "origen"), p_id: txt(fd, "saldo"), p_factura: txt(fd, "factura"), p_monto: monto, p_fecha: txt(fd, "fecha") });
  terminar(ruta, error, "Saldo aplicado.");
}
export async function quitarSaldo(fd: FormData) {
  const ruta = destino(fd), db = await clienteAdmin(ruta);
  const { error } = await db.rpc("quitar_saldo_aplicado", { p_id: txt(fd, "id"), p_motivo: txt(fd, "motivo") });
  terminar(ruta, error, "Se quitó el saldo; la factura vuelve a deber ese monto.");
}
export async function anularReconocido(fd: FormData) {
  const ruta = destino(fd), db = await clienteAdmin(ruta);
  const { error } = await db.rpc("anular_saldo_reconocido", { p_id: txt(fd, "id"), p_motivo: txt(fd, "motivo") });
  terminar(ruta, error, "Saldo anulado.");
}
export async function registrarReconocido(fd: FormData) {
  const ruta = destino(fd), db = await clienteAdmin(ruta), monto = leerMonto(txt(fd, "monto")), archivo = fd.get("documento");
  if (!monto) volver(ruta, "error", "Escribe el monto con números, por ejemplo 1,250.50.");
  if (!(archivo instanceof File) || !archivo.size) return volver(ruta, "error", "Adjunta el documento del proveedor.");
  if (!EXT[archivo.type] || archivo.size > MAX_BYTES) volver(ruta, "error", "El documento debe ser PDF o foto de hasta 5 MB.");
  const documento = `saldos/${crypto.randomUUID()}.${EXT[archivo.type]}`;
  const subida = await db.storage.from(BUCKET).upload(documento, archivo, { contentType: archivo.type, upsert: false });
  if (subida.error) volver(ruta, "error", "No se pudo subir el documento. Inténtalo de nuevo.");
  const { error } = await db.rpc("registrar_saldo_reconocido", { p_datos: { solicitud: txt(fd, "solicitud"), proveedor: txt(fd, "proveedor"), empresa: txt(fd, "empresa"), fecha: txt(fd, "fecha"), monto, motivo: txt(fd, "motivo"), referencia: txt(fd, "referencia"), documento } });
  if (error) await db.storage.from(BUCKET).remove([documento]);
  terminar(ruta, error, "Saldo a favor registrado.");
}
```

  `datos.ts` lee `saldos_favor` y `saldo_aplicaciones` con `leerTodo`, convierte los importes a número y, si algo falla, hace `console.error` y devuelve `null`. Las relaciones a `perfiles` usan `perfiles!creado_por(nombre)` y `perfiles!quitada_por(nombre)`; `facturas(id,serie,folio,uuid)`.

- [ ] **Step 4: Componentes**

```tsx
// app/compras/saldos/AplicarSaldo.tsx
import { randomUUID } from "node:crypto";
import { BotonEnviar } from "@/components/BotonEnviar";
import { pesos } from "@/lib/formato";
import { montoPropuesto } from "@/lib/compras/saldos";
import { aplicarSaldo } from "./acciones";

export type OpcionSaldo = { clave: string; titulo: string; detalle: string; origen: "pago" | "reconocido"; saldoId: string; facturaId: string; disponible: number; debe: number; desde: string };
/** Un formulario por opción: el monto propuesto depende de cada saldo y factura. */
export function AplicarSaldo({ opciones, hoy, volver }: { opciones: OpcionSaldo[]; hoy: string; volver: string }) {
  return <ul className="pagos-renglones">{opciones.map((o) => <li key={o.clave}><details><summary>{o.titulo} · disponible {pesos(o.disponible)} <small>{o.detalle}</small></summary>
    <form action={aplicarSaldo} className="formulario">
      <input type="hidden" name="solicitud" value={randomUUID()} /><input type="hidden" name="origen" value={o.origen} /><input type="hidden" name="saldo" value={o.saldoId} />
      <input type="hidden" name="factura" value={o.facturaId} /><input type="hidden" name="volver_a" value={volver} />
      <div className="rejilla">
        <label className="campo">Monto<input name="monto" inputMode="decimal" required defaultValue={montoPropuesto(o.disponible, o.debe).toFixed(2)} /></label>
        <label className="campo">Fecha de aplicación<input name="fecha" type="date" required min={o.desde} max={hoy} defaultValue={hoy} /></label>
      </div>
      <BotonEnviar pendiente="Aplicando…">Aplicar saldo</BotonEnviar>
    </form></details></li>)}</ul>;
}
```

  - `AplicacionesSaldo`: `dl.tarjeta-datos` con fecha, monto, quién la hizo y enlace (a la factura si `mira="origen"`, al pago si `mira="factura"`; sin enlace si es saldo reconocido). Las quitadas dicen «quitada: motivo». Con `edita`, cada vigente lleva un `details` «Quitar» con motivo (5 a 1,000).
  - `SaldoProveedor`: servidor. Lee saldos, razones sociales y reconocidos vigentes con su documento firmado una hora. Por razón social: título con el disponible total y un renglón por origen con fecha, nombre, original, aplicado y restante; el origen de un pago enlaza al pago. Los reconocidos sin aplicaciones muestran «Anular». Con `edita`, `details` «Registrar saldo que reconoce el proveedor» con razón social, monto, fecha, motivo, referencia y documento, y la nota «No registra una salida de dinero.» Si la lectura falla: «No se pudo consultar el saldo a favor. Recarga la página.»

- [ ] **Step 5: Páginas**
  - Factura: leer `leerSaldos({ proveedor, rfc: f.rfc_receptor })` y `leerAplicaciones({ factura: id })` junto con `pagosFactura`. En la pestaña Pagos: aviso «{proveedor} tiene $X a favor» y `AplicarSaldo` si `edita`, es de ingreso y `saldo > 0`, con `ordenarSaldos(saldos, ligadas)`; después `AplicacionesSaldo`. El contador suma las aplicaciones de saldo. En el encabezado, si hay saldo, enlace a esa pestaña. `eventos` gana «Saldo a favor aplicado» y «Saldo a favor quitado», con fecha, monto, autor y enlace al pago.
  - Pago: agregar `a_favor, orden_id, motivo_anticipo, proveedor_id` y `ordenes_compra(folio)` al `select`. Mostrar motivo y orden del anticipo, «Quedó a favor», «Disponible» y `AplicacionesSaldo mira="origen"`. Si `edita` y hay disponible, `AplicarSaldo` con las facturas pendientes de ese proveedor y razón social, por vencimiento. `AvisoAnulacion` lista los folios de `pago_aplicaciones` y de aplicaciones vigentes: «Estas facturas vuelven a quedar por pagar: …»; se muestra al anular y también cuando se anula desde Banca.
  - Proveedor: `<SaldoProveedor id={id} edita={edita} />` debajo de `ComprasProveedor`.

- [ ] **Step 6: Verlas pasar.** Run: `node --experimental-strip-types --test tests/saldosVista.cjs tests/bancaCompras.cjs` y `npm run typecheck`. Expected: PASS y sin errores.
- [ ] **Step 7: Commit** — `feat(pagos): aplicar y consultar el saldo a favor`

---

### Task 7: Panel de Banca

**Files:**
- Modify: `lib/banca/categorias.ts`, `lib/banca/formulario.ts`, `lib/banca/panel.ts` y sus pruebas, `app/banca/cuentas/[id]/datos.ts`, `app/banca/cuentas/[id]/PanelMovimiento.tsx`, `tests/bancaPanel.cjs`, `tests/bancaPanelUso.cjs`

**Interfaces:**
- Consumes: `categorizar_banca` con `anticipo` y `a_favor` (Tarea 2).
- Produces: `Categoria` incluye `"anticipo"`; `frasePrevia({ …, aFavor?: number })` en pesos; `DatosPanel` libre gana `ordenes: { id; folio; proveedor_id }[]` y el hecho gana `liberadas: string[]`.

- [ ] **Step 1: Pruebas que fallan**

```ts
// lib/banca/categorias.test.ts
test("anticipo: solo en cargos, crea registro y explica que no es gasto", () => {
  assert.ok(categoriasDe("cargo").some((c) => c.clave === "anticipo" && c.crea)); assert.ok(!categoriasDe("abono").some((c) => c.clave === "anticipo"));
  assert.match(frasePrevia({ categoria: "anticipo", total: 500, iva: 0, cuenta: null }), /\$500\.00 a favor.*P&L no cambia/);
  assert.match(frasePrevia({ categoria: "pago_factura", total: 1000, iva: 0, cuenta: null, aFavor: 50 }), /\$950\.00.*\$50\.00 a favor/);
});
// lib/banca/formulario.test.ts — `fd` y `U` del archivo
test("anticipo: manda motivo y orden; el pago de más solo si se confirmó", () => {
  assert.deepEqual(armarSolicitud(fd({ categoria: "anticipo", proveedor: U + "3", motivo_anticipo: " Anticipo de obra ", orden: "" })).args.p_datos, { categoria: "anticipo", nota: "", proveedor: U + "3", motivo_anticipo: "Anticipo de obra" });
  assert.throws(() => armarSolicitud(fd({ categoria: "anticipo", proveedor: U + "3", motivo_anticipo: "x" })), /motivo/);
  const pago = { categoria: "pago_factura", proveedor: U + "3", ["aplicar_" + U + "4"]: "950", a_favor: "50.00" };
  assert.equal((armarSolicitud(fd({ ...pago, dejar_a_favor: "si" })).args.p_datos as { a_favor: number }).a_favor, 50);
  assert.ok(!("a_favor" in (armarSolicitud(fd(pago)).args.p_datos as object)));
});
// lib/banca/panel.test.ts
test("anticipo: un solo movimiento y solo proveedores activos", () => {
  const ms = [{ id: "a" }, { id: "b" }];
  assert.equal(movimientosDe({ movimientos: ms, elegido: "a", sugerencia: null, modo: "categorizar", categoria: "anticipo", juntos: true }).movimientos.length, 1);
  assert.deepEqual(proveedoresPara("anticipo", [{ id: "p", activo: false }], [{ proveedor_id: "p" }]), []);
});
```

En `tests/bancaPanelUso.cjs`, con sus ayudas de interacción: (a) elegir factura de $950 en un cargo de $1,000 muestra la casilla «Dejar $50.00 a favor»; al marcarla se envían `dejar_a_favor=si` y `a_favor=50.00`; cambiar el monto la desmarca; (b) con la factura sin liquidar no aparece; (c) «Anticipo a proveedor» muestra motivo y solo las órdenes del proveedor elegido; (d) Deshacer lista los folios de `liberadas`.

- [ ] **Step 2: Verlas fallar.** Run: `node --experimental-strip-types --test lib/banca/categorias.test.ts lib/banca/formulario.test.ts lib/banca/panel.test.ts tests/bancaPanel.cjs tests/bancaPanelUso.cjs`. Expected: FAIL.

- [ ] **Step 3: Implementar**
  - `categorias.ts`: `{ clave: "anticipo", nombre: "Anticipo a proveedor", lado: "cargo", crea: true, concepto: null, notaObligatoria: false }` después de `pago_factura`. En `frasePrevia`:

```ts
if (c === "anticipo") return `Se registrará un pago de ${pesos(total)} a favor de este proveedor. El P&L no cambia: el gasto cuenta cuando llegue la factura.`;
if (c === "pago_factura" && aFavor > 0) return `Se registrará un pago de ${pesos(total)}: ${pesos(Math.round((total - aFavor) * 100) / 100)} a la factura y ${pesos(aFavor)} a favor del proveedor. El P&L no cambia: la factura ya cuenta.`;
```

  - `formulario.ts`: la rama `anticipo` valida `motivo_anticipo` (5 a 500), lo agrega y agrega `orden` solo si es UUID. En `pago_factura`, si `dejar_a_favor === "si"`, `datos.a_favor = aCentavos(a_favor) / 100`; si es nulo o cero, `ErrorDeCaptura("Vuelve a revisar lo que queda a favor.")`. `sucursal` no se envía en `anticipo`.
  - `panel.ts`: `movimientosDe` trata `anticipo` como `pago_factura`.
  - `datos.ts`: en el `Promise.all` del panel libre, `ordenes_compra` `select("id,folio,proveedor_id")`, `rfc_receptor` de la cuenta, `estado` en `confirmada, cerrada`, más recientes primero, con `leerTodo`. En el hecho con `pago_creado_id`, leer los folios de `saldo_aplicaciones` vigentes de ese pago.
  - `PanelMovimiento.tsx`: estado `motivo_anticipo` y `orden` en `v`; `const sobra = cat === "pago_factura" && elegidas.length > 0 && elegidas.every((f) => aCentavos(montos[f.id]) === centavos(f.saldo)) ? Math.max(0, total - aplicado) : 0`. La casilla `dejar_a_favor` guarda la `huella` con la que se marcó y vale solo mientras sea la misma. Con ella marcada, el texto «faltan $50.00» cambia a «$50.00 a favor». Cambiar de proveedor borra la orden. El texto de Deshacer agrega «También quita el saldo aplicado a: F-22.» cuando `liberadas` no está vacío.

- [ ] **Step 4: Verlas pasar.** Mismo comando del Step 2, más `lib/banca/conciliacion.test.ts tests/bancaLista.cjs tests/bancaCuentas.cjs` y `npm run typecheck`. Expected: PASS y sin errores.
- [ ] **Step 5: Commit** — `feat(banca): anticipo a proveedor y pago de más desde el movimiento`

---

### Task 8: Documentación y verificación completa

**Files:**
- Create: `docs/pagos-saldo-favor.md`
- Modify: `docs/tecnica/cambios.md`, `docs/tecnica/datos-permisos.md`, `docs/banca-conciliacion.md`

- [ ] **Step 1: `docs/pagos-saldo-favor.md`**, en español sencillo: cómo registrar un anticipo, un pago de más y un saldo reconocido; cómo aplicarlo y quitarlo; qué pasa en P&L, Flujo, retenciones y complementos; qué no hace (devoluciones, efectivo, detectar notas de crédito tardías); y la activación: migración, prueba SQL, «PRUEBAS OK», integrar. Incluye cómo corregir un pago capturado que en realidad fue un saldo reconocido: anular, registrar el saldo y aplicarlo a la misma factura. Sin nombres ni importes reales.
- [ ] **Step 2: Documentos existentes.** `cambios.md`: entrada de esta entrega. `datos-permisos.md`: las dos tablas, la vista y las funciones, con quién lee y quién escribe. `banca-conciliacion.md`: categoría Anticipo y pago de más.
- [ ] **Step 3: Verificación completa.** Suite completa y tipos, `npm run build`, y `git diff origin/main --stat` para confirmar que solo cambian archivos de este plan. Expected: todo pasa; en Windows solo se admite la falla ya conocida de `tests/aperturasResponsables.test.mjs` por fin de línea.
- [ ] **Step 4: Commit** — `docs(pagos): guía del saldo a favor`

---

## Entrega

1. PR hacia `main` con la migración y la prueba SQL para Sebastián. No se integra sin su «PRUEBAS OK» y sin `Historial válido` y `Pruebas y tipos` en verde.
2. Antes de integrar: respuesta del contador sobre el mes de las retenciones. Si corresponde el mes del pago, cambian `aplicacionDeSaldo`, su prueba y la lectura de la fecha del pago en `cargarRetenciones`.
3. En la vista previa, con autorización: lista de pagos, registrar y anular un anticipo de prueba, y pantallas a 375 px.
4. Sigma se corrige después de publicar y solo con la confirmación de Sebastián.
