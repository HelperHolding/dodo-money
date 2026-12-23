# Pagos a prueba de errores — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que los financieros paguen desde la razón social y la cuenta correctas sin poder equivocarse, con una pantalla de Pagos simple (razón social → pestañas → un botón «Pagar» por proveedor → revisar → confirmar).

**Architecture:** Una migración agrega la cuenta de pago a `razones_sociales`, `rfc_pagador` a `pagos` y envuelve `registrar_pago_simple` con los candados (una razón social por pago, cuenta tomada del servidor, comprobante y referencia, doble registro). La UI de `/compras/pagos` se reorganiza en selector de razón social + pestañas + tarjetas por proveedor, y `/compras/pagos/nuevo` pasa a dos pasos en un mismo `<form>` (el paso 1 se oculta, no se desmonta, para no perder el archivo del comprobante).

**Tech Stack:** Next.js (App Router, server actions), Supabase Postgres (plpgsql), PGlite para pruebas SQL, `node --test` con `--experimental-strip-types`, pruebas de vista con `renderToStaticMarkup` (`tests/*.cjs`).

**Spec:** `docs/superpowers/specs/2026-12-11-pagos-a-prueba-de-errores-design.md`

## Global Constraints

- Repositorio: `C:\Users\sebcm\Downloads\dodo-control-efectivo\wt-akton`, rama `feat/pagos-a-prueba` (desde `origin/main`). Usar PowerShell (Bash no funciona). `gh` está en `C:\Program Files\GitHub CLI\gh.exe`.
- Todo cambio va por rama + PR a `main`; checks obligatorios «Historial válido» y «Pruebas y tipos». No integrar sin el «sí» explícito de Sebastián.
- La migración la corre Sebastián (migración + `supabase/pruebas/…sql`, que debe terminar en «PRUEBAS OK») **antes** de integrar el PR que la usa.
- No van datos bancarios en el repositorio: la migración deja `cuenta_banco`/`cuenta_terminacion` vacíos.
- Solo `admin` registra pagos (`exigir_admin_compras` en SQL, `clienteAdmin` en acciones).
- Archivos con CRLF: conservar los finales de línea existentes al editar.
- `npx tsc --noEmit` solo debe mostrar los errores conocidos de `fflate` y `pdfjs-dist`. `npm test` tiene 2 fallas locales conocidas (`matrizDodo`, `aperturasResponsables`); el resto debe pasar.
- Textos de la interfaz en español de México, sin tecnicismos («razón social», «cuenta», «comprobante»).
- El editor de razones sociales existente es `/compras/razones-sociales` (el spec dice «Parámetros»: es esa página).

## Review Focus

1. **Proveedor con facturas en las dos razones sociales**: el flujo de pago nunca debe mostrarlas juntas; desde la tarjeta de cada razón social se paga solo lo suyo (Task 5, prueba «filtra por razón social»).
2. **Razón social sin cuenta configurada**: transferencia/tarjeta bloqueadas con mensaje claro; efectivo e histórico siguen (Task 1 prueba SQL + Task 5 prueba de vista).
3. **Recargar o volver a abrir el formulario y enviar otra vez el mismo pago**: debe rechazarse aunque cambie `solicitud` (Task 1, «doble registro»).
4. **Volver del paso 2 al 1 y cambiar algo**: el comprobante elegido y los montos no se pierden; el resumen se recalcula (Task 5, prueba «volver conserva»).
5. **Montos con formato mexicano o ambiguo** (`1,000.50`, `$1,000`, `1.000,50`): los válidos se leen, el ambiguo da error en lugar de NaN (Task 3).

---

### Task 1: Migración de candados y cuenta por razón social

**Files:**
- Create: `supabase/migrations/20261211120000_pagos_razon_social.sql`
- Create: `supabase/pruebas/20261211120000_pagos_razon_social.sql`
- Create: `tests/pagosRazonSocial.test.mjs`
- Modify: `package.json` (agregar `tests/pagosRazonSocial.test.mjs` al final de la lista de `test`)

**Interfaces:**
- Produces: columnas `razones_sociales.cuenta_banco text`, `razones_sociales.cuenta_terminacion text` (4 dígitos), `pagos.rfc_pagador text`; RPC `editar_cuenta_razon_social(p_rfc text, p_banco text, p_terminacion text, p_motivo text) returns void`; `registrar_pago_simple(p_datos jsonb) returns uuid` (misma firma, ahora con candados; la versión anterior queda como `registrar_pago_simple_base`, sin permiso para `authenticated`).
- Mensajes exactos (los usa la UI y las pruebas):
  - `Un pago solo puede llevar facturas de una misma razón social.`
  - `Configura la cuenta de <razón social> en Razones sociales antes de pagar por transferencia o tarjeta.`
  - `Adjunta el comprobante de la transferencia o del cargo.`
  - `Escribe la referencia o clave de rastreo.`
  - `Esa referencia ya está en el pago del DD/MM/YYYY a este proveedor.`
  - `Ya registraste este pago hace N min. Revisa Pagos de este mes antes de repetirlo.`

- [ ] **Step 1: Escribir la prueba PGlite que falla**

`tests/pagosRazonSocial.test.mjs`:

```js
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^\uFEFF/,'');
const migracion=load('supabase/migrations/20261211120000_pagos_razon_social.sql');
const ADMIN='00000000-0000-0000-0000-0000000000a1';
const PROV='00000000-0000-0000-0000-0000000000b1';
const F_HELPER='00000000-0000-0000-0000-0000000000f1',F_HELPER2='00000000-0000-0000-0000-0000000000f2',F_SITRU='00000000-0000-0000-0000-0000000000f3';

// Lo mínimo de Supabase y de compras; registrar_pago_simple "base" solo crea el pago y sus aplicaciones.
async function base(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select '${ADMIN}'::uuid$$;
 create table perfiles(id uuid primary key);insert into perfiles values('${ADMIN}');
 create function public.exigir_admin_compras() returns void language sql as $$select$$;
 create table razones_sociales(rfc text primary key,razon_social text not null,principal boolean not null default false,activa boolean not null default true);
 create table razones_sociales_historial(id bigint generated always as identity primary key,rfc text not null references razones_sociales,datos jsonb not null,usuario_id uuid not null references perfiles(id),creado_en timestamptz not null default now());
 insert into razones_sociales values('HCM260306B93','HELPER COMERCIALIZADORA MASTER',true,true),('CMS230321FI8','COMERCIALIZADORA MASTER SITRU',false,true);
 create table facturas(id uuid primary key,rfc_receptor text not null);
 insert into facturas values('${F_HELPER}','HCM260306B93'),('${F_HELPER2}','HCM260306B93'),('${F_SITRU}','CMS230321FI8');
 create table pagos(id uuid primary key default gen_random_uuid(),proveedor_id uuid,fecha date,monto numeric,forma text,cuenta_origen text,referencia text,
  comprobante_ruta text,anulado_en timestamptz,solicitud_id uuid,solicitud_datos jsonb,creado_en timestamptz not null default now());
 create table pago_aplicaciones(id bigserial primary key,pago_id uuid references pagos(id),factura_id uuid references facturas(id),monto numeric);
 create function public.registrar_pago_simple(p_datos jsonb) returns uuid language plpgsql as $$declare v uuid;begin
  select id into v from public.pagos where solicitud_id=(p_datos->>'solicitud')::uuid;
  if found then return v;end if;
  insert into public.pagos(proveedor_id,fecha,monto,forma,cuenta_origen,referencia,comprobante_ruta,solicitud_id,solicitud_datos)
  values((p_datos->>'proveedor')::uuid,(p_datos->>'fecha')::date,(p_datos->>'monto')::numeric,p_datos->>'origen',p_datos->>'cuenta',p_datos->>'referencia',p_datos->>'comprobante',(p_datos->>'solicitud')::uuid,p_datos) returning id into v;
  insert into public.pago_aplicaciones(pago_id,factura_id,monto) select v,x.factura_id,x.monto from jsonb_to_recordset(p_datos->'aplicaciones') x(factura_id uuid,monto numeric);
  return v;end$$;
 -- Un pago anterior a la migración con facturas de una sola razón social y otro mezclado.
 insert into pagos(id,proveedor_id,fecha,monto,forma) values('00000000-0000-0000-0000-0000000000c1','${PROV}','2026-12-01',10,'transferencia'),('00000000-0000-0000-0000-0000000000c2','${PROV}','2026-12-01',20,'transferencia');
 insert into pago_aplicaciones(pago_id,factura_id,monto) values('00000000-0000-0000-0000-0000000000c1','${F_HELPER}',10),('00000000-0000-0000-0000-0000000000c2','${F_HELPER}',10),('00000000-0000-0000-0000-0000000000c2','${F_SITRU}',10);`);
 await db.exec(migracion);
 return db;
}
const datos=(extra={})=>({historico:'false',origen:'transferencia',solicitud:crypto.randomUUID(),proveedor:PROV,fecha:'2026-12-11',monto:'100',
 referencia:'SPEI 123456',comprobante:'pagos/c.pdf',cuenta:'lo que mande el navegador',aplicaciones:[{factura_id:F_HELPER,monto:100}],...extra});
const registrar=(db,d)=>db.query('select public.registrar_pago_simple($1::jsonb) id',[JSON.stringify(d)]);
const conCuenta=db=>db.query(`select public.editar_cuenta_razon_social('HCM260306B93','BBVA','1234','Cuenta de pagos a proveedores')`);

test('pagos existentes: rfc_pagador solo cuando todas sus facturas son de la misma razón social',async()=>{
 const db=await base();
 try{
  const {rows}=await db.query('select id,rfc_pagador from pagos order by id');
  assert.equal(rows[0].rfc_pagador,'HCM260306B93');assert.equal(rows[1].rfc_pagador,null);
 }finally{await db.close();}
});

test('un pago no mezcla razones sociales',async()=>{
 const db=await base();
 try{
  await conCuenta(db);
  await assert.rejects(registrar(db,datos({monto:'200',aplicaciones:[{factura_id:F_HELPER,monto:100},{factura_id:F_SITRU,monto:100}]})),/Un pago solo puede llevar facturas de una misma razón social/);
 }finally{await db.close();}
});

test('sin cuenta configurada no se paga por transferencia, pero sí en efectivo',async()=>{
 const db=await base();
 try{
  await assert.rejects(registrar(db,datos()),/Configura la cuenta de HELPER COMERCIALIZADORA MASTER en Razones sociales/);
  const {rows:[{id}]}=await registrar(db,datos({origen:'boveda_acumulado',referencia:'',comprobante:'pagos/t.jpg'}));
  assert.equal((await db.query('select rfc_pagador from pagos where id=$1',[id])).rows[0].rfc_pagador,'HCM260306B93');
 }finally{await db.close();}
});

test('la cuenta sale de la razón social, no del navegador, y queda el rfc_pagador',async()=>{
 const db=await base();
 try{
  await conCuenta(db);
  const {rows:[{id}]}=await registrar(db,datos());
  const p=(await db.query('select cuenta_origen,rfc_pagador from pagos where id=$1',[id])).rows[0];
  assert.equal(p.cuenta_origen,'BBVA ••1234');assert.equal(p.rfc_pagador,'HCM260306B93');
  const h=(await db.query(`select datos from razones_sociales_historial where rfc='HCM260306B93'`)).rows[0].datos;
  assert.equal(h.evento,'cuenta');assert.equal(h.despues.terminacion,'1234');
 }finally{await db.close();}
});

test('transferencia sin comprobante o sin referencia se rechaza',async()=>{
 const db=await base();
 try{
  await conCuenta(db);
  await assert.rejects(registrar(db,datos({comprobante:null})),/Adjunta el comprobante de la transferencia o del cargo/);
  await assert.rejects(registrar(db,datos({referencia:' '})),/Escribe la referencia o clave de rastreo/);
 }finally{await db.close();}
});

test('referencia repetida del mismo proveedor se rechaza',async()=>{
 const db=await base();
 try{
  await conCuenta(db);
  await registrar(db,datos());
  await assert.rejects(registrar(db,datos({aplicaciones:[{factura_id:F_HELPER2,monto:100}],referencia:'spei 123456 '})),/Esa referencia ya está en el pago del 11\/12\/2026 a este proveedor/);
 }finally{await db.close();}
});

test('doble registro: mismo pago con otra solicitud en 10 min se rechaza; la misma solicitud devuelve el mismo pago',async()=>{
 const db=await base();
 try{
  await conCuenta(db);
  const d=datos();
  const {rows:[{id}]}=await registrar(db,d);
  assert.equal((await registrar(db,d)).rows[0].id,id);
  await assert.rejects(registrar(db,datos({referencia:'SPEI 999999'})),/Ya registraste este pago hace 1 min/);
 }finally{await db.close();}
});

test('editar la cuenta exige 4 dígitos y motivo',async()=>{
 const db=await base();
 try{
  await assert.rejects(db.query(`select public.editar_cuenta_razon_social('HCM260306B93','BBVA','12345','Cuenta nueva')`),/últimos 4 dígitos/);
  await assert.rejects(db.query(`select public.editar_cuenta_razon_social('HCM260306B93','BBVA','1234','no')`),/motivo/);
 }finally{await db.close();}
});
```

- [ ] **Step 2: Correr la prueba y ver que falla**

Run: `node --test tests/pagosRazonSocial.test.mjs`
Expected: FAIL con `ENOENT` (no existe la migración).

- [ ] **Step 3: Escribir la migración**

`supabase/migrations/20261211120000_pagos_razon_social.sql`:

```sql
-- Pagos a prueba de errores: cada razón social paga desde su cuenta y un pago no mezcla razones sociales.
-- La cuenta (banco + últimos 4 dígitos) se captura en Compras → Razones sociales; aquí queda vacía.
-- registrar_pago_simple conserva su firma: la versión anterior pasa a registrar_pago_simple_base (solo la llama el envoltorio).
begin;
set local lock_timeout='5s';

alter table public.razones_sociales
 add column cuenta_banco text check (cuenta_banco is null or length(trim(cuenta_banco)) between 2 and 60),
 add column cuenta_terminacion text check (cuenta_terminacion is null or cuenta_terminacion ~ '^[0-9]{4}$');
alter table public.pagos add column rfc_pagador text references public.razones_sociales(rfc);
create index pagos_rfc_pagador on public.pagos(rfc_pagador);

-- Pagos anteriores: la razón social de sus facturas cuando todas coinciden. Los mezclados quedan en null (los lista la prueba).
update public.pagos p set rfc_pagador=x.rfc
from (select a.pago_id,min(f.rfc_receptor) rfc from public.pago_aplicaciones a join public.facturas f on f.id=a.factura_id
      group by a.pago_id having count(distinct f.rfc_receptor)=1) x
where x.pago_id=p.id and p.rfc_pagador is null and exists(select 1 from public.razones_sociales r where r.rfc=x.rfc);

create function public.editar_cuenta_razon_social(p_rfc text,p_banco text,p_terminacion text,p_motivo text) returns void
language plpgsql security definer set search_path='' as $$
declare receptor text:=upper(trim(p_rfc));e public.razones_sociales;
begin
 perform public.exigir_admin_compras();
 if coalesce(length(trim(p_banco)),0) not between 2 and 60 or coalesce(trim(p_terminacion),'') !~ '^[0-9]{4}$' then
  raise exception 'Escribe el banco y los últimos 4 dígitos de la cuenta.';
 end if;
 if coalesce(length(trim(p_motivo)),0) not between 5 and 500 then raise exception 'Escribe el motivo del cambio (mínimo 5 caracteres).';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('razon-social:'||receptor,0));
 select * into e from public.razones_sociales where rfc=receptor;
 if not found then raise exception 'La razón social % no está registrada.',receptor;end if;
 if not e.activa then raise exception 'La razón social está inactiva.';end if;
 update public.razones_sociales set cuenta_banco=trim(p_banco),cuenta_terminacion=trim(p_terminacion) where rfc=receptor;
 insert into public.razones_sociales_historial(rfc,datos,usuario_id)
 values(receptor,jsonb_build_object('evento','cuenta',
  'antes',jsonb_build_object('banco',e.cuenta_banco,'terminacion',e.cuenta_terminacion),
  'despues',jsonb_build_object('banco',trim(p_banco),'terminacion',trim(p_terminacion)),
  'motivo',trim(p_motivo)),auth.uid());
end $$;
revoke all on function public.editar_cuenta_razon_social(text,text,text,text) from public,anon;
grant execute on function public.editar_cuenta_razon_social(text,text,text,text) to authenticated;

alter function public.registrar_pago_simple(jsonb) rename to registrar_pago_simple_base;
revoke all on function public.registrar_pago_simple_base(jsonb) from public,anon,authenticated;

create function public.registrar_pago_simple(p_datos jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_normal boolean:=coalesce(p_datos->>'historico','false')='false' and p_datos->>'origen' in ('transferencia','tarjeta');
 v_solicitud uuid:=nullif(p_datos->>'solicitud','')::uuid;
 v_datos jsonb:=p_datos;v_n int;v_rfc text;v_ids uuid[];v_razon public.razones_sociales;v_fecha date;v_creado timestamptz;v_pago uuid;
begin
 perform public.exigir_admin_compras();
 if jsonb_typeof(p_datos->'aplicaciones') is distinct from 'array' or jsonb_array_length(p_datos->'aplicaciones')=0 then raise exception 'Elige el documento a pagar.';end if;
 select count(distinct f.rfc_receptor),min(f.rfc_receptor),array_agg(f.id order by f.id) into v_n,v_rfc,v_ids
 from jsonb_to_recordset(p_datos->'aplicaciones') x(factura_id uuid) join public.facturas f on f.id=x.factura_id;
 if v_n>1 then raise exception 'Un pago solo puede llevar facturas de una misma razón social.';end if;
 if v_normal then
  select * into v_razon from public.razones_sociales where rfc=v_rfc;
  if v_razon.cuenta_banco is null or v_razon.cuenta_terminacion is null then
   raise exception 'Configura la cuenta de % en Razones sociales antes de pagar por transferencia o tarjeta.',coalesce(v_razon.razon_social,v_rfc);
  end if;
  v_datos:=jsonb_set(v_datos,'{cuenta}',to_jsonb(v_razon.cuenta_banco||' ••'||v_razon.cuenta_terminacion));
  if nullif(trim(coalesce(p_datos->>'comprobante','')),'') is null then raise exception 'Adjunta el comprobante de la transferencia o del cargo.';end if;
  if length(trim(coalesce(p_datos->>'referencia',''))) not between 3 and 200 then raise exception 'Escribe la referencia o clave de rastreo.';end if;
  select p.fecha into v_fecha from public.pagos p
  where p.proveedor_id=(p_datos->>'proveedor')::uuid and p.anulado_en is null and p.solicitud_id is distinct from v_solicitud
    and lower(trim(p.referencia))=lower(trim(p_datos->>'referencia')) limit 1;
  if found then raise exception 'Esa referencia ya está en el pago del % a este proveedor.',to_char(v_fecha,'DD/MM/YYYY');end if;
 end if;
 select p.creado_en into v_creado from public.pagos p
 where p.proveedor_id=(p_datos->>'proveedor')::uuid and p.anulado_en is null and p.solicitud_id is distinct from v_solicitud
   and p.fecha=(p_datos->>'fecha')::date and p.monto=(p_datos->>'monto')::numeric and p.creado_en>now()-interval '10 minutes'
   and (select array_agg(a.factura_id order by a.factura_id) from public.pago_aplicaciones a where a.pago_id=p.id)=v_ids
 limit 1;
 if found then
  raise exception 'Ya registraste este pago hace % min. Revisa Pagos de este mes antes de repetirlo.',greatest(1,ceil(extract(epoch from now()-v_creado)/60))::int;
 end if;
 v_pago:=public.registrar_pago_simple_base(v_datos);
 update public.pagos set rfc_pagador=v_rfc where id=v_pago and rfc_pagador is null;
 return v_pago;
end $$;
revoke all on function public.registrar_pago_simple(jsonb) from public,anon;
grant execute on function public.registrar_pago_simple(jsonb) to authenticated;

commit;
```

- [ ] **Step 4: Correr la prueba y ver que pasa**

Run: `node --test tests/pagosRazonSocial.test.mjs`
Expected: 8 pruebas PASS. Si «doble registro» falla por `hace 0 min`, revisar `greatest(1, …)`.

- [ ] **Step 5: Escribir la prueba SQL para producción (no deja datos)**

`supabase/pruebas/20261211120000_pagos_razon_social.sql`:

```sql
-- Prueba de 20261211120000_pagos_razon_social con datos reales. Todo se revierte: termina en «PRUEBAS OK».
do $$
declare a uuid; f1 uuid; f2 uuid; p uuid; mezclados int; sin_cuenta text;
begin
 select id into a from public.perfiles where activo and rol='admin' order by nombre limit 1;
 if a is null then raise exception 'FALTAN DATOS: un admin activo.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);

 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='razones_sociales' and column_name='cuenta_terminacion') then raise exception 'FALLÓ: falta razones_sociales.cuenta_terminacion';end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='pagos' and column_name='rfc_pagador') then raise exception 'FALLÓ: falta pagos.rfc_pagador';end if;
 if has_function_privilege('authenticated','public.registrar_pago_simple_base(jsonb)','execute') then raise exception 'FALLÓ: la versión base sigue abierta a authenticated';end if;

 -- Dos facturas abiertas de razones sociales distintas: el pago mixto se rechaza antes de crear nada.
 select f.id,f.proveedor_id into f1,p from public.facturas_saldo f where f.saldo>0 and f.tipo='ingreso' order by f.vence_el limit 1;
 select f.id into f2 from public.facturas_saldo f where f.saldo>0 and f.tipo='ingreso' and f.rfc_receptor<>(select rfc_receptor from public.facturas where id=f1) limit 1;
 if f1 is not null and f2 is not null then
  begin
   perform public.registrar_pago_simple(jsonb_build_object('historico','false','origen','transferencia','solicitud',gen_random_uuid(),'proveedor',p,
    'fecha',public.hoy_mx(),'monto',2,'referencia','PRUEBA','comprobante','pagos/prueba.pdf',
    'aplicaciones',jsonb_build_array(jsonb_build_object('factura_id',f1,'monto',1),jsonb_build_object('factura_id',f2,'monto',1))));
   raise exception 'FALLÓ: se aceptó un pago con dos razones sociales';
  exception when others then
   if sqlerrm not like 'Un pago solo puede llevar facturas de una misma razón social%' then raise exception 'FALLÓ: mensaje inesperado en pago mixto: %',sqlerrm;end if;
  end;
 end if;

 -- Sin cuenta capturada (recién migrado) la transferencia se rechaza con el nombre de la razón social.
 select r.razon_social into sin_cuenta from public.razones_sociales r join public.facturas f on f.rfc_receptor=r.rfc where f.id=f1 and r.cuenta_terminacion is null;
 if sin_cuenta is not null then
  begin
   perform public.registrar_pago_simple(jsonb_build_object('historico','false','origen','transferencia','solicitud',gen_random_uuid(),'proveedor',p,
    'fecha',public.hoy_mx(),'monto',1,'referencia','PRUEBA','comprobante','pagos/prueba.pdf','aplicaciones',jsonb_build_array(jsonb_build_object('factura_id',f1,'monto',1))));
   raise exception 'FALLÓ: se aceptó una transferencia sin cuenta configurada';
  exception when others then
   if sqlerrm not like 'Configura la cuenta de %' then raise exception 'FALLÓ: mensaje inesperado sin cuenta: %',sqlerrm;end if;
  end;
 end if;

 select count(*) into mezclados from public.pagos where rfc_pagador is null and anulado_en is null;
 raise exception 'PRUEBAS OK — pago mixto rechazado · sin cuenta se rechaza · % pagos activos sin razón social (mezclados o sin facturas) para revisar',mezclados;
end $$;
```

- [ ] **Step 6: Agregar la prueba a `package.json` y correr la suite**

En `package.json`, al final del string de `"test"`, antes de la comilla de cierre, agregar ` tests/pagosRazonSocial.test.mjs`.

Run: `npm test`
Expected: solo las 2 fallas locales conocidas.

- [ ] **Step 7: Commit**

```powershell
git add supabase/migrations/20261211120000_pagos_razon_social.sql supabase/pruebas/20261211120000_pagos_razon_social.sql tests/pagosRazonSocial.test.mjs package.json
git commit -m "Pagos: un pago por razón social, cuenta tomada de la razón social y candados de doble registro" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Capturar la cuenta en Razones sociales

**Files:**
- Modify: `lib/compras/razonesSociales.ts`
- Modify: `app/compras/razones-sociales/acciones.ts`
- Modify: `app/compras/razones-sociales/page.tsx`
- Modify: `lib/compras/pagos.ts` (agregar `textoCuenta`)
- Test: `lib/compras/pagos.test.ts`

**Interfaces:**
- Consumes: RPC `editar_cuenta_razon_social` (Task 1).
- Produces: `RazonSocial` gana `cuenta_banco: string | null; cuenta_terminacion: string | null`. `textoCuenta(r: { cuenta_banco: string | null; cuenta_terminacion: string | null }): string | null` → `"BBVA ••1234"` o `null`. Acción `editarCuentaRazon(fd: FormData)`.

- [ ] **Step 1: Prueba que falla** — agregar al final de `lib/compras/pagos.test.ts`:

```ts
import { textoCuenta } from "./pagos.ts";

test("textoCuenta: banco y terminación, o null si falta algo", () => {
  assert.equal(textoCuenta({ cuenta_banco: "BBVA", cuenta_terminacion: "1234" }), "BBVA ••1234");
  assert.equal(textoCuenta({ cuenta_banco: "BBVA", cuenta_terminacion: null }), null);
  assert.equal(textoCuenta({ cuenta_banco: null, cuenta_terminacion: "1234" }), null);
});
```

(Si el archivo ya importa de `./pagos.ts` en una sola línea, agregar `textoCuenta` a esa importación en lugar de una segunda.)

- [ ] **Step 2: Correr y ver que falla**

Run: `node --experimental-strip-types --test lib/compras/pagos.test.ts`
Expected: FAIL `textoCuenta is not a function`.

- [ ] **Step 3: Implementar**

En `lib/compras/pagos.ts`, al final:

```ts
/** Cuenta desde la que paga una razón social, como se muestra y se guarda en el pago: «BBVA ••1234». */
export function textoCuenta(r: { cuenta_banco: string | null; cuenta_terminacion: string | null }): string | null {
  return r.cuenta_banco && r.cuenta_terminacion ? `${r.cuenta_banco} ••${r.cuenta_terminacion}` : null;
}
```

En `lib/compras/razonesSociales.ts`, el tipo y el select:

```ts
export type RazonSocial={rfc:string;razon_social:string;principal:boolean;activa:boolean;cuenta_banco:string|null;cuenta_terminacion:string|null;razon_social_sucursales:{sucursal_id:string;sucursales:{nombre:string}|null}[]};
```
y en `.select(...)`: `'rfc,razon_social,principal,activa,cuenta_banco,cuenta_terminacion,razon_social_sucursales(sucursal_id,sucursales(nombre))'`.

En `app/compras/razones-sociales/acciones.ts`, al final:

```ts
/** Banco y últimos 4 dígitos de la cuenta desde la que paga la razón social; queda en su historial con el motivo. */
export async function editarCuentaRazon(fd:FormData){
 const ruta='/compras/razones-sociales',db=await clienteAdmin(ruta);
 const {error}=await db.rpc('editar_cuenta_razon_social',{p_rfc:String(fd.get('rfc')??''),p_banco:String(fd.get('banco')??''),p_terminacion:String(fd.get('terminacion')??''),p_motivo:String(fd.get('motivo')??'')});
 if(error)volver(ruta,'error',error.message.includes('editar_cuenta_razon_social')?'Falta correr la migración 20261211120000_pagos_razon_social en Supabase.':error.message);
 revalidatePath('/compras','layout');volver(ruta,'ok','Cuenta de pagos actualizada.');
}
```

En `app/compras/razones-sociales/page.tsx`:
- Importar `editarCuentaRazon` junto a las otras acciones y `textoCuenta` de `@/lib/compras/pagos`.
- En el `<dl className="tarjeta-datos">` de cada tarjeta, después de Sucursales: `<dt>Cuenta de pagos</dt><dd>{textoCuenta(e)??'Sin configurar · no se puede pagar por transferencia'}</dd>`.
- Después del `<details>` de «Editar sucursales», para razones activas (incluida la principal):

```tsx
{edita&&e.activa&&<details><summary>{textoCuenta(e)?'Cambiar cuenta de pagos':'Configurar cuenta de pagos'}</summary><form action={editarCuentaRazon} className="formulario"><input type="hidden" name="rfc" value={e.rfc}/>
 <label className="campo">Banco<input name="banco" required minLength={2} maxLength={60} defaultValue={e.cuenta_banco??''} placeholder="BBVA"/></label>
 <label className="campo">Últimos 4 dígitos de la cuenta<input name="terminacion" required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} defaultValue={e.cuenta_terminacion??''}/></label>
 <small>Solo los últimos 4 dígitos: no escribas la cuenta completa ni la CLABE.</small>
 <label className="campo">Motivo del cambio<textarea name="motivo" required minLength={5} maxLength={500}/></label>
 <BotonEnviar>Guardar cuenta</BotonEnviar></form></details>}
```

- [ ] **Step 4: Correr pruebas y tipos**

Run: `node --experimental-strip-types --test lib/compras/pagos.test.ts` → PASS.
Run: `npx tsc --noEmit` → solo los errores conocidos.

- [ ] **Step 5: Commit**

```powershell
git add lib/compras/pagos.ts lib/compras/pagos.test.ts lib/compras/razonesSociales.ts app/compras/razones-sociales/acciones.ts app/compras/razones-sociales/page.tsx
git commit -m "Razones sociales: capturar banco y últimos 4 dígitos de la cuenta de pagos" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Montos, pestañas y aplicaciones sin teclear el total

**Files:**
- Modify: `lib/compras/pagos.ts`
- Test: `lib/compras/pagos.test.ts`

**Interfaces:**
- Produces:
  - `leerMonto(texto: string): number | null`
  - `type Pestana = "hoy" | "vencido" | "proximos"`; `pestanaDe(f: PorPagar, hoy: string): Pestana`
  - `formaInicial(habitual: FormaPago | null | undefined): "transferencia" | "tarjeta" | "boveda_acumulado"`
  - `aplicacionesMarcadas(facturas: readonly { id: string; saldo: number }[], marcadas: ReadonlySet<string>, otraCantidad: Readonly<Record<string, string>>): { aplicaciones: { factura_id: string; monto: number }[]; total: number; error: string | null }`

- [ ] **Step 1: Pruebas que fallan** — agregar a `lib/compras/pagos.test.ts` (sumar los nombres a la importación de `./pagos.ts`):

```ts
test("leerMonto: formatos mexicanos válidos y ambiguos", () => {
  assert.equal(leerMonto("1,000.50"), 1000.5);
  assert.equal(leerMonto("$1,000.50"), 1000.5);
  assert.equal(leerMonto(" 1000.5 "), 1000.5);
  assert.equal(leerMonto("250"), 250);
  assert.equal(leerMonto("1.000,50"), null);
  assert.equal(leerMonto("12,34"), null);
  assert.equal(leerMonto("1.234"), null);
  assert.equal(leerMonto(""), null);
  assert.equal(leerMonto("abc"), null);
});

test("pestanaDe: cada factura vive en una sola pestaña", () => {
  const f = (vence_el: string, pago_programado_el: string | null) => ({ id: "x", saldo: 1, estado: "por_pagar" as const, vence_el, pago_programado_el });
  const hoy = "2026-12-11";
  assert.equal(pestanaDe(f("2026-12-20", "2026-12-11"), hoy), "hoy");
  assert.equal(pestanaDe(f("2026-12-01", "2026-12-11"), hoy), "hoy"); // vencida pero programada hoy: se paga hoy
  assert.equal(pestanaDe(f("2026-12-01", null), hoy), "vencido");
  assert.equal(pestanaDe(f("2026-12-20", "2026-12-05"), hoy), "vencido"); // su día programado ya pasó
  assert.equal(pestanaDe(f("2026-12-20", null), hoy), "proximos");
  assert.equal(pestanaDe(f("2026-12-01", "2026-12-18"), hoy), "vencido"); // vencida, aunque se reprogramó
});

test("formaInicial: la habitual del proveedor", () => {
  assert.equal(formaInicial("tarjeta"), "tarjeta");
  assert.equal(formaInicial("efectivo"), "boveda_acumulado");
  assert.equal(formaInicial("cheque"), "transferencia");
  assert.equal(formaInicial(null), "transferencia");
});

test("aplicacionesMarcadas: saldo completo por defecto y otra cantidad validada", () => {
  const fs = [{ id: "a", saldo: 1000 }, { id: "b", saldo: 250.5 }];
  assert.deepEqual(aplicacionesMarcadas(fs, new Set(["a", "b"]), {}), {
    aplicaciones: [{ factura_id: "a", monto: 1000 }, { factura_id: "b", monto: 250.5 }], total: 1250.5, error: null,
  });
  assert.deepEqual(aplicacionesMarcadas(fs, new Set(["a"]), { a: "400" }).total, 400);
  assert.match(aplicacionesMarcadas(fs, new Set(["a"]), { a: "1,500" }).error ?? "", /no puede pasar de su saldo/);
  assert.match(aplicacionesMarcadas(fs, new Set(["a"]), { a: "1.000,50" }).error ?? "", /Escribe la cantidad/);
  assert.match(aplicacionesMarcadas(fs, new Set(), {}).error ?? "", /Marca al menos una factura/);
  // Otra cantidad de una factura desmarcada no cuenta.
  assert.equal(aplicacionesMarcadas(fs, new Set(["b"]), { a: "10" }).total, 250.5);
});
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `node --experimental-strip-types --test lib/compras/pagos.test.ts`
Expected: FAIL `leerMonto is not a function`.

- [ ] **Step 3: Implementar** — al final de `lib/compras/pagos.ts` (agregar `import type { FormaPago } from "./proveedores";` arriba):

```ts
/** Monto escrito a mano: «1,000.50», «$1,000.50», «1000.5». Null si está vacío o es ambiguo («1.000,50», «12,34»). */
export function leerMonto(texto: string): number | null {
  const t = String(texto ?? "").replace(/[$\s]/g, "");
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(t)) return null;
  if (/^\d+\.\d{3}$/.test(t)) return null;
  return Math.round(Number(t.replace(/,/g, "")) * 100) / 100;
}

export type Pestana = "hoy" | "vencido" | "proximos";

/** Hoy: su día de pago es hoy (aunque esté vencida). Vencido: ya venció o su día de pago pasó. Próximos: el resto. */
export function pestanaDe(f: PorPagar, hoy: string): Pestana {
  const dia = fechaDePago(f);
  if (dia === hoy) return "hoy";
  if (dia < hoy || f.vence_el < hoy) return "vencido";
  return "proximos";
}

/** Origen propuesto al abrir el pago: la forma habitual del proveedor (efectivo = bóveda; cheque y sin dato = transferencia). */
export function formaInicial(habitual: FormaPago | null | undefined): "transferencia" | "tarjeta" | "boveda_acumulado" {
  return habitual === "tarjeta" ? "tarjeta" : habitual === "efectivo" ? "boveda_acumulado" : "transferencia";
}

/** Lo que se aplica a cada factura marcada: su saldo, o la otra cantidad escrita. El total nunca se teclea. */
export function aplicacionesMarcadas(
  facturas: readonly { id: string; saldo: number }[], marcadas: ReadonlySet<string>, otraCantidad: Readonly<Record<string, string>>,
): { aplicaciones: { factura_id: string; monto: number }[]; total: number; error: string | null } {
  const aplicaciones: { factura_id: string; monto: number }[] = [];
  let error: string | null = null;
  for (const f of facturas) {
    if (!marcadas.has(f.id)) continue;
    const escrito = otraCantidad[f.id];
    const monto = escrito === undefined ? Number(f.saldo) : leerMonto(escrito);
    if (monto === null || monto <= 0) { error ??= "Escribe la cantidad a pagar con números, por ejemplo 1,250.50."; continue; }
    if (centavos(monto) > centavos(f.saldo)) { error ??= `Lo aplicado a una factura no puede pasar de su saldo (${pesosTexto(centavos(f.saldo))}).`; continue; }
    aplicaciones.push({ factura_id: f.id, monto });
  }
  if (!marcadas.size) error = "Marca al menos una factura.";
  return { aplicaciones, total: aplicaciones.reduce((s, a) => s + centavos(a.monto), 0) / 100, error };
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `node --experimental-strip-types --test lib/compras/pagos.test.ts`
Expected: PASS (todas, incluidas las anteriores).

- [ ] **Step 5: Commit**

```powershell
git add lib/compras/pagos.ts lib/compras/pagos.test.ts
git commit -m "Pagos: leer montos mexicanos, pestaña única por factura y aplicaciones sin teclear el total" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Pantalla principal por razón social y pestañas

**Files:**
- Create: `app/compras/pagos/SelectorRazon.tsx`
- Create: `app/compras/pagos/TarjetaProveedor.tsx`
- Create: `app/compras/pagos/MenuMas.tsx`
- Modify: `app/compras/pagos/page.tsx`
- Modify: `app/globals.css` (estilos de `.pagos-razon-selector`, `.pagos-cuenta`, `.menu-mas`; buscar dónde están `.pagos-proveedor` y agregar junto)
- Test: `tests/pagosBandeja.cjs` (nuevo) y `package.json`

**Interfaces:**
- Consumes: `pestanaDe`, `textoCuenta` (Tasks 2–3), `RazonSocial` con cuenta (Task 2), `agruparPorProveedor` y `GrupoProveedor<T>` de `lib/compras/agruparProveedor.ts`.
- Produces:
  - `SelectorRazon({ razones, actual, saldos, query }: { razones: { rfc: string; razon_social: string; cuenta: string | null }[]; actual: string; saldos: Map<string, number>; query: Record<string, string | undefined> })`
  - `TarjetaProveedor({ grupo, empresa, hoy, edita }: { grupo: GrupoProveedor<FilaPago>; empresa: string; hoy: string; edita: boolean })` con `type FilaPago = { id: string; nombre: string; vence_el: string; pago_programado_el: string | null; formaPrevista?: string; saldo: number; vencida: boolean; abonada: boolean; faltaComplemento: boolean; monedaOriginal: string | null; sucursal: string; documentos: { href: string; texto: string }[] }`
  - `MenuMas({ edita, query }: { edita: boolean; query: string })`
  - Parámetro de URL `pestana`: `hoy` (por defecto) | `vencido` | `proximos` | `pagado` | `calendario` | `complementos`.

- [ ] **Step 1: Prueba de vista que falla** — `tests/pagosBandeja.cjs`:

```js
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
function cargar(archivo){
 const codigo=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,mod={exports:{}};
 const req=id=>{if(id==='next/link')return {default:p=>React.createElement('a',{href:p.href,className:p.className,'aria-current':p['aria-current']},p.children)};if(id.startsWith('@/')||id.startsWith('.')){let destino=id.startsWith('@/')?path.resolve(id.slice(2)):path.resolve(path.dirname(archivo),id);if(!path.extname(destino))destino+=fs.existsSync(destino+'.tsx')?'.tsx':'.ts';return cargar(destino)}return require(id)};
 new Function('require','module','exports',codigo)(req,mod,mod.exports);return mod.exports;
}
const {SelectorRazon}=cargar('app/compras/pagos/SelectorRazon.tsx');
const {TarjetaProveedor}=cargar('app/compras/pagos/TarjetaProveedor.tsx');
const {MenuMas}=cargar('app/compras/pagos/MenuMas.tsx');
const razones=[{rfc:'HCM260306B93',razon_social:'HELPER COMERCIALIZADORA MASTER',cuenta:'BBVA ••1234'},{rfc:'CMS230321FI8',razon_social:'COMERCIALIZADORA MASTER SITRU',cuenta:null}];

test('bandeja: la razón social elegida y su cuenta quedan a la vista',()=>{
 const html=renderToStaticMarkup(React.createElement(SelectorRazon,{razones,actual:'HCM260306B93',saldos:new Map([['HCM260306B93',37069.86]]),query:{pestana:'hoy'}}));
 assert.match(html,/Pagas desde <strong>HELPER COMERCIALIZADORA MASTER<\/strong> · BBVA ••1234/);
 assert.match(html,/href="\?pestana=hoy&amp;empresa=CMS230321FI8"/);
 assert.match(html,/aria-current="true"[^>]*>[\s\S]*HELPER/);
});

test('bandeja: sin cuenta configurada se avisa y se liga a Razones sociales',()=>{
 const html=renderToStaticMarkup(React.createElement(SelectorRazon,{razones,actual:'CMS230321FI8',saldos:new Map(),query:{}}));
 assert.match(html,/no tiene cuenta de pagos/);assert.match(html,/href="\/compras\/razones-sociales"/);
});

test('bandeja: una tarjeta por proveedor con un solo botón Pagar',()=>{
 const fila={id:'f1',nombre:'AA1686468',vence_el:'2026-12-20',pago_programado_el:'2026-12-11',formaPrevista:'Transferencia',saldo:2488.23,vencida:false,abonada:false,faltaComplemento:false,monedaOriginal:null,sucursal:'Zapopan-1 La Calma',documentos:[{href:'/compras/facturas/f1/archivo?tipo=pdf',texto:'PDF'}]};
 const grupo={clave:'p1',proveedor:'ABARROTES RAUL',facturas:[fila,{...fila,id:'f2',nombre:'AA2'}],total:4976.46,primeraFecha:'2026-12-11'};
 const html=renderToStaticMarkup(React.createElement(TarjetaProveedor,{grupo,empresa:'HCM260306B93',hoy:'2026-12-11',edita:true}));
 assert.equal((html.match(/>Pagar</g)??[]).length,1);
 assert.match(html,/href="\/compras\/pagos\/nuevo\?proveedor=p1&amp;empresa=HCM260306B93"/);
 assert.match(html,/2 facturas/);assert.match(html,/\$4,976\.46/);assert.match(html,/Zapopan-1 La Calma/);
});

test('bandeja: corporativo no ve el botón Pagar',()=>{
 const grupo={clave:'p1',proveedor:'X',facturas:[],total:0,primeraFecha:'2026-12-11'};
 assert.ok(!renderToStaticMarkup(React.createElement(TarjetaProveedor,{grupo,empresa:'HCM260306B93',hoy:'2026-12-11',edita:false})).includes('>Pagar<'));
});

test('bandeja: lo menos frecuente vive en el menú Más',()=>{
 const html=renderToStaticMarkup(React.createElement(MenuMas,{edita:true,query:'empresa=HCM260306B93'}));
 for(const t of ['Registrar otro pago','Programar pagos','Compromisos fijos','Reservas de bóveda','Calendario y Excel','Complementos de pago'])assert.match(html,new RegExp(t));
 assert.match(html,/href="\?empresa=HCM260306B93&amp;pestana=calendario"/);
});
```

En `package.json` agregar ` tests/pagosBandeja.cjs` al final de `"test"`.

- [ ] **Step 2: Correr y ver que falla**

Run: `node --test tests/pagosBandeja.cjs`
Expected: FAIL `ENOENT … SelectorRazon.tsx`.

- [ ] **Step 3: Crear los componentes**

`app/compras/pagos/SelectorRazon.tsx`:

```tsx
import Link from "next/link";
import { pesos } from "@/lib/formato";

const enlace = (query: Record<string, string | undefined>, rfc: string) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v && k !== "empresa") p.set(k, v);
  p.set("empresa", rfc);
  return `?${p.toString()}`;
};

/** Primero se elige desde qué razón social se paga; toda la página (y el pago) queda amarrada a ella y a su cuenta. */
export function SelectorRazon({ razones, actual, saldos, query }: {
  razones: { rfc: string; razon_social: string; cuenta: string | null }[]; actual: string; saldos: Map<string, number>; query: Record<string, string | undefined>;
}) {
  const elegida = razones.find((r) => r.rfc === actual);
  return (
    <section className="seccion pagos-razon-selector" aria-label="Razón social que paga">
      <nav className="segmentos" aria-label="Pagar desde">
        {razones.map((r) => (
          <Link key={r.rfc} href={enlace(query, r.rfc)} aria-current={r.rfc === actual ? "true" : undefined} scroll={false}>
            {r.razon_social}{saldos.has(r.rfc) && <small> · {pesos(saldos.get(r.rfc) ?? 0)}</small>}
          </Link>
        ))}
      </nav>
      {elegida && (elegida.cuenta
        ? <p className="pagos-cuenta">Pagas desde <strong>{elegida.razon_social}</strong> · {elegida.cuenta}</p>
        : <p className="pagos-cuenta aviso aviso-error">{elegida.razon_social} no tiene cuenta de pagos. Captúrala en <Link href="/compras/razones-sociales">Razones sociales</Link> para pagar por transferencia o tarjeta.</p>)}
    </section>
  );
}
```

`app/compras/pagos/TarjetaProveedor.tsx`:

```tsx
import Link from "next/link";
import { fechaTexto, pesos } from "@/lib/formato";
import type { GrupoProveedor } from "@/lib/compras/agruparProveedor";

export type FilaPago = {
  id: string; nombre: string; vence_el: string; pago_programado_el: string | null; formaPrevista?: string; saldo: number;
  vencida: boolean; abonada: boolean; faltaComplemento: boolean; monedaOriginal: string | null; sucursal: string;
  documentos: { href: string; texto: string }[];
};

/** Un proveedor, sus facturas de esta razón social y un solo botón: Pagar. */
export function TarjetaProveedor({ grupo, empresa, edita }: { grupo: GrupoProveedor<FilaPago>; empresa: string; hoy: string; edita: boolean }) {
  return (
    <section className="pagos-proveedor" aria-label={`Facturas de ${grupo.proveedor}`}>
      <header className="pagos-proveedor-encabezado">
        <h3>{grupo.proveedor}</h3>
        <span>{grupo.facturas.length} {grupo.facturas.length === 1 ? "factura" : "facturas"}</span>
        <strong>{pesos(grupo.total)}</strong>
        {edita && <Link className="boton boton-compacto" href={`/compras/pagos/nuevo?proveedor=${grupo.clave}&empresa=${empresa}`}>Pagar</Link>}
      </header>
      <ul className="pagos-renglones">
        {grupo.facturas.map((f) => (
          <li key={f.id} className="pagos-renglon" data-alerta={f.vencida ? "si" : undefined}>
            <Link className="pagos-renglon-folio" href={`/compras/facturas/${f.id}`}>{f.nombre}</Link>
            <span className="pagos-renglon-fechas">
              {f.sucursal} · vence {fechaTexto(f.vence_el)}
              {f.pago_programado_el && <> · programada {fechaTexto(f.pago_programado_el)}{f.formaPrevista ? ` · ${f.formaPrevista}` : ""}</>}
            </span>
            <span className="pagos-renglon-estados">
              {f.vencida && <span className="insignia" data-tono="peligro">Vencida</span>}
              {f.abonada && <span className="insignia" data-tono="info">Abonada</span>}
              {f.faltaComplemento && <span className="insignia" data-tono="aviso">Falta complemento</span>}
              {f.monedaOriginal && <span className="insignia" data-tono="info">{f.monedaOriginal}</span>}
              {f.documentos.map((d) => <a key={d.href} className="insignia" href={d.href} target="_blank" rel="noreferrer">{d.texto}</a>)}
            </span>
            <strong className="pagos-renglon-monto">{pesos(f.saldo)}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}
```

`app/compras/pagos/MenuMas.tsx`:

```tsx
import Link from "next/link";

/** Lo que no es el día a día: a un clic, fuera de la vista principal. `query` conserva la razón social y filtros. */
export function MenuMas({ edita, query }: { edita: boolean; query: string }) {
  const vista = (p: string) => `?${query ? `${query}&` : ""}pestana=${p}`;
  return (
    <details className="menu-mas">
      <summary className="boton boton-secundario">Más</summary>
      <ul>
        {edita && <li><Link href="/compras/pagos/nuevo">Registrar otro pago</Link></li>}
        <li><Link href="/compras/pagos/programar">Programar pagos</Link></li>
        <li><Link href="/compras/pagos/compromisos">Compromisos fijos</Link></li>
        <li><Link href="/compras/pagos/reservas">Reservas de bóveda</Link></li>
        <li><Link href={vista("calendario")}>Calendario y Excel</Link></li>
        <li><Link href={vista("complementos")}>Complementos de pago</Link></li>
      </ul>
    </details>
  );
}
```

- [ ] **Step 4: Correr la prueba de vista**

Run: `node --test tests/pagosBandeja.cjs`
Expected: 5 PASS.

- [ ] **Step 5: Reorganizar `app/compras/pagos/page.tsx`**

Cambios (el bloque de carga de datos, líneas 43–133 de hoy, se conserva salvo lo indicado):

1. `searchParams` agrega `pestana?: string`. Leer: `const pestana = ["vencido","proximos","pagado","calendario","complementos"].includes(p.pestana ?? "") ? p.pestana! : "hoy";`
2. Razón social obligatoria: después de `const razones=await leerRazonesSociales(supabase);` (moverlo antes de `deEmpresa`):
   ```ts
   const activas = razones.filter((e) => e.activa);
   const empresa = activas.some((e) => e.rfc === empresaParam) ? empresaParam : (activas.find((e) => e.principal) ?? activas[0])?.rfc ?? "";
   ```
   donde `empresaParam` es el valor que hoy se llama `empresa` (renombrar la línea 42). `deEmpresa` deja de aceptar «sin filtro»: `const deEmpresa = (rfc: string | null | undefined) => (rfc ?? "").toUpperCase() === empresa;`
3. Saldos por razón social para el selector: `const saldos = new Map(porRazon(sinFiltroRazon).map((g) => [g.rfc, g.monto]));` (revisar en `lib/compras/subtotalRazon.ts` los nombres exactos de los campos que devuelve `subtotalesPorRazon` y usarlos).
4. Filas y pestañas, en lugar de `grupos`, `deHoy`, `porDia` para la vista principal:
   ```ts
   const porPestana = { hoy: [] as Factura[], vencido: [] as Factura[], proximos: [] as Factura[] };
   for (const f of visibles) porPestana[pestanaDe(f, hoy)].push(f);
   const fila = (f: Factura): FilaPago => ({ id: f.id, nombre: nombre(f), vence_el: f.vence_el, pago_programado_el: f.pago_programado_el,
     formaPrevista: f.pago_programado_forma ? NOMBRE_FORMA_PAGO[f.pago_programado_forma] : undefined, saldo: Number(f.saldo),
     vencida: vencida(f, hoy), abonada: f.estado === "parcial", faltaComplemento: f.falta_complemento, monedaOriginal: textoMonedaOriginal(f) || null,
     sucursal: [...(sucursalesDe.get(f.id) ?? new Set([f.sucursal_id ?? "oficina"]))].map((s) => s === "oficina" ? "Oficina" : nombreSucursal.get(s) ?? s).join(", "),
     documentos: [...comprobantesDe(f).map((c, i, t) => ({ href: c.href, texto: t.length > 1 ? `Comprobante ${i + 1}` : "Comprobante" })),
       { href: `/compras/facturas/${f.id}/pdf`, texto: "PDF" }, ...(f.xml_ruta ? [{ href: `/compras/facturas/${f.id}/archivo?tipo=xml`, texto: "XML" }] : [])] });
   const tarjetas = (fs: Factura[]) => agruparPorProveedor(fs.map((f) => ({ ...fila(f), proveedorId: f.proveedor_id, proveedor: proveedorDe(f), fechaPago: fechaDePago(f) })),
     { clave: (f) => f.proveedorId, nombre: (f) => f.proveedor, monto: (f) => f.saldo, fecha: (f) => f.fechaPago });
   ```
   Antes de escribir los `href` de PDF y XML, abrir `app/compras/pagos/TablaFacturasPago.tsx` y copiar exactamente las rutas que usa hoy para «PDF Dodo MX» y «XML».
5. Reemplazar todo el JSX de `return (…)` por:
   ```tsx
   <>
     <EncabezadoPagina titulo="Pagos" descripcion="Lo que hay que pagar a proveedores, por razón social." acciones={<MenuMas edita={edita} query={new URLSearchParams(Object.entries({ empresa, proveedor, sucursal }).filter(([, v]) => v) as [string, string][]).toString()} />} />
     <Aviso ok={ok} error={error ?? ((desde || hasta) && !rangoValido ? "El rango de fechas no es válido." : undefined)} />
     <SelectorRazon razones={activas.map((e) => ({ rfc: e.rfc, razon_social: e.razon_social, cuenta: textoCuenta(e) }))} actual={empresa} saldos={saldos} query={{ pestana, proveedor, sucursal }} />
     <div className="indicadores-marco"><section className="indicadores" aria-label="Resumen de pagos">
       {/* Los mismos cuatro indicadores de hoy; cada uno liga a su pestaña: ?empresa=…&pestana=vencido|hoy|proximos|pagado */}
     </section></div>
     <nav className="segmentos" aria-label="Qué pagar">
       {(["hoy", "vencido", "proximos"] as const).map((p) => (
         <Link key={p} href={`?${new URLSearchParams({ empresa, pestana: p, ...(proveedor ? { proveedor } : {}), ...(sucursal ? { sucursal } : {}) })}`} aria-current={pestana === p ? "true" : undefined} scroll={false}>
           {{ hoy: "Hoy", vencido: "Vencido", proximos: "Próximos" }[p]} · {porPestana[p].length}
         </Link>))}
     </nav>
     <form className="barra-filtros pagos-filtros" role="search">{/* mismos selects de proveedor y sucursal; hidden empresa y pestana; sin la casilla de complemento */}</form>
     {pestana === "hoy" || pestana === "vencido" || pestana === "proximos"
       ? (porPestana[pestana].length
           ? tarjetas(porPestana[pestana]).map((g) => <TarjetaProveedor key={g.clave} grupo={g} empresa={empresa} hoy={hoy} edita={edita} />)
           : <EstadoVacio icono="ok" titulo="Nada por pagar aquí" descripcion="No hay facturas en esta pestaña con estos filtros." />)
       : null}
     {pestana === "pagado" && <section className="seccion">{/* la lista de «Pagos de este mes» de hoy (líneas 259–273), sin Plegable */}</section>}
     {pestana === "calendario" && <>{/* el aviso de compromisos fijos, CalendarioPagos y la sección de Rango de Tesorería de hoy, tal cual */}</>}
     {pestana === "complementos" && <section className="seccion">{/* la lista sinComplemento con TarjetaProveedor y <FormComplementos /> si edita */}</section>}
   </>
   ```
   Los comentarios `{/* … */}` de este paso indican qué bloque del archivo actual se mueve ahí **sin cambios**; en el código final no quedan comentarios de relleno. Los indicadores conservan su marcado actual (líneas 186–201) y solo cambian su `href` a `?empresa=${empresa}&pestana=…`.
6. Quitar del archivo: `Plegable`, la sección «Pagar desde» con `SubtotalesRazon`, «Por pagar hoy» con `TablaFacturasPago` (la tabla se sigue usando dentro de `calendario` para el rango), el componente interno `Tarjetas`, y los imports que queden sin uso.

- [ ] **Step 6: Estilos** — en `app/globals.css`, junto a `.pagos-proveedor`:

```css
.pagos-razon-selector .segmentos a small{opacity:.75}
.pagos-cuenta{margin:.5rem 0 0;font-size:.95rem}
.menu-mas{position:relative}
.menu-mas>summary{list-style:none;cursor:pointer}
.menu-mas>ul{position:absolute;right:0;z-index:20;min-width:14rem;margin:.25rem 0 0;padding:.35rem;list-style:none;background:var(--superficie,#fff);border:1px solid var(--borde,#e5ddd3);border-radius:.6rem;box-shadow:0 6px 18px rgb(0 0 0/.08)}
.menu-mas>ul a{display:block;padding:.45rem .6rem;border-radius:.4rem}
.menu-mas>ul a:hover{background:var(--fondo-suave,#f6f1ea)}
```

(Usar las variables de color que ya existan en `globals.css`; los valores tras la coma son respaldo.)

- [ ] **Step 7: Tipos y pruebas**

Run: `npx tsc --noEmit` → solo errores conocidos.
Run: `npm test` → solo fallas conocidas (`tests/pagosVista.cjs` debe seguir pasando: `CalendarioPagos` y `TablaFacturasPago` no cambian).

- [ ] **Step 8: Commit**

```powershell
git add app/compras/pagos/SelectorRazon.tsx app/compras/pagos/TarjetaProveedor.tsx app/compras/pagos/MenuMas.tsx app/compras/pagos/page.tsx app/globals.css tests/pagosBandeja.cjs package.json
git commit -m "Pagos: bandeja por razón social con pestañas Hoy, Vencido y Próximos y un solo botón Pagar" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Pagar en dos pasos

**Files:**
- Modify: `app/compras/pagos/nuevo/page.tsx`
- Modify: `app/compras/pagos/nuevo/FormPago.tsx` (reescritura)
- Modify: `tests/pagoParcialVista.cjs` (ajustar a la nueva forma)

**Interfaces:**
- Consumes: `aplicacionesMarcadas`, `formaInicial`, `textoCuenta` (Tasks 2–3); `diaDePagoSugerido(vence, hoy, dias)` de `lib/compras/diasPago.ts`; `registrarPago` (Task 6 cambia su lectura, no su firma).
- Produces: `FormPago` con props `{ proveedorId: string; proveedorNombre: string; empresa: { rfc: string; nombre: string; cuenta: string | null }; facturas: FacturaParaPagar[]; forma: FormaPago; hoy: string; preseleccion: string | null; dias: number[]; reservas: ReservaPago[]; reservaInicial: string | null; solicitud: string; bovedas: …; ventas: … }`. Campos del formulario enviados: `proveedor_id`, `empresa`, `solicitud`, `historico`, `origen`, `fecha`, `monto` (oculto, calculado), `aplicar_<id>` (ocultos), `referencia`, `comprobante`, `motivo_fuera_de_dia`, `liquidar_resto`, y los de efectivo/histórico de hoy (`sucursal_boveda`, `turno_ventas`, `nota_boveda`, `sucursal_historica`, `confirmado`, `reserva`). Ya no se envía `cuenta_origen`.

- [ ] **Step 1: Pruebas de vista que fallan** — reemplazar el contenido de `tests/pagoParcialVista.cjs` a partir de la línea `const factura=…` por:

```js
const factura={id:'f1',nombre:'A-001',saldo:6000,neto:10000,pagado:4000,metodo_pago:'PPD',vence_el:'2026-11-20',pago_programado_el:null,estado:'parcial',bloqueada:null};
const otra={...factura,id:'f2',nombre:'A-002',saldo:1500,neto:1500,pagado:0,metodo_pago:'PUE',estado:'por_pagar'};
const empresa={rfc:'HCM260306B93',nombre:'HELPER COMERCIALIZADORA MASTER',cuenta:'BBVA ••1234'};
const props={proveedorId:'p1',proveedorNombre:'ABARROTES RAUL',empresa,facturas:[factura,otra],forma:'transferencia',hoy:'2026-11-06',dias:[5],reservas:[],reservaInicial:null,solicitud:'s1',bovedas:[],ventas:[],preseleccion:null};
const html=p=>renderToStaticMarkup(React.createElement(FormPago,{...props,...p}));

test('pagar: todas las facturas vienen marcadas por su saldo y el total no se teclea',()=>{
 const h=html();
 assert.match(h,/name="monto"[^>]*type="hidden"[^>]*value="7500"|type="hidden"[^>]*name="monto"[^>]*value="7500"/);
 assert.ok(!/id="monto"/.test(h));
 assert.match(h,/name="aplicar_f1"[^>]*value="6000"|value="6000"[^>]*name="aplicar_f1"/);
 assert.match(h,/Pagar otra cantidad/);
});
test('pagar: la cuenta sale de la razón social y no se escribe',()=>{
 const h=html();
 assert.match(h,/HELPER COMERCIALIZADORA MASTER · BBVA ••1234/);
 assert.ok(!h.includes('name="cuenta_origen"'));
 assert.match(h,/name="referencia"[^>]*required|required[^>]*name="referencia"/);
 assert.match(h,/name="comprobante"[^>]*required|required[^>]*name="comprobante"/);
});
test('pagar: sin cuenta configurada, transferencia no deja continuar',()=>{
 const h=html({empresa:{...empresa,cuenta:null}});
 assert.match(h,/no tiene cuenta de pagos/);
 assert.match(h,/<button[^>]*disabled[^>]*>Revisar y confirmar/);
});
test('pagar: el paso 2 existe oculto con el resumen completo',()=>{
 const h=html();
 assert.match(h,/<div[^>]*hidden[^>]*data-paso="confirmar"|data-paso="confirmar"[^>]*hidden/);
 assert.match(h,/Vas a pagar/);assert.match(h,/ABARROTES RAUL/);assert.match(h,/Confirmar pago/);
});
test('pagar: desde una factura, solo esa viene marcada',()=>{
 const h=html({preseleccion:'f2'});
 assert.match(h,/type="hidden"[^>]*name="monto"[^>]*value="1500"|name="monto"[^>]*type="hidden"[^>]*value="1500"/);
});
test('pagar: la forma habitual del proveedor se propone',()=>{
 assert.match(html({forma:'tarjeta'}),/<option value="tarjeta" selected/);
});
test('pagar: una reserva de bóveda prellena el abono y ofrece fecha para el resto',()=>{
 const reserva={id:'r1',factura_id:'f1',pendiente:2500,sucursal_id:'s1',sucursales:{nombre:'Zapopan'}};
 const h=html({preseleccion:'f1',reservas:[reserva],reservaInicial:'r1'});
 assert.match(h,/Abono · quedan \$3,500\.00 por pagar\./);
 assert.match(h,/name="liquidar_resto"/);
});
```

- [ ] **Step 2: Correr y ver que falla**

Run: `node --test tests/pagoParcialVista.cjs`
Expected: FAIL (no existe el input oculto `monto`, etc.).

- [ ] **Step 3: Reescribir `FormPago.tsx`**

```tsx
"use client";

import { useState } from "react";
import { BotonEnviar } from "@/components/BotonEnviar";
import { fechaTexto, pesos } from "@/lib/formato";
import { aplicacionesMarcadas, efectoAplicacion, formaInicial, type PorPagar } from "@/lib/compras/pagos";
import { diaDePagoSugerido, esDiaDePago, NOMBRE_DIA } from "@/lib/compras/diasPago";
import type { FormaPago } from "@/lib/compras/proveedores";
import { registrarPago } from "../acciones";

export type FacturaParaPagar = PorPagar & { nombre: string; bloqueada: string | null; neto: number; pagado: number; metodo_pago: string | null };
export type ReservaPago = { id: string; factura_id: string; pendiente: number; sucursal_id: string; sucursales: { nombre: string } | null };
type Caja = { id: string; nombre: string; disponible: number };

const ORIGENES: Record<string, string> = { transferencia: "Transferencia", tarjeta: "Tarjeta", boveda_acumulado: "Bóveda · efectivo acumulado", ventas: "Caja de ventas", boveda: "Bóveda · reserva autorizada" };

/** Paso 1 revisa (facturas marcadas por su saldo, total calculado); paso 2 confirma con razón social y cuenta a la vista.
 *  Los dos pasos viven en el mismo <form>: el 1 se oculta, no se desmonta, para no perder el comprobante elegido. */
export function FormPago({ proveedorId, proveedorNombre, empresa, facturas, forma, hoy, preseleccion, dias, reservas, reservaInicial, solicitud, bovedas, ventas }: {
  proveedorId: string; proveedorNombre: string; empresa: { rfc: string; nombre: string; cuenta: string | null };
  facturas: FacturaParaPagar[]; forma: FormaPago; hoy: string; preseleccion: string | null; dias: number[];
  reservas: ReservaPago[]; reservaInicial: string | null; solicitud: string; bovedas: Caja[]; ventas: Caja[];
}) {
  const reserva = reservas.find((r) => r.id === reservaInicial) ?? null;
  const [origen, setOrigen] = useState<string>(reserva ? "boveda" : formaInicial(forma));
  const [historico, setHistorico] = useState(false);
  const [fecha, setFecha] = useState(hoy);
  const [paso, setPaso] = useState<"revisar" | "confirmar">("revisar");
  const [sucursalCash, setSucursalCash] = useState("");
  const pagables = facturas.filter((f) => !f.bloqueada);
  const unDocumento = origen === "boveda_acumulado" || origen === "ventas" || origen === "boveda" || historico;
  const inicial = reserva ? reserva.factura_id : preseleccion;
  const [marcadas, setMarcadas] = useState<Set<string>>(() => new Set(inicial ? [inicial] : pagables.map((f) => f.id)));
  const [otra, setOtra] = useState<Record<string, string>>(() => reserva
    ? { [reserva.factura_id]: String(Math.min(Number(reserva.pendiente), Number(pagables.find((f) => f.id === reserva.factura_id)?.saldo ?? 0))) } : {});
  // Efectivo, reserva e histórico pagan un solo documento: marcar uno desmarca los demás.
  const elegidas = unDocumento && marcadas.size > 1 ? new Set([[...marcadas][0]]) : marcadas;
  const r = aplicacionesMarcadas(pagables, elegidas, otra);
  const conAbono = r.aplicaciones.filter((a) => efectoAplicacion(pagables.find((f) => f.id === a.factura_id)?.saldo ?? 0, a.monto)?.tipo === "abono");
  const primeraConAbono = pagables.find((f) => f.id === conAbono[0]?.factura_id);
  const banco = origen === "transferencia" || origen === "tarjeta";
  const sinCuenta = banco && !historico && !empresa.cuenta;
  const diaDePago = esDiaDePago(fecha, dias);
  const marcar = (id: string, si: boolean) => setMarcadas((m) => {
    if (unDocumento) return new Set(si ? [id] : []);
    const n = new Set(m); if (si) n.add(id); else n.delete(id); return n;
  });
  const desde = historico ? `${ORIGENES[origen]} (histórico)` : banco ? `${empresa.nombre} · ${empresa.cuenta ?? "sin cuenta"}`
    : origen === "ventas" ? `Caja de ventas · ${ventas.find((v) => v.id === sucursalCash)?.nombre ?? ""}`
    : origen === "boveda" ? `Bóveda · reserva de ${reserva?.sucursales?.nombre ?? ""}` : `Bóveda de ${bovedas.find((b) => b.id === sucursalCash)?.nombre ?? ""}`;
  const continuar = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (e.currentTarget.form?.reportValidity() && !r.error) { setPaso("confirmar"); window.scrollTo({ top: 0 }); }
  };

  return (
    <form action={registrarPago} className="seccion formulario">
      <input type="hidden" name="proveedor_id" value={proveedorId} />
      <input type="hidden" name="empresa" value={empresa.rfc} />
      <input type="hidden" name="solicitud" value={solicitud} />
      <input type="hidden" name="historico" value={historico ? "on" : "off"} />
      <input type="hidden" name="monto" value={String(r.total)} />
      {r.aplicaciones.map((a) => <input key={a.factura_id} type="hidden" name={`aplicar_${a.factura_id}`} value={String(a.monto)} />)}
      {reserva && origen === "boveda" && <input type="hidden" name="reserva" value={reserva.id} />}

      <div hidden={paso !== "revisar"} data-paso="revisar">
        <p className="pagos-cuenta">Pagas desde <strong>{empresa.nombre}</strong>{empresa.cuenta ? ` · ${empresa.cuenta}` : ""}</p>
        {sinCuenta && <p className="aviso aviso-error">{empresa.nombre} no tiene cuenta de pagos. Captúrala en Compras → Razones sociales, o paga en efectivo.</p>}
        <fieldset className="campo">
          <legend>Facturas de {proveedorNombre}</legend>
          <ul className="pagos-renglones">
            {facturas.map((f) => {
              const marcada = elegidas.has(f.id), escrita = otra[f.id];
              const aplicado = r.aplicaciones.find((a) => a.factura_id === f.id)?.monto ?? 0;
              const efecto = marcada ? efectoAplicacion(f.saldo, aplicado) : null;
              return (
                <li key={f.id} className="pagos-renglon" data-alerta={f.bloqueada ? "si" : undefined}>
                  <label className="pagos-renglon-folio"><input type={unDocumento ? "radio" : "checkbox"} name="marcada" checked={marcada} disabled={!!f.bloqueada} onChange={(e) => marcar(f.id, e.target.checked)} /> {f.nombre}</label>
                  <span className="pagos-renglon-fechas">Saldo {pesos(f.saldo)} · vence {fechaTexto(f.vence_el)}{f.pagado > 0 ? ` · abonado ${pesos(f.pagado)} de ${pesos(f.neto)}` : ""}</span>
                  <span className="pagos-renglon-estados">
                    {f.bloqueada && <small>{f.bloqueada}</small>}
                    {efecto && <small>{efecto.tipo === "liquida" ? "Liquida la factura." : `Abono · quedan ${pesos(efecto.queda)} por pagar.`}</small>}
                    {efecto && f.metodo_pago === "PPD" && <small>Factura PPD: pide al proveedor el complemento de este pago.</small>}
                  </span>
                  {marcada && (escrita === undefined
                    ? <button type="button" className="boton boton-secundario boton-compacto" onClick={() => setOtra({ ...otra, [f.id]: String(f.saldo) })}>Pagar otra cantidad</button>
                    : <span className="campo"><label htmlFor={`otra-${f.id}`}>Cantidad</label><input id={`otra-${f.id}`} inputMode="decimal" value={escrita} onChange={(e) => setOtra({ ...otra, [f.id]: e.target.value })} />
                        <button type="button" className="boton-enlace" onClick={() => { const { [f.id]: _, ...resto } = otra; setOtra(resto); }}>Pagar el saldo completo</button></span>)}
                </li>
              );
            })}
          </ul>
        </fieldset>
        <p className="pagos-total">Total a pagar: <strong>{pesos(r.total)}</strong></p>
        {r.error && <p className="aviso aviso-error" role="status">{r.error}</p>}

        <div className="rejilla">
          <div className="campo">
            <label htmlFor="tipo-registro-pago">Tipo de registro</label>
            <select id="tipo-registro-pago" value={historico ? "informativo" : "actual"} onChange={(e) => { const si = e.target.value === "informativo"; setHistorico(si); if (si && origen === "boveda") setOrigen("boveda_acumulado"); }}>
              <option value="actual">Registrar pago</option>
              <option value="informativo">Cuadrado en corte correspondiente, informativo</option>
            </select>
          </div>
          <div className="campo">
            <label htmlFor="origen">¿Cómo se paga?</label>
            <select id="origen" name="origen" value={origen} onChange={(e) => { setOrigen(e.target.value); setSucursalCash(""); }}>
              {reserva && !historico && <option value="boveda">{ORIGENES.boveda}</option>}
              <option value="transferencia">Transferencia</option><option value="tarjeta">Tarjeta</option>
              <option value="boveda_acumulado">{ORIGENES.boveda_acumulado}</option><option value="ventas">Caja de ventas</option>
            </select>
          </div>
          <div className="campo"><label htmlFor="fecha">Fecha del pago</label>
            <input id="fecha" name="fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required
              max={historico ? new Date(new Date(`${hoy}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10) : hoy}
              min={!historico && (origen === "boveda_acumulado" || origen === "ventas") ? hoy : undefined} /></div>
          {(historico || origen === "boveda_acumulado" || origen === "ventas") && (historico
            ? <>
                <div className="campo"><label htmlFor="sucursal_historica">Sucursal del pago original</label><select id="sucursal_historica" name="sucursal_historica" required defaultValue=""><option value="" disabled>Elige…</option>{bovedas.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}</select></div>
                <div className="campo"><label htmlFor="nota_boveda">Motivo y respaldo del descuento anterior</label><textarea id="nota_boveda" name="nota_boveda" required minLength={10} maxLength={1000} /></div>
                <label><input type="checkbox" name="confirmado" value="si" required /> Confirmo que este pago ya ocurrió y su dinero ya está descontado; este registro no debe moverlo otra vez.</label>
              </>
            : <>
                <div className="campo"><label htmlFor="sucursal_boveda">{origen === "ventas" ? "Caja de ventas / turno" : "Bóveda de la sucursal"}</label>
                  <select id="sucursal_boveda" name={origen === "ventas" ? "turno_ventas" : "sucursal_boveda"} required value={sucursalCash} onChange={(e) => setSucursalCash(e.target.value)}>
                    <option value="">Elige…</option>{(origen === "ventas" ? ventas : bovedas).map((b) => <option key={b.id} value={b.id}>{b.nombre} · disponible {pesos(b.disponible)}</option>)}
                  </select></div>
                <div className="campo"><label htmlFor="nota_boveda">Motivo del pago</label><textarea id="nota_boveda" name="nota_boveda" required minLength={5} maxLength={1000} /></div>
              </>)}
          <div className="campo"><label htmlFor="referencia">Referencia o clave de rastreo</label>
            <input id="referencia" name="referencia" required={banco || historico} minLength={banco || historico ? 3 : undefined} maxLength={200} /></div>
          {!diaDePago && !historico && banco && (
            <div className="campo"><label htmlFor="motivo_fuera_de_dia">Motivo del pago extraordinario</label>
              <input id="motivo_fuera_de_dia" name="motivo_fuera_de_dia" required placeholder="Ej. el proveedor corta el servicio" />
              <small>Los días de pago son: {dias.map((d) => NOMBRE_DIA[d].toLowerCase()).join(", ")}.</small></div>
          )}
          <div className="campo"><label htmlFor="comprobante">Comprobante (PDF o foto)</label>
            <input id="comprobante" name="comprobante" type="file" accept="application/pdf,image/*" required={origen !== "boveda"} /></div>
          {primeraConAbono && (
            <div className="campo"><label htmlFor="liquidar_resto">¿Cuándo se paga el resto?</label>
              <input id="liquidar_resto" name="liquidar_resto" type="date" min={hoy} required defaultValue={diaDePagoSugerido(primeraConAbono.vence_el, hoy, dias)} /></div>
          )}
        </div>
        <button type="button" className="boton" disabled={sinCuenta || !!r.error} onClick={continuar}>Revisar y confirmar</button>
      </div>

      <div hidden={paso !== "confirmar"} data-paso="confirmar">
        <article className="tarjeta pagos-confirmar">
          <p>Vas a pagar <strong>{pesos(r.total)}</strong> a <strong>{proveedorNombre}</strong></p>
          <p>desde <strong>{desde}</strong></p>
          <p>el <strong>{fechaTexto(fecha)}</strong> · {r.aplicaciones.length} {r.aplicaciones.length === 1 ? "factura" : "facturas"}</p>
          <ul>{r.aplicaciones.map((a) => <li key={a.factura_id}>{facturas.find((f) => f.id === a.factura_id)?.nombre} · {pesos(a.monto)}</li>)}</ul>
        </article>
        <div className="acciones">
          <button type="button" className="boton boton-secundario" onClick={() => setPaso("revisar")}>Volver</button>
          <BotonEnviar pendiente="Registrando…">Confirmar pago</BotonEnviar>
        </div>
      </div>
    </form>
  );
}
```

Notas para quien implementa:
- `name="marcada"` en las casillas es solo para el navegador; el servidor lee `aplicar_<id>`.
- Si el componente `BotonEnviar` deshabilita en `pending` con `useFormStatus`, se conserva así (evita doble clic).

- [ ] **Step 4: Ajustar `nuevo/page.tsx`**

1. `searchParams` agrega `empresa?: string`.
2. Leer razones: `const razones = (await leerRazonesSociales(supabase)).filter((e) => e.activa);`
3. En la consulta de facturas agregar `rfc_receptor` al select y al tipo `Factura`.
4. Elegir razón social:
   ```ts
   const rfcs = [...new Set(abiertas.map((f) => f.rfc_receptor))];
   const empresa = razones.find((e) => e.rfc === (empresaParam ?? "").toUpperCase()) ?? (rfcs.length === 1 ? razones.find((e) => e.rfc === rfcs[0]) : undefined);
   const deLaEmpresa = empresa ? abiertas.filter((f) => f.rfc_receptor === empresa.rfc) : [];
   ```
   y calcular `cotejos`/`facturas`/`reservas` sobre `deLaEmpresa` en lugar de `abiertas`.
5. El formulario de elección (`role="search"`) agrega, debajo del proveedor:
   ```tsx
   <div className="campo"><label htmlFor="empresa">Paga</label>
     <select id="empresa" name="empresa" defaultValue={empresa?.rfc ?? ""} required>
       <option value="" disabled>Elige razón social…</option>
       {razones.map((e) => <option key={e.rfc} value={e.rfc}>{e.razon_social}</option>)}
     </select></div>
   ```
6. Si hay proveedor pero no `empresa` y tiene facturas en varias razones sociales: `<p className="aviso">Este proveedor tiene facturas de {rfcs.length} razones sociales. Elige desde cuál pagas.</p>` y no mostrar `FormPago`.
7. Llamada:
   ```tsx
   <FormPago proveedorId={elegido.id} proveedorNombre={elegido.nombre_comercial ?? elegido.razon_social}
     empresa={{ rfc: empresa.rfc, nombre: empresa.razon_social, cuenta: textoCuenta(empresa) }} facturas={facturas}
     forma={elegido.forma_pago_habitual} hoy={hoyCalendarioMX()} preseleccion={factura} dias={await diasDePago(supabase)}
     reservas={reservas} reservaInicial={reserva} bovedas={bovedas} ventas={ventas} solicitud={crypto.randomUUID()} />
   ```
   (El `solicitud` se genera en el servidor por carga de página; el candado de doble registro de Task 1 cubre la recarga.)

- [ ] **Step 5: Correr pruebas**

Run: `node --test tests/pagoParcialVista.cjs` → 7 PASS.
Run: `npx tsc --noEmit` → solo errores conocidos.

- [ ] **Step 6: Commit**

```powershell
git add app/compras/pagos/nuevo/FormPago.tsx app/compras/pagos/nuevo/page.tsx tests/pagoParcialVista.cjs
git commit -m "Pagos: pagar en dos pasos, con razón social y cuenta fijas y el total calculado" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Acción `registrarPago` endurecida

**Files:**
- Modify: `app/compras/pagos/acciones.ts`
- Test: `lib/compras/pagos.test.ts` (función pura nueva)

**Interfaces:**
- Consumes: `leerMonto` (Task 3); mensajes de Task 1.
- Produces: `faltaParaBanco(d: { origen: string; historico: boolean; referencia: string; comprobante: boolean }): string | null` en `lib/compras/pagos.ts`.

- [ ] **Step 1: Prueba que falla** (en `lib/compras/pagos.test.ts`):

```ts
test("faltaParaBanco: transferencia y tarjeta piden referencia y comprobante", () => {
  const base = { origen: "transferencia", historico: false, referencia: "SPEI 123", comprobante: true };
  assert.equal(faltaParaBanco(base), null);
  assert.match(faltaParaBanco({ ...base, comprobante: false }) ?? "", /Adjunta el comprobante/);
  assert.match(faltaParaBanco({ ...base, referencia: " a " }) ?? "", /Escribe la referencia/);
  assert.equal(faltaParaBanco({ ...base, origen: "boveda_acumulado", referencia: "", comprobante: true }), null);
  assert.equal(faltaParaBanco({ ...base, historico: true, comprobante: true, referencia: "abc" }), null);
});
```

- [ ] **Step 2: Correr y ver que falla** — `node --experimental-strip-types --test lib/compras/pagos.test.ts` → FAIL.

- [ ] **Step 3: Implementar** en `lib/compras/pagos.ts`:

```ts
/** Lo que falta para un pago por transferencia o tarjeta (la base lo vuelve a revisar con los mismos mensajes). */
export function faltaParaBanco(d: { origen: string; historico: boolean; referencia: string; comprobante: boolean }): string | null {
  if (d.historico || (d.origen !== "transferencia" && d.origen !== "tarjeta")) return null;
  if (!d.comprobante) return "Adjunta el comprobante de la transferencia o del cargo.";
  if (d.referencia.trim().length < 3) return "Escribe la referencia o clave de rastreo.";
  return null;
}
```

En `app/compras/pagos/acciones.ts`, dentro de `registrarPago`:
1. Importar `leerMonto` y `faltaParaBanco`.
2. Ruta de regreso con la razón social: `const ruta = `/compras/pagos/nuevo?proveedor=${proveedor}&empresa=${encodeURIComponent(String(fd.get("empresa") ?? ""))}`;`
3. Montos: `const monto = leerMonto(String(fd.get("monto") ?? "")) ?? 0;` y en aplicaciones `monto: leerMonto(String(v)) ?? 0`.
4. Después de leer `comprobante`:
   ```ts
   const falta = faltaParaBanco({ origen: String(fd.get("origen") ?? ""), historico: fd.get("historico") === "on", referencia: String(fd.get("referencia") ?? ""), comprobante: !!comprobante });
   if (falta) volver(ruta, "error", falta);
   ```
5. En la llamada al RPC, `cuenta: ""` (la pone la base).
6. Si el RPC falla y se subió comprobante, borrarlo antes de volver:
   ```ts
   if (error) { if (rutaComprobante) await supabase.storage.from(BUCKET).remove([rutaComprobante]); volver(ruta, "error", error.message); }
   ```
7. Aviso de reprogramación con folio: guardar `{ id, mensaje }` en `fallos`, leer folios con `supabase.from("facturas").select("id, serie, folio, uuid").in("id", fallos.map((f) => f.id))` y armar `No se pudo programar el resto de ${nombreFactura(f)}: ${mensaje}` (importar `nombreFactura` de `@/lib/compras/facturas`).
8. `anularPago`: antes del RPC, `const motivo = String(fd.get("motivo") ?? "").trim(); if (motivo.length < 10) volver(ruta, "error", "Explica el motivo de la anulación (mínimo 10 caracteres).");` y pasar `motivo` al RPC.

- [ ] **Step 4: Pruebas y tipos** — `node --experimental-strip-types --test lib/compras/pagos.test.ts` → PASS; `npx tsc --noEmit` → solo conocidos.

- [ ] **Step 5: Commit**

```powershell
git add lib/compras/pagos.ts lib/compras/pagos.test.ts app/compras/pagos/acciones.ts
git commit -m "Pagos: la acción exige comprobante y referencia en banco, lee montos mexicanos y no deja comprobantes huérfanos" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Arreglos menores (programar, reservas, compromisos, anular)

**Files:**
- Modify: `app/compras/pagos/programar/page.tsx:73` y bloque `.acciones` (≈86–95)
- Modify: `app/compras/pagos/reservas/page.tsx:24-29`
- Modify: `app/compras/pagos/compromisos/[id]/FechaCompromiso.tsx:29-38`
- Modify: `app/compras/pagos/[id]/page.tsx:55-57`
- Create: `app/compras/pagos/programar/MarcarTodas.tsx`
- Create: `app/compras/pagos/reservas/FormReserva.tsx`

**Interfaces:**
- Consumes: `BotonEnviar` (`confirmar?: string`).
- Produces: `MarcarTodas({ grupo }: { grupo: string })` (cliente); `FormReserva({ sucursales, facturas }: { sucursales: { id: string; nombre: string }[]; facturas: { id: string; nombre: string; sucursal_id: string | null; saldo: number }[] })` (cliente, recibe ya el `nombre` armado con `nombreFactura`).

- [ ] **Step 1: Programar sin preselección**
  - Línea 73: `defaultChecked={!f.programada}` → quitar el atributo; agregar `data-grupo={g.dia}` al `<input>`.
  - `app/compras/pagos/programar/MarcarTodas.tsx`:
    ```tsx
    "use client";
    /** Marca o desmarca todas las facturas de un día; nada viene marcado por defecto. */
    export function MarcarTodas({ grupo }: { grupo: string }) {
      const poner = (si: boolean) => document.querySelectorAll<HTMLInputElement>(`input[data-grupo="${grupo}"]`).forEach((c) => { c.checked = si; });
      return <span className="acciones"><button type="button" className="boton-enlace" onClick={() => poner(true)}>Marcar todas</button><button type="button" className="boton-enlace" onClick={() => poner(false)}>Desmarcar</button></span>;
    }
    ```
  - Dentro de `{edita && (<div className="acciones">`, primero `<MarcarTodas grupo={g.dia} />`.

- [ ] **Step 2: Reservas con elección explícita**
  - `app/compras/pagos/reservas/FormReserva.tsx`:
    ```tsx
    "use client";
    import { useState } from "react";
    import { BotonEnviar } from "@/components/BotonEnviar";
    import { hoyCalendarioMX, pesos } from "@/lib/formato";
    import { reservar } from "./acciones";

    /** La sucursal se elige primero y filtra sus facturas; autorizar repite monto y factura. */
    export function FormReserva({ sucursales, facturas }: { sucursales: { id: string; nombre: string }[]; facturas: { id: string; nombre: string; sucursal_id: string | null; saldo: number }[] }) {
      const [sucursal, setSucursal] = useState(""), [factura, setFactura] = useState(""), [monto, setMonto] = useState("");
      const deSucursal = facturas.filter((f) => f.saldo > 0 && (f.sucursal_id === sucursal || f.sucursal_id === null));
      const elegida = deSucursal.find((f) => f.id === factura);
      return (
        <form action={reservar} className="seccion formulario"><h2>Reservar efectivo</h2>
          <label htmlFor="sucursal">Bóveda de la sucursal</label>
          <select id="sucursal" name="sucursal" required value={sucursal} onChange={(e) => { setSucursal(e.target.value); setFactura(""); }}><option value="">Elige sucursal…</option>{sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
          <label htmlFor="factura">Factura por pagar</label>
          <select id="factura" name="factura" required value={factura} onChange={(e) => setFactura(e.target.value)} disabled={!sucursal}><option value="">{sucursal ? "Elige…" : "Primero elige la sucursal"}</option>{deSucursal.map((f) => <option key={f.id} value={f.id}>{f.nombre} · saldo {pesos(f.saldo)}</option>)}</select>
          <label htmlFor="monto">Monto a separar además del fondo</label><input id="monto" name="monto" type="number" min="0.01" step="0.01" required value={monto} onChange={(e) => setMonto(e.target.value)} />
          <label htmlFor="fecha">Fecha prevista de pago</label><input id="fecha" name="fecha" type="date" defaultValue={hoyCalendarioMX()} min={hoyCalendarioMX()} required />
          <label htmlFor="motivo">Motivo de autorización</label><input id="motivo" name="motivo" minLength={5} maxLength={1000} required />
          <BotonEnviar confirmar={`¿Autorizar la reserva de ${pesos(Number(monto) || 0)} para ${elegida?.nombre ?? "la factura elegida"}?`}>Autorizar reserva</BotonEnviar>
        </form>
      );
    }
    ```
    (Las facturas de Oficina, sin sucursal, aparecen en todas las sucursales, igual que el pago histórico.)
  - En `reservas/page.tsx`, reemplazar el `<form action={reservar} …>…</form>` (líneas 23–29) por `{edita&&<FormReserva sucursales={sucursales} facturas={facturas.map(f=>({id:f.id,nombre:nombreFactura(f),sucursal_id:f.sucursal_id,saldo:Number(f.saldo)}))}/>}` y quitar el import de `reservar` si queda sin uso.

- [ ] **Step 3: Compromisos sin quitar por accidente**
  - Línea 31: `<option value="">Ninguna (quitar)</option>` → `<option value="" disabled>Elige…</option>` y el select gana `required`.
  - Debajo del primer `</form>` de ligar factura, si `conFactura`:
    ```tsx
    {conFactura && <form action={ligarFactura} className="formulario">{ocultos}<input type="hidden" name="factura_id" value="" /><BotonEnviar className="boton boton-secundario" confirmar="¿Quitar la factura ligada a esta fecha?">Quitar factura</BotonEnviar></form>}
    ```
    (importar `BotonEnviar` si no está).
  - Línea 38: `defaultValue={f.servicio === "pendiente" ? "realizado" : f.servicio}` → `defaultValue={f.servicio === "pendiente" ? "" : f.servicio}`, agregar `required` y como primera opción `<option value="" disabled>Elige…</option>`.

- [ ] **Step 4: Anular con motivo y confirmación clara** — en `app/compras/pagos/[id]/page.tsx`:
  - Línea 55: el input gana `minLength={10}` y el placeholder `Ej. se registró dos veces el mismo SPEI`.
  - Línea 57: `confirmar={`¿Anular el pago de ${pesos(p.monto)} a ${p.proveedores?.nombre_comercial ?? p.proveedores?.razon_social ?? "este proveedor"}? Las facturas recuperan su saldo y no se puede deshacer.`}`
  - Mostrar la razón social del pago: agregar `rfc_pagador` al select y al tipo `Pago`, y en el `<dl>` `<dt>Pagó</dt><dd>{p.rfc_pagador ?? "Sin identificar · registro anterior"}</dd>`.

- [ ] **Step 5: Tipos y pruebas** — `npx tsc --noEmit`; `npm test` (solo fallas conocidas).

- [ ] **Step 6: Commit**

```powershell
git add app/compras/pagos/programar app/compras/pagos/reservas "app/compras/pagos/compromisos/[id]/FechaCompromiso.tsx" "app/compras/pagos/[id]/page.tsx"
git commit -m "Pagos: nada preseleccionado al programar, reservas y compromisos piden elegir, anular confirma monto y proveedor" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Verificación, documentación y PR

**Files:**
- Modify: `docs/tecnica/corrida-pagos.md` (sección nueva «Razón social y cuenta»)
- Modify: `docs/superpowers/specs/2026-12-11-pagos-a-prueba-de-errores-design.md` («Parámetros» → «Compras → Razones sociales»)

- [ ] **Step 1: Documentar** — agregar a `docs/tecnica/corrida-pagos.md`:

```markdown
## Razón social y cuenta (2026-12)

- Cada pago sale de una sola razón social (`pagos.rfc_pagador`); la base rechaza mezclar facturas de RFC receptor distinto.
- La cuenta de transferencia/tarjeta no se escribe: sale de `razones_sociales.cuenta_banco` + `cuenta_terminacion`
  (Compras → Razones sociales). Sin cuenta, solo se puede pagar en efectivo o registrar históricos.
- Transferencia/tarjeta exigen comprobante y referencia; una referencia repetida del mismo proveedor se rechaza.
- El mismo pago (proveedor, fecha, monto y facturas) no se puede registrar dos veces en 10 minutos.
- La pantalla: razón social → Hoy / Vencido / Próximos → «Pagar» por proveedor → revisar → confirmar.
```

- [ ] **Step 2: Suite completa**

Run: `npx tsc --noEmit` → solo `fflate`/`pdfjs-dist`.
Run: `npm test` → solo `matrizDodo` y `aperturasResponsables` fallan.

- [ ] **Step 3: Revisión del diff completo** — `git diff origin/main --stat` y leer el diff entero; confirmar que no hay datos bancarios, comentarios de relleno ni imports sin uso.

- [ ] **Step 4: Commit y PR**

```powershell
git add docs/tecnica/corrida-pagos.md docs/superpowers/specs/2026-12-11-pagos-a-prueba-de-errores-design.md
git commit -m "Docs: razón social y cuenta en pagos" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push -u origin feat/pagos-a-prueba
& "C:\Program Files\GitHub CLI\gh.exe" pr create --repo HelperHolding/dodo-money --base main --head feat/pagos-a-prueba --title "Pagos a prueba de errores" --body-file <archivo temporal con resumen, migración a correr y «🤖 Generated with [Claude Code](https://claude.com/claude-code)»>
```

- [ ] **Step 5: Entregar la migración a Sebastián** — mandarle en el chat el contenido de `supabase/migrations/20261211120000_pagos_razon_social.sql` y luego el de `supabase/pruebas/20261211120000_pagos_razon_social.sql`, y esperar su «PRUEBAS OK» (con el número de pagos sin razón social) antes de proponer integrar.

- [ ] **Step 6: Tras integrar y desplegar** — en producción (`https://www.helperholding.com/dodopizza/compras/pagos`): revisar selector, pestañas y que cada factura aparezca una vez; abrir «Pagar» de un proveedor y llegar al paso 2 **sin confirmar**; pedir a Sebastián capturar banco y terminación de cada razón social en Compras → Razones sociales.
