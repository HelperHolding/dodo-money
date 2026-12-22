# Banca como Zoho Books · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que administración entre por cuenta bancaria, toque un movimiento y lo empareje o lo categorice, y que categorizar cree el pago o gasto.

**Architecture:** Una función SQL nueva, `categorizar_banca`, crea en una sola transacción el documento manual, el pago y la conciliación, reutilizando `registrar_gasto_manual` y `registrar_pago`. Las reglas de pantalla viven en `lib/banca/` como funciones puras. `/banca/cuentas/[id]` lee en el servidor y abre un panel de cliente con `?mov=`.

**Tech Stack:** Next.js (App Router, server actions), React `useActionState`, Supabase/Postgres, `node:test`, PGlite.

**Spec:** `docs/superpowers/specs/2026-12-22-banca-como-zoho-design.md`

## Global Constraints

- Rama `feat/banca-como-zoho` en `../wt-banca-zoho`. Nunca commit ni push a `main`; nunca `--allow-empty` ni omitir hooks.
- Solo `admin` escribe; `corporativo` consulta (`ve_compras()`); nadie más entra a Banca.
- Fecha, monto, referencia, cuenta y `rfc_pagador` del pago salen del movimiento bancario, no del navegador.
- Los documentos creados son `facturas.origen='manual'` y `pagos.origen_fondos='transferencia'`.
- Lo ya conciliado no se modifica y no se crean registros hacia atrás.
- Motivo para deshacer: 5 a 1,000 caracteres. Ventana de pago parecido: ±7 días.
- Textos en español, sin desplazamiento horizontal en celular, estilo pastel y componentes existentes.
- Cada prueba nueva se agrega a la lista `test` de `package.json`; si no, `npm test` no la corre.
- La migración se ejecuta por Sebastián y su «PRUEBAS OK» se exige antes de integrar el PR.

## Review Focus

- Banregio manda la referencia `_` o la misma referencia en varias comisiones: todas deben registrarse (Tarea 2).
- Comisión sin su IVA, o IVA suelto de otro día: no se junta con otra comisión y no se inventa IVA (Tarea 1).
- La factura se pagó mientras el panel estaba abierto: mensaje claro y cero registros a medias (Tarea 2).
- Buscar textos con `%`, `_`, coma o paréntesis: se busca literal y la página no falla (Tarea 4).
- Categorizar el último movimiento de la última página: se muestra la última página que existe, no una vacía (Tarea 4).

## Archivos

| Archivo | Responsabilidad |
|---|---|
| `lib/banca/categorias.ts` | Categorías, efecto en P&L, frase previa |
| `lib/banca/conciliacion.ts` | Sugerencias; agrupa comisión + IVA |
| `lib/banca/lista.ts` | Filtros de URL, páginas, renglones agrupados y estado |
| `supabase/migrations/20261222120000_banca_categorizar.sql` | Columnas, `categorizar_banca`, deshacer y candados |
| `supabase/pruebas/20261222120000_banca_categorizar.sql` | Prueba que corre Sebastián |
| `app/banca/datos.ts` | Cuentas y pendientes por cuenta |
| `app/banca/sugerencias.ts` | Lee movimientos y documentos y calcula sugerencias (antes `conciliacion/datos.ts`) |
| `app/banca/page.tsx` | Tarjetas de cuentas y plataformas |
| `app/banca/cuentas/[id]/` | `page.tsx`, `datos.ts`, `acciones.ts`, `Lista.tsx`, `PanelMovimiento.tsx`, `cuenta.module.css` |
| `lib/finanzas/duplicados.ts` | Comisiones de Banca no se avisan entre sí |

---

### Task 1: Categorías y sugerencias

**Files:**
- Create: `lib/banca/categorias.ts`, `lib/banca/categorias.test.ts`
- Modify: `lib/banca/conciliacion.ts`, `lib/banca/conciliacion.test.ts`, `package.json`

**Interfaces:**
- Produces: `CATEGORIAS`, `type Categoria`, `categoriasDe(lado)`, `categoriaDeConcepto(concepto)`, `frasePrevia({categoria,total,iva,cuenta})`; `Sugerencia` con `tipo: TipoConciliacion | "comision_bancaria"` y `movimientoIva?: string`.

- [ ] **Step 1: Prueba que falla** — `lib/banca/categorias.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { categoriaDeConcepto, categoriasDe, frasePrevia } from "./categorias.ts";

test("cada lado ofrece solo lo que le corresponde", () => {
  const cargo = categoriasDe("cargo").map((c) => c.clave), abono = categoriasDe("abono").map((c) => c.clave);
  assert.ok(cargo.includes("pago_factura") && cargo.includes("gasto") && cargo.includes("comision_bancaria"));
  assert.ok(!abono.includes("pago_factura") && !abono.includes("gasto") && !abono.includes("nomina"));
  assert.ok(abono.includes("deposito_efectivo") && abono.includes("devolucion_proveedor") && abono.includes("traspaso"));
});

test("la frase dice qué se crea y cuánto entra al P&L", () => {
  assert.equal(frasePrevia({ categoria: "comision_bancaria", total: 11.6, iva: 1.6, cuenta: null }),
    "Se registrará un gasto pagado de $11.60. En el P&L entran $10.00 en «Otros gastos»; el IVA no cuenta como gasto.");
  assert.match(frasePrevia({ categoria: "gasto", total: 100, iva: 0, cuenta: "inversiones" }), /no afecta el EBITDA/);
  assert.match(frasePrevia({ categoria: "pago_factura", total: 100, iva: 0, cuenta: null }), /factura ya cuenta/);
  assert.match(frasePrevia({ categoria: "otro", total: 100, iva: 0, cuenta: null }), /No crea pagos ni gastos/);
});

test("un concepto reconocido abre su categoría", () => {
  assert.equal(categoriaDeConcepto("imss_impuestos"), "imss");
  assert.equal(categoriaDeConcepto("prestamo_recibido"), "prestamo");
  assert.equal(categoriaDeConcepto("marketing"), "otro");
});
```

En `lib/banca/conciliacion.test.ts`, sustituye lo que espera la prueba de comisiones (movimientos `a` y `b`) y agrega, con el `mov` que ya define ese archivo:

```ts
const SIN = { pagos: [], ventas: [], lotesRappi: [] };
test("comisión bancaria: junta su IVA del mismo día y concepto", () => {
  const s = sugerirConciliaciones([
    mov("a", "2026-09-15", "*Com. Contratación - esquema de seguridad", 120, 0),
    mov("b", "2026-09-15", "*IVA de Com. Contratación - esquema de seguridad", 19.2, 0)], SIN);
  assert.equal(s.length, 1);
  assert.deepEqual([s[0].tipo, s[0].movimientos, s[0].movimientoIva, s[0].exacta], ["comision_bancaria", ["a", "b"], "b", false]);
});
test("comisión sin IVA o con IVA de otro día u otro concepto: no se junta", () => {
  const s = sugerirConciliaciones([
    mov("a", "2026-09-15", "*Com. SPEI", 5, 0), mov("b", "2026-09-16", "*IVA de Com. SPEI", 0.8, 0),
    mov("d", "2026-09-15", "*IVA de Com. Contratación", 19.2, 0)], SIN);
  assert.deepEqual(s.map((x) => x.movimientos).sort(), [["a"], ["b"], ["d"]]);
  assert.ok(s.every((x) => x.movimientoIva === undefined));
});
test("dos comisiones iguales el mismo día usan cada una su IVA", () => {
  const s = sugerirConciliaciones([
    mov("a", "2026-09-15", "*Com. SPEI", 5, 0), mov("b", "2026-09-15", "*IVA de Com. SPEI", 0.8, 0),
    mov("d", "2026-09-15", "*Com. SPEI", 5, 0), mov("e", "2026-09-15", "*IVA de Com. SPEI", 0.8, 0)], SIN);
  assert.deepEqual(s.map((x) => x.movimientos), [["a", "b"], ["d", "e"]]);
});
```

- [ ] **Step 2: Verla fallar.** `node --experimental-strip-types --test lib/banca/categorias.test.ts lib/banca/conciliacion.test.ts` → FAIL (módulo inexistente y comisiones separadas).

- [ ] **Step 3: Implementar** `lib/banca/categorias.ts`:

```ts
/** Categorías de un movimiento bancario (puro): qué pide cada una, qué crea y qué le pasa al P&L. */
import type { Concepto } from "./conciliacion";

export type Categoria = "pago_factura" | "gasto" | "comision_bancaria" | "comision_cobro" | "nomina" | "imss" | "deposito_efectivo"
  | "devolucion_proveedor" | "prestamo" | "capital" | "intereses" | "traspaso" | "otro";
type Lado = "cargo" | "abono";
/** `concepto` null: lo decide la base (pago, gasto) o lo elige la persona (otro). */
export const CATEGORIAS: readonly { clave: Categoria; nombre: string; lado: Lado | "ambos"; crea: boolean; concepto: Concepto | null; notaObligatoria: boolean }[] = [
  { clave: "pago_factura", nombre: "Pago de factura", lado: "cargo", crea: true, concepto: null, notaObligatoria: false },
  { clave: "gasto", nombre: "Gasto sin factura", lado: "cargo", crea: true, concepto: null, notaObligatoria: false },
  { clave: "comision_bancaria", nombre: "Comisión bancaria", lado: "cargo", crea: true, concepto: "comisiones_bancarias", notaObligatoria: false },
  { clave: "comision_cobro", nombre: "Comisión de cobro (NetPay)", lado: "cargo", crea: false, concepto: "comisiones_cobro", notaObligatoria: true },
  { clave: "nomina", nombre: "Nómina", lado: "cargo", crea: false, concepto: "nomina", notaObligatoria: false },
  { clave: "imss", nombre: "IMSS e impuestos", lado: "cargo", crea: false, concepto: "imss_impuestos", notaObligatoria: true },
  { clave: "deposito_efectivo", nombre: "Depósito de efectivo", lado: "abono", crea: false, concepto: "deposito_efectivo", notaObligatoria: true },
  { clave: "devolucion_proveedor", nombre: "Devolución de proveedor", lado: "abono", crea: false, concepto: "proveedores", notaObligatoria: true },
  { clave: "prestamo", nombre: "Préstamo recibido", lado: "abono", crea: false, concepto: "prestamo_recibido", notaObligatoria: true },
  { clave: "capital", nombre: "Pago de capital", lado: "cargo", crea: false, concepto: "pago_capital", notaObligatoria: true },
  { clave: "intereses", nombre: "Intereses", lado: "ambos", crea: false, concepto: "intereses", notaObligatoria: true },
  { clave: "traspaso", nombre: "Traspaso entre cuentas", lado: "ambos", crea: false, concepto: "traspaso_interno", notaObligatoria: true },
  { clave: "otro", nombre: "Otro movimiento", lado: "ambos", crea: false, concepto: null, notaObligatoria: true },
];
export const categoria = (clave: string) => CATEGORIAS.find((c) => c.clave === clave);
export const categoriasDe = (lado: Lado) => CATEGORIAS.filter((c) => c.lado === "ambos" || c.lado === lado);
export const categoriaDeConcepto = (concepto: string): Categoria =>
  CATEGORIAS.find((c) => c.concepto === concepto)?.clave ?? "otro";

const pesos = (n: number) => n.toLocaleString("es-MX", { style: "currency", currency: "MXN" });
const MEMO = new Set(["insumos", "inversiones", "regalias"]);
export function frasePrevia({ categoria: c, total, iva, cuenta }: { categoria: Categoria; total: number; iva: number; cuenta: string | null }) {
  const base = Math.round((total - iva) * 100) / 100;
  if (c === "pago_factura") return `Se registrará un pago de ${pesos(total)} y bajará el saldo de la factura. El P&L no cambia: la factura ya cuenta.`;
  if (c === "gasto" && MEMO.has(cuenta ?? "")) return `Se registrará un documento pagado de ${pesos(total)}. Queda como dato informativo y no afecta el EBITDA.`;
  if (c === "gasto" || c === "comision_bancaria")
    return `Se registrará un gasto pagado de ${pesos(total)}. En el P&L entran ${pesos(base)}${c === "comision_bancaria" ? " en «Otros gastos»" : ""}${iva > 0 ? "; el IVA no cuenta como gasto" : ""}.`;
  const motivo = c === "nomina" ? " La nómina del P&L sale de Finanzas → Nómina." : c === "comision_cobro" ? " El P&L ya calcula esta comisión por porcentaje." : "";
  return `No crea pagos ni gastos y el P&L no cambia; solo entra al Flujo de efectivo.${motivo}`;
}
```

En `lib/banca/conciliacion.ts`: `tipo: TipoConciliacion | "comision_bancaria"` y `movimientoIva?: string` en `Sugerencia`; quita la regla de texto de comisiones y agrega antes del paso 5:

```ts
  // 5a. Comisión bancaria con su IVA: mismo día y mismo concepto. Cada IVA se usa una vez.
  const conceptoIva = (m: MovimientoBanco) => m.descripcion.match(/^\*?IVA de (Com\..*)$/i)?.[1].trim().toLowerCase() ?? null;
  const esComisionBanco = (m: MovimientoBanco) => m.cargo > 0 && (/^\*?Com\./i.test(m.descripcion) || /Comisi[oó]n Administraci[oó]n/i.test(textoDe(m)));
  for (const m of orden) {
    if (usados.has(m.id) || !esComisionBanco(m) || conceptoIva(m)) continue;
    const propio = m.descripcion.replace(/^\*/, "").trim().toLowerCase();
    const iva = orden.find((x) => !usados.has(x.id) && x.fecha === m.fecha && x.cargo > 0 && x.cargo < m.cargo && conceptoIva(x) === propio);
    agregar({ tipo: "comision_bancaria", movimientos: iva ? [m.id, iva.id] : [m.id], ...(iva ? { movimientoIva: iva.id } : {}), documentos: [],
      concepto: "comisiones_bancarias", diferencia: null, nota: "Comisión bancaria." });
  }
  for (const m of orden) if (!usados.has(m.id) && m.cargo > 0 && conceptoIva(m))
    agregar({ tipo: "comision_bancaria", movimientos: [m.id], documentos: [], concepto: "comisiones_bancarias", diferencia: null, nota: "IVA de comisión sin su comisión del día: revisa antes de guardar." });
```

- [ ] **Step 4: Agregar** `lib/banca/categorias.test.ts` a `test` en `package.json`, junto a `lib/banca/conciliacion.test.ts`, y repetir el comando del paso 2 → PASS. Una sugerencia que `Panel.tsx` no conoce rompe tipos: en su `NOMBRE_TIPO` agrega `comision_bancaria: "Comisiones bancarias"` y al enviar usa `tipo: s.tipo === "comision_bancaria" ? "sin_documento" : s.tipo` hasta retirarlo en la Tarea 6. `npm run typecheck` → sin errores.
- [ ] **Step 5: Commit** `feat(banca): categorías y comisión con su IVA`.

---

### Task 2: Migración `categorizar_banca`, deshacer y candados

**Files:**
- Create: `supabase/migrations/20261222120000_banca_categorizar.sql`, `tests/bancaCategorizar.test.mjs`
- Modify: `package.json`

**Interfaces:**
- Produces: `categorizar_banca(p_solicitud uuid, p_movimientos uuid[], p_datos jsonb) returns uuid`. `p_datos`: `{categoria:'pago_factura'|'gasto'|'comision_bancaria', nota, proveedor, aplicaciones:[{factura_id,monto}], cuenta_pl, concepto, iva, sucursal, movimiento_iva, otro_pago, no_es_factura}`.
- Rechazos confirmables: `error.hint` = `otro_pago` o `no_es_factura`. `anular_conciliacion(uuid,text)` y `registrar_pago_simple(jsonb)` conservan su firma; esta última acepta `otro_pago` y `nota_otro_pago`.

- [ ] **Step 1: Prueba que falla** — `tests/bancaCategorizar.test.mjs`. Usa las funciones reales de Compras, extraídas de sus migraciones:

```js
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^﻿/,'').replace(/\r\n/g,'\n');
const M='supabase/migrations/';
/** Función real de una migración, de su CREATE a su cierre `$$;`. */
const real=(archivo,nombre)=>{const s=load(M+archivo),i=s.search(new RegExp(`create or replace function (public\\.)?${nombre} *\\(`,'i'));assert.ok(i>=0,nombre);
 const cuerpo=s.indexOf('$$',i),fin=s.indexOf('$$;',cuerpo+2);return s.slice(i,fin+3);};
const A='00000000-0000-0000-0000-0000000000a1',C='00000000-0000-0000-0000-0000000000c1',S='00000000-0000-0000-0000-0000000000e1',S2='00000000-0000-0000-0000-0000000000e2';
const P='00000000-0000-0000-0000-0000000000b1',P2='00000000-0000-0000-0000-0000000000b2',BANCO='00000000-0000-0000-0000-0000000000b9';
const CTA='00000000-0000-0000-0000-0000000000d1',IMP='00000000-0000-0000-0000-0000000000d2';
const BASE=`create role anon;create role authenticated;create schema auth;
create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
create type rol_usuario as enum('gerente','admin','corporativo');create type forma_pago as enum('transferencia','efectivo','tarjeta','cheque');
create type estado_factura as enum('por_pagar','parcial','pagada','cancelada');create type tipo_factura as enum('ingreso','egreso');
create table perfiles(id uuid primary key,rol rol_usuario);insert into perfiles values('${A}','admin'),('${C}','corporativo');
create function public.mi_rol() returns public.rol_usuario language sql stable security definer set search_path='' as $$select rol from public.perfiles where id=auth.uid()$$;
create function ve_compras() returns boolean language sql stable set search_path=public as $$select coalesce(mi_rol()::text in ('admin','corporativo'),false)$$;
create function edita_compras() returns boolean language sql stable set search_path=public as $$select coalesce(mi_rol()::text='admin',false)$$;
create function hoy_mx() returns date language sql stable as $$select (now() at time zone 'America/Mexico_City')::date$$;
create function es_dia_de_pago(p_fecha date) returns boolean language sql stable as $$select extract(isodow from p_fecha)=5$$;
create function cotejo_factura(p uuid) returns text language sql stable as $$select 'sin_orden'$$;
create function reabrir_ordenes_incompletas(p uuid[]) returns void language sql as $$select$$;
create table sucursales(id uuid primary key,nombre text);insert into sucursales values('${S}','Centro'),('${S2}','De otra empresa');
create table razones_sociales(rfc text primary key,razon_social text not null,activa boolean not null default true,principal boolean not null default false);
insert into razones_sociales values('AAA010101AA1','EMPRESA',true,true),('BBB010101BB1','OTRA',true,false);
create table razon_social_sucursales(rfc text,sucursal_id uuid);insert into razon_social_sucursales values('AAA010101AA1','${S}'),('BBB010101BB1','${S2}');
create table proveedores(id uuid primary key,rfc text not null,razon_social text not null,regimen_fiscal text not null default '601',dias_credito integer not null default 0,clabe text);
insert into proveedores(id,rfc,razon_social) values('${P}','PRO010101AA1','QUESOS'),('${P2}','PRO020202AA1','OTRO'),('${BANCO}','BAN010101AA1','BANCO');
create table facturas(id uuid primary key default gen_random_uuid(),origen text not null default 'cfdi',uuid text unique,serie text,folio text,tipo tipo_factura not null,fecha_emision date not null,rfc_emisor text not null,nombre_emisor text not null,regimen_emisor text not null,rfc_receptor text not null references razones_sociales(rfc),
 subtotal numeric(14,2) not null,descuento numeric(14,2) not null default 0,iva numeric(14,2) not null default 0,retenciones numeric(14,2) not null default 0,retencion_iva numeric(14,2) not null default 0,retencion_isr numeric(14,2) not null default 0,total numeric(14,2) not null,
 proveedor_id uuid not null references proveedores(id),sucursal_id uuid references sucursales(id),uuid_relacionado text,vence_el date not null,xml_ruta text,pdf_ruta text,estado estado_factura not null default 'por_pagar',revisada boolean not null default false,cuenta_pl text,
 motivo_cancelacion text,cancelada_por uuid,cancelada_en timestamptz,pago_programado_el date,pago_programado_forma text,recepcion_programada_el date,
 check(origen='manual' or (uuid is not null and xml_ruta is not null)),check(origen='cfdi' or coalesce(trim(folio),'')<>''),check(estado<>'cancelada' or coalesce(trim(motivo_cancelacion),'')<>''));
create table factura_conceptos(id bigserial primary key,factura_id uuid not null references facturas(id),descripcion text not null,cantidad numeric not null,unidad text not null,valor_unitario numeric not null,importe numeric(14,2) not null,cuenta_pl text check(cuenta_pl in('repartidores','marketing_agregadores','marketing','renta','servicios','mantenimiento','consumibles_equipo','otros','insumos','inversiones','regalias')));
create table pagos(id uuid primary key default gen_random_uuid(),proveedor_id uuid not null references proveedores(id),fecha date not null,monto numeric(14,2) not null check(monto>0),forma forma_pago not null,cuenta_origen text,referencia text,comprobante_ruta text,creado_por uuid default auth.uid(),creado_en timestamptz not null default now(),
 anulado_por uuid,anulado_en timestamptz,motivo_anulacion text,motivo_fuera_de_dia text,origen_fondos text check(origen_fondos in('transferencia','boveda','ventas','tarjeta','historico')),solicitud_id uuid unique,solicitud_datos jsonb,rfc_pagador text references razones_sociales(rfc));
create table pago_aplicaciones(id bigserial primary key,pago_id uuid not null references pagos(id),factura_id uuid not null references facturas(id),monto numeric(14,2) not null check(monto>0),unique(pago_id,factura_id));
create table factura_cancelaciones(factura_id uuid,motivo text,anterior jsonb,ordenes uuid[]);create table factura_ordenes(factura_id uuid,orden_id uuid);
create table factura_programacion_historial(factura_id uuid,tipo text,fecha_anterior date,forma_anterior text);
create table reservas_boveda(id uuid,factura_id uuid,anulado_en timestamptz);create table reservas_boveda_saldo(id uuid,factura_id uuid,anulado_en timestamptz,pendiente numeric);
create table ventas_dia(id uuid primary key,sucursal_id uuid,fecha date,tarjeta numeric);create table rappi_fin_importaciones(id uuid primary key,rfc text,reporte jsonb,sustituida_en timestamptz);create table nomina_reales(id uuid primary key,anulada_en timestamptz);
create function registrar_pago_simple(p_datos jsonb) returns uuid language plpgsql as $$declare v uuid;begin
 select id into v from public.pagos where solicitud_id=(p_datos->>'solicitud')::uuid;if found then return v;end if;
 insert into public.pagos(proveedor_id,fecha,monto,forma,solicitud_id,rfc_pagador) values((p_datos->>'proveedor')::uuid,(p_datos->>'fecha')::date,(p_datos->>'monto')::numeric,(p_datos->>'origen')::public.forma_pago,(p_datos->>'solicitud')::uuid,'AAA010101AA1') returning id into v;return v;end$$;`;
const reales=[['0012_compras_ordenes.sql','exigir_admin_compras'],['0014_compras_pagos.sql','pagado_factura'],['0013_compras_facturas.sql','neto_factura'],['0014_compras_pagos.sql','saldo_factura'],['0014_compras_pagos.sql','actualizar_estado_factura'],['0014_compras_pagos.sql','anular_pago'],['0028_dias_de_pago.sql','registrar_pago'],['0052_cancelacion_facturas.sql','cancelar_factura'],['0068_razones_sociales_compras.sql','registrar_gasto_manual']];
async function nueva(){
 const db=new PGlite();await db.exec(BASE);for(const [a,n] of reales)await db.exec(real(a,n));
 await db.exec(`create view facturas_saldo as select f.*,saldo_factura(f.id) saldo from facturas f`);
 for(const m of ['20261020230000_banca_banregio.sql','20261029200000_banca_conciliacion.sql','20261222120000_banca_categorizar.sql'])await db.exec(load(M+m));
 await db.exec(`insert into banca_cuentas values('${CTA}','banregio','999999991234','058999999999991234','AAA010101AA1','MXN','X','${A}',now());
 insert into banca_importaciones values('${IMP}','${CTA}','p.xlsx',repeat('a',64),'{}','2026-12-01','2026-12-20','2026-12-01','2026-12-20',0,0,0,0,1,1,0,null,'${A}',now());`);
 await ser(db,A);return db;
}
const ser=(db,id)=>db.query(`select set_config('request.jwt.claims',$1,false)`,[JSON.stringify({sub:id})]);
let fila=0;
const mov=async(db,cargo,{fecha='2026-12-15',abono=0,ref='_'}={})=>(await db.query(`insert into banca_movimientos(cuenta_id,fecha,fila_origen,descripcion,referencia,clasificacion,cargo,abono,saldo,huella,importacion_id) values('${CTA}',$1,$2::int,'MOV',$3,'',$4,$5,0,$2::int::text,'${IMP}') returning id`,[fecha,++fila,ref,cargo,abono])).rows[0].id;
const fac=async(db,total,{prov=P,rfc='AAA010101AA1',cuenta='renta'}={})=>(await db.query(`insert into facturas(uuid,xml_ruta,tipo,fecha_emision,rfc_emisor,nombre_emisor,regimen_emisor,rfc_receptor,subtotal,total,proveedor_id,vence_el,cuenta_pl) values(gen_random_uuid()::text,'x','ingreso','2026-12-01','R','N','601',$1,$2,$2,$3,'2026-12-10',$4) returning id`,[rfc,total,prov,cuenta])).rows[0].id;
const cat=async(db,movs,datos,sol=crypto.randomUUID())=>(await db.query('select categorizar_banca($1,$2,$3) id',[sol,movs,JSON.stringify(datos)])).rows[0].id;
const uno=async(db,q,p)=>(await db.query(q,p)).rows[0];
const cuenta=async(db,t)=>Number((await uno(db,`select count(*) n from ${t}`)).n);
const pago=(f,monto,extra={})=>({categoria:'pago_factura',proveedor:P,aplicaciones:[{factura_id:f,monto}],...extra});
const gasto=(extra={})=>({categoria:'gasto',proveedor:P,cuenta_pl:'servicios',concepto:'Recibo de luz',iva:0,...extra});
const probar=(nombre,fn)=>test('categorizar: '+nombre,async()=>{const db=await nueva();try{await fn(db);}finally{await db.close();}});

probar('un cargo paga la factura con datos del movimiento',async db=>{
 const f=await fac(db,1000),m=await mov(db,1000,{ref:'48213'}),k=await cat(db,[m],pago(f,1000));
 const x=await uno(db,`select c.*,p.monto,p.fecha::text f,p.referencia,p.cuenta_origen,p.rfc_pagador,p.origen_fondos,p.motivo_fuera_de_dia from banca_conciliaciones c join pagos p on p.id=c.pago_creado_id where c.id=$1`,[k]);
 assert.deepEqual([x.tipo,x.concepto,x.diferencia,x.monto,x.f,x.referencia,x.cuenta_origen,x.rfc_pagador,x.origen_fondos,x.motivo_fuera_de_dia,x.factura_creada_id],
  ['pago_factura','renta','0.00','1000.00','2026-12-15','48213','Banregio ••1234','AAA010101AA1','transferencia','Movimiento bancario del 15/12/2026',null]);
 assert.equal((await uno(db,'select estado from facturas where id=$1',[f])).estado,'pagada');
});
probar('abono y varias facturas; la suma debe ser el cargo',async db=>{
 const a=await fac(db,600),b=await fac(db,1000),m=await mov(db,900);
 const datos=(y)=>({categoria:'pago_factura',proveedor:P,aplicaciones:[{factura_id:a,monto:600},{factura_id:b,monto:y}]});
 await assert.rejects(cat(db,[m],datos(200)),/no suma el monto/);
 await cat(db,[m],datos(300));
 assert.equal((await uno(db,'select estado,saldo_factura(id) s from facturas where id=$1',[b])).s,'700.00');
});
probar('rechaza otra razón social, otro proveedor, abonos y factura ya pagada, sin dejar nada a medias',async db=>{
 const m=await mov(db,100),ab=await mov(db,0,{abono:100}),ajena=await fac(db,100,{rfc:'BBB010101BB1'}),otro=await fac(db,100,{prov:P2}),f=await fac(db,100);
 await assert.rejects(cat(db,[m],pago(ajena,100)),/razón social de la cuenta/);
 await assert.rejects(cat(db,[m],pago(otro,100)),/mismo proveedor/);
 await assert.rejects(cat(db,[ab],pago(f,100)),/solo cargos/i);
 await cat(db,[await mov(db,100,{fecha:'2026-11-01'})],pago(f,100));
 await assert.rejects(cat(db,[m],pago(f,100)),/su saldo es/);
 assert.equal(await cuenta(db,'pagos'),1);assert.equal(await cuenta(db,'banca_conciliaciones'),1);
});
probar('comisión e IVA: un gasto de $10.00 y un pago de $11.60; guarda el proveedor del banco',async db=>{
 const c=await mov(db,10),i=await mov(db,1.6);
 await assert.rejects(cat(db,[c,i],{categoria:'comision_bancaria',movimiento_iva:i}),/proveedor del banco/);
 const k=await cat(db,[c,i],{categoria:'comision_bancaria',movimiento_iva:i,proveedor:BANCO,sucursal:S});
 const x=await uno(db,`select f.subtotal,f.iva,f.total,f.origen,f.estado,f.sucursal_id,q.cuenta_pl,p.monto,c.concepto from banca_conciliaciones c join facturas f on f.id=c.factura_creada_id join factura_conceptos q on q.factura_id=f.id join pagos p on p.id=c.pago_creado_id where c.id=$1`,[k]);
 assert.deepEqual(x,{subtotal:'10.00',iva:'1.60',total:'11.60',origen:'manual',estado:'pagada',sucursal_id:S,cuenta_pl:'otros',monto:'11.60',concepto:'comisiones_bancarias'});
 // Misma referencia «_» y mismo importe otro día: es otra comisión y no pide confirmación.
 await cat(db,[await mov(db,11.6,{fecha:'2026-12-16'})],{categoria:'comision_bancaria'});
 assert.equal(await cuenta(db,'pagos'),2);
});
probar('gasto sin factura: IVA, sucursal ajena y cuenta inválida',async db=>{
 const m=await mov(db,116);
 await assert.rejects(cat(db,[m],gasto({iva:116})),/IVA/);
 await assert.rejects(cat(db,[m],gasto({sucursal:S2})),/sucursal/);
 await assert.rejects(cat(db,[m],gasto({cuenta_pl:'inventada'})),/cuenta/);
 const k=await cat(db,[m],gasto({iva:16}));
 const x=await uno(db,'select f.subtotal,f.sucursal_id,c.concepto from banca_conciliaciones c join facturas f on f.id=c.factura_creada_id where c.id=$1',[k]);
 assert.deepEqual(x,{subtotal:'100.00',sucursal_id:null,concepto:'servicios'});
});
probar('pago parecido y factura parecida se confirman a propósito',async db=>{
 const m=await mov(db,500);
 await db.query(`insert into pagos(proveedor_id,fecha,monto,forma) values('${P}','2026-12-10',500,'transferencia')`);
 const e=await cat(db,[m],gasto()).catch(x=>x);assert.equal(e.hint,'otro_pago');
 await assert.rejects(cat(db,[m],gasto({otro_pago:true})),/nota/);
 await fac(db,500);
 const e2=await cat(db,[m],gasto({otro_pago:true,nota:'Segunda entrega'})).catch(x=>x);assert.equal(e2.hint,'no_es_factura');
 const k=await cat(db,[m],gasto({otro_pago:true,no_es_factura:true,nota:'Segunda entrega'}));
 assert.match((await uno(db,'select nota from banca_conciliaciones where id=$1',[k])).nota,/Segunda entrega.*otro pago.*no es la factura/i);
});
probar('fuera de 7 días o de otro proveedor no bloquea',async db=>{
 await db.query(`insert into pagos(proveedor_id,fecha,monto,forma) values('${P}','2026-12-07',500,'transferencia'),('${P2}','2026-12-15',500,'transferencia')`);
 await cat(db,[await mov(db,500)],gasto());
});
probar('la misma solicitud no duplica; con otros datos se rechaza',async db=>{
 const m=await mov(db,50),sol=crypto.randomUUID(),k=await cat(db,[m],gasto(),sol);
 assert.equal(await cat(db,[m],gasto(),sol),k);assert.equal(await cuenta(db,'pagos'),1);
 await assert.rejects(cat(db,[m],gasto({concepto:'Otro recibo'}),sol),/otros datos/);
 await assert.rejects(cat(db,[m],gasto()),/ya está conciliado/);
});
probar('reserva de bóveda pendiente bloquea',async db=>{
 const f=await fac(db,80);await db.query(`insert into reservas_boveda_saldo values(gen_random_uuid(),$1,null,80)`,[f]);
 await assert.rejects(cat(db,[await mov(db,80)],pago(f,80)),/reserva/i);
});
probar('deshacer: pago, gasto, convertido a CFDI y emparejado',async db=>{
 const des=k=>db.query(`select anular_conciliacion($1,'Me equivoqué')`,[k]);
 const f=await fac(db,70),m=await mov(db,70),k=await cat(db,[m],pago(f,70));
 const pid=(await uno(db,'select pago_creado_id p from banca_conciliaciones where id=$1',[k])).p;
 await assert.rejects(db.query(`select anular_pago($1,'desde Compras')`,[pid]),/Banca/);
 await des(k);
 assert.equal((await uno(db,'select estado from facturas where id=$1',[f])).estado,'por_pagar');
 assert.ok((await uno(db,'select anulado_en a from pagos where id=$1',[pid])).a);
 assert.equal((await uno(db,'select count(*) n from banca_por_conciliar where id=$1',[m])).n,1);
 const g=await cat(db,[m],gasto()),gf=(await uno(db,'select factura_creada_id f from banca_conciliaciones where id=$1',[g])).f;await des(g);
 assert.equal((await uno(db,'select estado from facturas where id=$1',[gf])).estado,'cancelada');
 const h=await cat(db,[m],gasto()),hf=(await uno(db,'select factura_creada_id f from banca_conciliaciones where id=$1',[h])).f;
 await db.query(`update facturas set origen='cfdi',uuid='U1',xml_ruta='x' where id=$1`,[hf]);await des(h);
 assert.equal((await uno(db,'select estado from facturas where id=$1',[hf])).estado,'por_pagar');
 const p=(await uno(db,`insert into pagos(proveedor_id,fecha,monto,forma) values('${P2}','2026-12-15',70,'transferencia') returning id`)).id;
 const e=(await uno(db,`select conciliar_banca(gen_random_uuid(),array[$1::uuid],'pago_proveedor','proveedores',$2,'') id`,[m,JSON.stringify([{tipo:'pago',id:p}])])).id;await des(e);
 assert.equal((await uno(db,'select anulado_en a from pagos where id=$1',[p])).a,null);
});
probar('Compras avisa si Banca ya registró ese pago',async db=>{
 await cat(db,[await mov(db,90)],gasto());
 const f=await fac(db,90),d={solicitud:crypto.randomUUID(),proveedor:P,fecha:'2026-12-16',monto:90,origen:'transferencia',aplicaciones:[{factura_id:f,monto:90}]};
 const reg=x=>db.query('select registrar_pago_simple($1) id',[JSON.stringify(x)]);
 assert.equal((await reg(d).catch(x=>x)).hint,'otro_pago');
 await assert.rejects(reg({...d,otro_pago:true}),/nota/);
 const ok={...d,otro_pago:true,nota_otro_pago:'Otra entrega'};const {rows:[r]}=await reg(ok);assert.equal((await reg(ok)).rows[0].id,r.id);
 await reg({...d,solicitud:crypto.randomUUID(),origen:'efectivo'});
});
probar('solo admin escribe',async db=>{
 const m=await mov(db,10);await ser(db,C);
 await assert.rejects(cat(db,[m],gasto()),/Solo administración/);
 const p=await uno(db,`select has_function_privilege('anon','categorizar_banca(uuid,uuid[],jsonb)','execute') a,has_function_privilege('authenticated','categorizar_banca(uuid,uuid[],jsonb)','execute') b,has_function_privilege('authenticated','registrar_pago_simple_razon(jsonb)','execute') c`);
 assert.deepEqual(p,{a:false,b:true,c:false});
});
```

- [ ] **Step 2: Verla fallar.** `node --test tests/bancaCategorizar.test.mjs` → FAIL: `ENOENT … 20261222120000_banca_categorizar.sql`.

- [ ] **Step 3: Implementar** la migración:

```sql
-- Banca: categorizar un cargo crea su pago o gasto en una sola transacción. No modifica conciliaciones anteriores.
begin;
set local lock_timeout='5s';
alter table public.banca_cuentas add column proveedor_banco_id uuid references public.proveedores(id);
alter table public.banca_conciliaciones add column pago_creado_id uuid references public.pagos(id),add column factura_creada_id uuid references public.facturas(id);
alter table public.banca_conciliaciones drop constraint banca_conciliaciones_tipo_check;
alter table public.banca_conciliaciones add constraint banca_conciliaciones_tipo_check check(tipo in ('pago_proveedor','cobro_tarjeta','cobro_rappi','nomina','sin_documento','pago_factura','gasto','comision_bancaria')),
 add constraint banca_conciliaciones_pago_creado check((tipo in ('pago_factura','gasto','comision_bancaria'))=(pago_creado_id is not null)),
 add constraint banca_conciliaciones_factura_creada check((tipo in ('gasto','comision_bancaria'))=(factura_creada_id is not null));
create unique index banca_conciliaciones_pago_unico on public.banca_conciliaciones(pago_creado_id) where pago_creado_id is not null;
create unique index banca_conciliaciones_factura_unica on public.banca_conciliaciones(factura_creada_id) where factura_creada_id is not null;

create function public.categorizar_banca(p_solicitud uuid,p_movimientos uuid[],p_datos jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
<<cat>>
declare previa public.banca_conciliaciones;sol jsonb;categoria text:=p_datos->>'categoria';nota text:=trim(coalesce(p_datos->>'nota',''));
 cta public.banca_cuentas;m public.banca_movimientos;n integer;ncargos integer;ncuentas integer;total numeric;iva numeric:=0;
 proveedor uuid:=nullif(p_datos->>'proveedor','')::uuid;sucursal uuid:=nullif(p_datos->>'sucursal','')::uuid;movimiento_iva uuid:=nullif(p_datos->>'movimiento_iva','')::uuid;
 otro_pago boolean:=coalesce(p_datos->>'otro_pago','false')='true';no_es_factura boolean:=coalesce(p_datos->>'no_es_factura','false')='true';
 cuenta_pl text;concepto text;descripcion text;aplicaciones jsonb;factura uuid;pago uuid;parecido record;referencia text;
begin
 if public.mi_rol()::text is distinct from 'admin' then raise exception 'Solo administración categoriza movimientos bancarios.';end if;
 if p_solicitud is null or coalesce(array_length(p_movimientos,1),0) not between 1 and 2 or categoria is null or categoria not in ('pago_factura','gasto','comision_bancaria') or length(nota)>800 then raise exception 'Revisa los datos del movimiento.';end if;
 sol:=jsonb_build_object('movimientos',(select jsonb_agg(x order by x) from unnest(p_movimientos) x),'datos',p_datos);
 perform pg_advisory_xact_lock(hashtextextended('banca-conciliacion:'||p_solicitud,0));
 select * into previa from public.banca_conciliaciones where id=p_solicitud;
 if found then
  if previa.creado_por<>auth.uid() or previa.solicitud is distinct from sol then raise exception 'La solicitud ya se utilizó con otros datos.';end if;
  if previa.anulada_en is not null then raise exception 'Ese registro ya se deshizo; vuelve a abrir el movimiento.';end if;
  return previa.id;
 end if;

 perform 1 from public.banca_movimientos b where b.id=any(p_movimientos) order by b.id for update;
 select count(*),count(*) filter(where b.cargo>0),count(distinct b.cuenta_id),sum(b.cargo) into n,ncargos,ncuentas,total from public.banca_movimientos b where b.id=any(p_movimientos);
 if n<>array_length(p_movimientos,1) then raise exception 'Algún movimiento no existe o está repetido.';end if;
 if ncargos<>n then raise exception 'Solo cargos se registran como pago o gasto.';end if;
 if ncuentas<>1 or (n>1 and categoria<>'comision_bancaria') then raise exception 'Elige un solo movimiento.';end if;
 if exists(select 1 from public.banca_conciliacion_movimientos x where x.movimiento_id=any(p_movimientos) and x.activa) then raise exception 'El movimiento ya está conciliado. Recarga la lista.';end if;
 select b.* into m from public.banca_movimientos b where b.id=any(p_movimientos) order by (b.id=movimiento_iva) nulls first,b.fila_origen limit 1;
 select b.* into cta from public.banca_cuentas b where b.id=m.cuenta_id for update;
 if sucursal is not null and not exists(select 1 from public.razon_social_sucursales s where s.rfc=cta.rfc and s.sucursal_id=sucursal) then raise exception 'La sucursal no es de la razón social de la cuenta.';end if;

 if categoria='comision_bancaria' then
  if n=2 then
   if movimiento_iva is null or not movimiento_iva=any(p_movimientos) then raise exception 'Indica cuál de los dos movimientos es el IVA.';end if;
   if (select count(distinct b.fecha) from public.banca_movimientos b where b.id=any(p_movimientos))<>1 then raise exception 'La comisión y su IVA deben ser del mismo día.';end if;
   select b.cargo into iva from public.banca_movimientos b where b.id=movimiento_iva;
  end if;
  proveedor:=coalesce(proveedor,cta.proveedor_banco_id);
  if proveedor is null then raise exception 'Elige el proveedor del banco en tu catálogo.';end if;
  update public.banca_cuentas set proveedor_banco_id=proveedor where id=cta.id and proveedor_banco_id is distinct from proveedor;
  cuenta_pl:='otros';concepto:='comisiones_bancarias';descripcion:='Comisión bancaria';
 elsif categoria='gasto' then
  iva:=coalesce(nullif(p_datos->>'iva','')::numeric,0);cuenta_pl:=p_datos->>'cuenta_pl';descripcion:=trim(coalesce(p_datos->>'concepto',''));
  if cuenta_pl is null or cuenta_pl not in ('repartidores','marketing_agregadores','marketing','renta','servicios','mantenimiento','consumibles_equipo','otros','insumos','inversiones','regalias') then raise exception 'Elige la cuenta del P&L.';end if;
  if length(descripcion) not between 3 and 300 then raise exception 'Escribe el concepto del gasto (3 a 300 caracteres).';end if;
 end if;
 if proveedor is null then raise exception 'Elige el proveedor.';end if;
 if iva<0 or iva<>round(iva,2) or iva>=total then raise exception 'El IVA debe ser menor que el cargo.';end if;

 -- Candados. Una comisión del banco se repite a diario, pero solo choca con un pago que nadie ha conciliado.
 select p.id,p.fecha into parecido from public.pagos p where p.proveedor_id=cat.proveedor and p.anulado_en is null and p.forma='transferencia' and p.monto=cat.total
  and (p.rfc_pagador is null or p.rfc_pagador=cta.rfc) and p.fecha between m.fecha-7 and m.fecha+7
  and not exists(select 1 from public.banca_conciliacion_documentos z where z.pago_id=p.id and z.activa) order by abs(p.fecha-m.fecha) limit 1;
 if found then
  if not otro_pago then raise exception using message=format('Ya hay un pago a este proveedor por el mismo monto, del %s. Empareja ese pago o confirma que es otro.',to_char(parecido.fecha,'DD/MM/YYYY')),hint='otro_pago';end if;
  if length(nota)<5 then raise exception 'Escribe una nota que explique por qué es otro pago.';end if;
  nota:=nota||' · Confirmado: es otro pago.';
 end if;
 if categoria='gasto' then
  select f.id into parecido from public.facturas_saldo f where f.proveedor_id=cat.proveedor and f.rfc_receptor=cta.rfc and f.tipo='ingreso' and f.estado::text in ('por_pagar','parcial') and f.saldo=cat.total limit 1;
  if found then
   if not no_es_factura then raise exception using message='Este proveedor tiene una factura pendiente por el mismo monto. Usa «Pago de factura» o confirma que no es esa.',hint='no_es_factura';end if;
   nota:=concat_ws(' · ',nullif(nota,''),'Confirmado: no es la factura pendiente del mismo monto.');
  end if;
 end if;

 if categoria='pago_factura' then
  aplicaciones:=p_datos->'aplicaciones';
  if jsonb_typeof(aplicaciones) is distinct from 'array' or jsonb_array_length(aplicaciones) not between 1 and 200 then raise exception 'Elige al menos una factura.';end if;
  if exists(select 1 from jsonb_to_recordset(aplicaciones) x(factura_id uuid) left join public.facturas f on f.id=x.factura_id where f.rfc_receptor is distinct from cta.rfc) then raise exception 'Las facturas deben ser de la razón social de la cuenta.';end if;
  if exists(select 1 from jsonb_to_recordset(aplicaciones) x(factura_id uuid) join public.reservas_boveda_saldo r on r.factura_id=x.factura_id where r.anulado_en is null and r.pendiente>0) then raise exception 'Libera la reserva de bóveda antes de pagar por banco.';end if;
  select case f.cuenta_pl when 'renta' then 'renta' when 'servicios' then 'servicios' when 'marketing' then 'marketing' when 'marketing_agregadores' then 'marketing' when 'inversiones' then 'capex' when 'regalias' then 'regalias' else 'proveedores' end
   into concepto from jsonb_to_recordset(aplicaciones) x(factura_id uuid,monto numeric) join public.facturas f on f.id=x.factura_id order by x.monto desc,f.id limit 1;
 else
  factura:=public.registrar_gasto_manual(jsonb_build_object('rfc_receptor',cta.rfc,'proveedor_id',proveedor,'folio',format('BANCO %s-%s',to_char(m.fecha,'YYYYMMDD'),m.fila_origen),
   'fecha',m.fecha,'vence_el',m.fecha,'subtotal',total-iva,'iva',iva,'retencion_iva',0,'retencion_isr',0,'total',total,'sucursal_id',sucursal,
   'renglones',jsonb_build_array(jsonb_build_object('descripcion',descripcion,'importe',total-iva,'cuenta_pl',cuenta_pl))));
  aplicaciones:=jsonb_build_array(jsonb_build_object('factura_id',factura,'monto',total));
  concepto:=coalesce(concepto,case cuenta_pl when 'renta' then 'renta' when 'servicios' then 'servicios' when 'marketing' then 'marketing' when 'marketing_agregadores' then 'marketing' when 'inversiones' then 'capex' when 'regalias' then 'regalias' else 'proveedores' end);
 end if;

 referencia:=case when length(trim(m.referencia))>=3 then trim(m.referencia) else format('Banregio %s · fila %s',to_char(m.fecha,'DD/MM/YYYY'),m.fila_origen) end;
 pago:=public.registrar_pago(proveedor,m.fecha,total,'transferencia','Banregio ••'||right(cta.numero,4),referencia,null,aplicaciones,
  case when not public.es_dia_de_pago(m.fecha) then 'Movimiento bancario del '||to_char(m.fecha,'DD/MM/YYYY') end);
 update public.pagos set origen_fondos='transferencia',rfc_pagador=cta.rfc,solicitud_id=p_solicitud,solicitud_datos=sol where id=pago;
 insert into public.banca_conciliaciones(id,cuenta_id,tipo,concepto,nota,monto_movimientos,monto_documentos,diferencia,solicitud,creado_por,pago_creado_id,factura_creada_id)
  values(p_solicitud,cta.id,categoria,concepto,nota,-total,-total,0,sol,auth.uid(),pago,factura);
 insert into public.banca_conciliacion_movimientos(conciliacion_id,movimiento_id) select p_solicitud,x from unnest(p_movimientos) x;
 insert into public.banca_conciliacion_documentos(conciliacion_id,tipo_documento,pago_id,monto) values(p_solicitud,'pago',pago,-total);
 return p_solicitud;
end$$;

-- Un pago ligado a un movimiento bancario se deshace desde Banca.
create or replace function public.anular_pago(p_id uuid,p_motivo text) returns void language plpgsql security definer set search_path=public as $$
begin
 perform exigir_admin_compras();
 if coalesce(trim(p_motivo),'')='' then raise exception 'Escribe el motivo de la anulación';end if;
 if exists(select 1 from banca_conciliacion_documentos z where z.pago_id=p_id and z.activa) then raise exception 'Este pago está ligado a un movimiento bancario. Ábrelo en Banca y usa Deshacer.';end if;
 update pagos set anulado_por=auth.uid(),anulado_en=now(),motivo_anulacion=trim(p_motivo) where id=p_id and anulado_en is null;
 if not found then raise exception 'El pago no existe o ya estaba anulado';end if;
 perform actualizar_estado_factura(a.factura_id) from pago_aplicaciones a where a.pago_id=p_id;
end$$;

create or replace function public.anular_conciliacion(p_id uuid,p_motivo text) returns void language plpgsql security definer set search_path='' as $$
declare motivo text:=trim(coalesce(p_motivo,''));c public.banca_conciliaciones;
begin
 if public.mi_rol()::text is distinct from 'admin' then raise exception 'Solo administración anula conciliaciones.';end if;
 if length(motivo) not between 5 and 1000 then raise exception 'Escribe el motivo de la anulación (5 a 1,000 caracteres).';end if;
 select * into c from public.banca_conciliaciones where id=p_id and anulada_en is null for update;
 if not found then raise exception 'La conciliación no existe o ya está anulada.';end if;
 update public.banca_conciliaciones set anulada_en=now(),anulada_por=auth.uid(),motivo_anulacion=motivo where id=p_id;
 update public.banca_conciliacion_movimientos set activa=false where conciliacion_id=p_id;
 update public.banca_conciliacion_documentos set activa=false where conciliacion_id=p_id;
 if c.pago_creado_id is not null then perform public.anular_pago(c.pago_creado_id,motivo);end if;
 -- Si ya se convirtió a CFDI, el documento fiscal se conserva por pagar.
 if exists(select 1 from public.facturas f where f.id=c.factura_creada_id and f.origen='manual' and f.estado<>'cancelada') then perform public.cancelar_factura(c.factura_creada_id,motivo);end if;
end$$;

-- Compras no repite un pago que Banca ya creó. La envoltura anterior conserva todas sus revisiones.
alter function public.registrar_pago_simple(jsonb) rename to registrar_pago_simple_razon;
revoke all on function public.registrar_pago_simple_razon(jsonb) from public,anon,authenticated;
create function public.registrar_pago_simple(p_datos jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare v_fecha date;
begin
 perform public.exigir_admin_compras();
 if p_datos->>'origen'='transferencia' and not exists(select 1 from public.pagos p where p.solicitud_id=nullif(p_datos->>'solicitud','')::uuid) then
  select p.fecha into v_fecha from public.pagos p join public.banca_conciliaciones c on c.pago_creado_id=p.id and c.anulada_en is null
   where p.proveedor_id=(p_datos->>'proveedor')::uuid and p.anulado_en is null and p.monto=(p_datos->>'monto')::numeric
   and p.fecha between (p_datos->>'fecha')::date-7 and (p_datos->>'fecha')::date+7
   and exists(select 1 from jsonb_to_recordset(p_datos->'aplicaciones') x(factura_id uuid) join public.facturas f on f.id=x.factura_id where f.rfc_receptor=p.rfc_pagador) limit 1;
  if found then
   if coalesce(p_datos->>'otro_pago','false')<>'true' then raise exception using message=format('Banca ya registró un pago a este proveedor por el mismo monto, del %s.',to_char(v_fecha,'DD/MM/YYYY')),hint='otro_pago';end if;
   if length(trim(coalesce(p_datos->>'nota_otro_pago','')))<5 then raise exception 'Escribe una nota que explique por qué es otro pago.';end if;
  end if;
 end if;
 return public.registrar_pago_simple_razon(p_datos);
end$$;
revoke all on function public.categorizar_banca(uuid,uuid[],jsonb),public.registrar_pago_simple(jsonb) from public,anon;
grant execute on function public.categorizar_banca(uuid,uuid[],jsonb),public.registrar_pago_simple(jsonb) to authenticated;
commit;
```

- [ ] **Step 4:** `node --test tests/bancaCategorizar.test.mjs tests/bancaConciliacion.test.mjs tests/pagosRazonSocial.test.mjs` → PASS. Si PL/pgSQL marca ambigua una variable con nombre de columna (`proveedor`, `sucursal`, `referencia`, `concepto`), califícala con `cat.`; no uses `variable_conflict`.
- [ ] **Step 5:** agregar la prueba a `package.json` y **commit** `feat(banca): categorizar crea el pago o gasto y se puede deshacer`.

---

### Task 3: Prueba SQL para producción

**Files:**
- Create: `supabase/pruebas/20261222120000_banca_categorizar.sql`
- Modify: `tests/bancaCategorizar.test.mjs`

**Interfaces:**
- Consumes: Tarea 2. Produces: script que termina en `PRUEBAS OK` y revierte todo.

- [ ] **Step 1: Prueba que falla** al final de `tests/bancaCategorizar.test.mjs`:

```js
probar('la prueba SQL de Sebastián termina en PRUEBAS OK y no deja datos',async db=>{
 const antes=await cuenta(db,'pagos');
 await assert.rejects(db.exec(load('supabase/pruebas/20261222120000_banca_categorizar.sql')),/^error: PRUEBAS OK|PRUEBAS OK/);
 assert.equal(await cuenta(db,'pagos'),antes);
});
```

- [ ] **Step 2:** correrla → FAIL (`ENOENT`).
- [ ] **Step 3: Implementar:**

```sql
-- Ejecutar completo después de 20261222120000_banca_categorizar.sql. PRUEBAS OK revierte los datos mediante un ERROR intencional.
do $$
declare a uuid;empresa text;prov uuid;c uuid;imp uuid:=gen_random_uuid();m1 uuid;m2 uuid;m3 uuid;f date:=public.hoy_mx()-1;k uuid;g uuid;x record;ok boolean;huerfanas text;
begin
 if to_regprocedure('public.categorizar_banca(uuid,uuid[],jsonb)') is null or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='perfiles' and column_name='id') then raise exception 'Este no es el proyecto de dodo-money o falta la migración.';end if;
 select p.id into a from public.perfiles p where p.rol::text='admin' and coalesce((to_jsonb(p)->>'activo')::boolean,true) and not coalesce((to_jsonb(p)->>'debe_cambiar_contrasena')::boolean,false) limit 1;
 select rfc into empresa from public.razones_sociales where activa order by principal desc limit 1;
 -- Sin documentos ni pagos, para que ningún candado dependa de datos reales.
 select v.id into prov from public.proveedores v where not exists(select 1 from public.facturas z where z.proveedor_id=v.id) and not exists(select 1 from public.pagos z where z.proveedor_id=v.id) limit 1;
 if a is null or empresa is null or prov is null then raise exception 'FALTAN DATOS: admin activo, razón social activa y un proveedor sin facturas ni pagos.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 insert into public.banca_cuentas(banco,numero,clabe,rfc,moneda,titular_fuente,creado_por) values('banregio','999999999902','058999999999999902',empresa,'MXN','PRUEBA',a) returning id into c;
 insert into public.banca_importaciones(id,cuenta_id,archivo,sha256,solicitud,periodo_desde,periodo_hasta,primera_fecha,ultima_fecha,saldo_inicial,saldo_final,cargos,abonos,movimientos,nuevos,repetidos,creado_por) values(imp,c,'prueba.xlsx',repeat('b',64),'{}',f,f,f,f,0,-111.6,111.6,0,3,3,0,a);
 insert into public.banca_movimientos(cuenta_id,fecha,fila_origen,descripcion,referencia,clasificacion,cargo,abono,saldo,huella,importacion_id) values(c,f,1,'*Com. SPEI','_','',10,0,0,'p1',imp) returning id into m1;
 insert into public.banca_movimientos(cuenta_id,fecha,fila_origen,descripcion,referencia,clasificacion,cargo,abono,saldo,huella,importacion_id) values(c,f,2,'*IVA de Com. SPEI','_','',1.6,0,0,'p2',imp) returning id into m2;
 insert into public.banca_movimientos(cuenta_id,fecha,fila_origen,descripcion,referencia,clasificacion,cargo,abono,saldo,huella,importacion_id) values(c,f,3,'SPEI','_','',100,0,0,'p3',imp) returning id into m3;

 -- 1. Comisión con IVA: gasto de $10.00 y pago de $11.60.
 k:=public.categorizar_banca(gen_random_uuid(),array[m1,m2],jsonb_build_object('categoria','comision_bancaria','movimiento_iva',m2,'proveedor',prov));
 select d.subtotal,d.iva,d.estado::text,p.monto,p.rfc_pagador into x from public.banca_conciliaciones z join public.facturas d on d.id=z.factura_creada_id join public.pagos p on p.id=z.pago_creado_id where z.id=k;
 if x.subtotal<>10 or x.iva<>1.6 or x.estado<>'pagada' or x.monto<>11.6 or x.rfc_pagador<>empresa then raise exception 'FALLÓ: comisión %',x;end if;
 -- 2. Gasto, deshacer y volver a dejar pendiente.
 g:=public.categorizar_banca(gen_random_uuid(),array[m3],jsonb_build_object('categoria','gasto','proveedor',prov,'cuenta_pl','servicios','concepto','Prueba'));
 ok:=false;begin perform public.anular_pago((select pago_creado_id from public.banca_conciliaciones where id=g),'Prueba desde Compras');exception when others then ok:=sqlerrm like '%Banca%';end;
 if not ok then raise exception 'FALLÓ: Compras anuló un pago ligado al banco';end if;
 perform public.anular_conciliacion(g,'Prueba de deshacer');
 select d.estado::text,p.anulado_en into x from public.banca_conciliaciones z join public.facturas d on d.id=z.factura_creada_id join public.pagos p on p.id=z.pago_creado_id where z.id=g;
 if x.estado<>'cancelada' or x.anulado_en is null or not exists(select 1 from public.banca_por_conciliar where id=m3) then raise exception 'FALLÓ: deshacer';end if;
 -- 3. Pago de una factura existente.
 g:=public.registrar_gasto_manual(jsonb_build_object('rfc_receptor',empresa,'proveedor_id',prov,'folio','PRUEBA-BANCA','fecha',f,'subtotal',150,'iva',0,'retencion_iva',0,'retencion_isr',0,'total',150,'renglones',jsonb_build_array(jsonb_build_object('descripcion','Prueba','importe',150,'cuenta_pl','otros'))));
 perform public.categorizar_banca(gen_random_uuid(),array[m3],jsonb_build_object('categoria','pago_factura','proveedor',prov,'aplicaciones',jsonb_build_array(jsonb_build_object('factura_id',g,'monto',100))));
 if public.saldo_factura(g)<>50 then raise exception 'FALLÓ: abono a factura';end if;
 -- 4. Solo admin.
 perform set_config('request.jwt.claims',json_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
 ok:=false;begin perform public.categorizar_banca(gen_random_uuid(),array[m3],'{"categoria":"gasto"}');exception when others then ok:=sqlerrm like 'Solo administración%';end;
 if not ok then raise exception 'FALLÓ: categorizó sin ser admin';end if;
 -- 5. Informativo: conciliaciones anteriores que apuntan a un pago ya anulado.
 select string_agg(p.fecha||' $'||p.monto,', ') into huerfanas from public.banca_conciliacion_documentos z join public.pagos p on p.id=z.pago_id where z.activa and p.anulado_en is not null;
 raise exception 'PRUEBAS OK%',coalesce(' · Revisar conciliaciones con pago anulado: '||huerfanas,'');
end$$;
```

- [ ] **Step 4:** correr la prueba → PASS. **Step 5: Commit** `test(banca): prueba SQL de categorizar para producción`.

---

### Task 4: Lista de la cuenta (lógica y datos)

**Files:**
- Create: `lib/banca/lista.ts`, `lib/banca/lista.test.ts`, `app/banca/datos.ts`, `app/banca/cuentas/[id]/datos.ts`
- Move: `app/banca/conciliacion/datos.ts` → `app/banca/sugerencias.ts` con `git mv`; actualizar `./datos` en `app/banca/conciliacion/Panel.tsx` y `acciones.ts`
- Modify: `app/banca/sugerencias.ts` (devuelve también `ventas` y `lotes` disponibles; quita pagos de otra razón social), `app/banca/Banregio.tsx`, `app/banca/page.tsx`, `app/finanzas/flujo/page.tsx`, `app/reporte/flujo/excel/route.ts`, `package.json`

**Interfaces:**
- Produces: `leerFiltros(q)→Filtros`, `queryDe(filtros,extra?)`, `paginaValida(pagina,total,porPagina?)`, `filtroBusqueda(texto)`, `renglones(movs,sugerencias,conciliados)→Renglon[]`; `leerCuentasBanca(db)`, `pendientesPorCuenta(db,ids)`; `leerLista(db,cuenta,filtros)`, `leerPanel(db,cuenta,movId)`.

- [ ] **Step 1: Prueba que falla** — `lib/banca/lista.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { filtroBusqueda, leerFiltros, paginaValida, queryDe, renglones } from "./lista.ts";
import type { Sugerencia } from "./conciliacion.ts";

const m = (id: string, cargo = 10, abono = 0) => ({ id, fecha: "2026-12-15", fila: 1, descripcion: id, referencia: "", cargo, abono });
const s = (movimientos: string[], x: Partial<Sugerencia> = {}): Sugerencia => ({ tipo: "sin_documento", movimientos, documentos: [], concepto: "nomina", diferencia: null, exacta: false, nota: "", ...x });

test("filtros: valores inválidos vuelven a lo normal y la URL conserva lo demás", () => {
  const f = leerFiltros({ pestana: "x", desde: "2026-02-31", hasta: "2026-12-20", q: "  luz ", pagina: "-3" });
  assert.deepEqual(f, { pestana: "pendientes", desde: "", hasta: "2026-12-20", q: "luz", pagina: 1 });
  assert.equal(queryDe(f, { mov: "m1" }), "hasta=2026-12-20&q=luz&mov=m1");
});
test("al vaciar la última página se muestra la última que existe", () => {
  assert.equal(paginaValida(3, 100), 2);
  assert.equal(paginaValida(3, 0), 1);
  assert.equal(paginaValida(2, 51), 2);
});
test("la búsqueda es literal", () => {
  assert.equal(filtroBusqueda("50%_a"), 'descripcion.ilike."%50\\\\%\\\\_a%",referencia.ilike."%50\\\\%\\\\_a%"');
  assert.match(filtroBusqueda('a,b(c)"d'), /^descripcion\.ilike\."%a,b\(c\)\\"d%",referencia/);
});
test("renglones: un grupo se ve una vez, con su total y su estado", () => {
  const r = renglones([m("a"), m("b", 1.6), m("c"), m("d"), m("e")], [s(["a", "b"]), s(["c"], { documentos: [{ tipo: "pago", id: "p", monto: 10, texto: "" }] })], new Map([["e", { creado: true }]]));
  assert.deepEqual(r.map((x) => [x.id, x.movimientos.length, x.importe, x.estado]),
    [["a", 2, -11.6, "Reconocido"], ["c", 1, -10, "Coincidencia"], ["d", 1, -10, "Sin categorizar"], ["e", 1, -10, "Categorizado"]]);
});
test("depósito con comisiones: importe neto; sugerencia parcial en la página conserva todos sus ids", () => {
  const r = renglones([m("n", 0, 100)], [s(["n", "x"])], new Map());
  assert.deepEqual([r[0].importe, r[0].movimientos], [100, ["n", "x"]]);
});
```

- [ ] **Step 2:** `node --experimental-strip-types --test lib/banca/lista.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `lib/banca/lista.ts`:

```ts
/** Lista de movimientos de una cuenta (puro): filtros en la URL, páginas y renglones agrupados. */
import type { MovimientoBanco, Sugerencia } from "./conciliacion";

export const POR_PAGINA = 50;
export const PESTANAS = ["pendientes", "categorizados", "todos"] as const;
export type Filtros = { pestana: (typeof PESTANAS)[number]; desde: string; hasta: string; q: string; pagina: number };
const fecha = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v ? v : "");
export const leerFiltros = (q: Record<string, string | undefined>): Filtros => ({
  pestana: PESTANAS.find((p) => p === q.pestana) ?? "pendientes", desde: fecha(q.desde), hasta: fecha(q.hasta),
  q: (q.q ?? "").trim().slice(0, 100), pagina: Math.max(1, Math.min(10000, Number.parseInt(q.pagina ?? "1", 10) || 1)),
});
export function queryDe(f: Filtros, extra: Record<string, string> = {}) {
  const p = new URLSearchParams();
  if (f.pestana !== "pendientes") p.set("pestana", f.pestana);
  for (const k of ["desde", "hasta", "q"] as const) if (f[k]) p.set(k, f[k]);
  if (f.pagina > 1) p.set("pagina", String(f.pagina));
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
  return p.toString();
}
export const paginaValida = (pagina: number, total: number, por = POR_PAGINA) => Math.min(pagina, Math.max(1, Math.ceil(total / por)));
/** Filtro `or` de PostgREST. Se escapan los comodines de LIKE y después las comillas y diagonales del valor. */
export function filtroBusqueda(texto: string) {
  const patron = `%${texto.replace(/[\\%_]/g, "\\$&")}%`.replace(/[\\"]/g, "\\$&");
  return `descripcion.ilike."${patron}",referencia.ilike."${patron}"`;
}
export type Estado = "Coincidencia" | "Reconocido" | "Sin categorizar" | "Emparejado" | "Categorizado";
export type Renglon = { id: string; fecha: string; descripcion: string; referencia: string; importe: number; movimientos: string[]; estado: Estado };
export function renglones(movs: readonly MovimientoBanco[], sugerencias: readonly Sugerencia[], conciliados: ReadonlyMap<string, { creado: boolean }>): Renglon[] {
  const porId = new Map(movs.map((m) => [m.id, m])), vistos = new Set<string>(), out: Renglon[] = [];
  const de = new Map(sugerencias.flatMap((s) => s.movimientos.map((id) => [id, s] as const)));
  for (const m of movs) {
    if (vistos.has(m.id)) continue;
    const c = conciliados.get(m.id), s = c ? undefined : de.get(m.id), movimientos = s?.movimientos ?? [m.id];
    movimientos.forEach((id) => vistos.add(id));
    const importe = movimientos.reduce((t, id) => t + (porId.get(id)?.abono ?? 0) - (porId.get(id)?.cargo ?? 0), 0);
    out.push({ id: m.id, fecha: m.fecha, descripcion: m.descripcion, referencia: m.referencia, importe: Math.round(importe * 100) / 100, movimientos,
      estado: c ? (c.creado ? "Categorizado" : "Emparejado") : s ? (s.documentos.length ? "Coincidencia" : "Reconocido") : "Sin categorizar" });
  }
  return out;
}
```

`creado` es verdadero cuando `tipo` no es `pago_proveedor`, `cobro_tarjeta` ni `cobro_rappi`.

`app/banca/datos.ts`: mover aquí `CuentaBanca` y `leerCuentasBanca` sin cambiar su contenido (y actualizar los tres imports), y agregar:

```ts
export async function pendientesPorCuenta(db: SupabaseClient, ids: readonly string[]) {
  const filas = await Promise.all(ids.map(async (id) => {
    const { count, error } = await db.from("banca_por_conciliar").select("id", { count: "exact", head: true }).eq("cuenta_id", id);
    if (error) throw Error("No se pudo consultar los movimientos sin categorizar.");
    return [id, count ?? 0] as const;
  }));
  return new Map(filas);
}
```

En `app/banca/sugerencias.ts`: seleccionar `rfc_pagador` en `pagos`, conservar solo `!p.rfc_pagador || p.rfc_pagador === cuenta.rfc`, y nombrar `ventas` y `lotes` a los arreglos ya filtrados que se pasan a `sugerirConciliaciones` para incluirlos en el `return`.

`app/banca/cuentas/[id]/datos.ts`:

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CuentaBanca } from "@/app/banca/datos";
import { leerConciliacion } from "@/app/banca/sugerencias";
import { clabeDestino, type MovimientoBanco } from "@/lib/banca/conciliacion";
import { filtroBusqueda, paginaValida, POR_PAGINA, renglones, type Filtros } from "@/lib/banca/lista";

const COLS = "id,fecha,fila_origen,descripcion,referencia,cargo,abono";
type Fila = { id: string; fecha: string; fila_origen: number; descripcion: string; referencia: string; cargo: number; abono: number };
const aMov = (m: Fila): MovimientoBanco => ({ id: m.id, fecha: m.fecha, fila: m.fila_origen, descripcion: m.descripcion, referencia: m.referencia ?? "", cargo: Number(m.cargo), abono: Number(m.abono) });
const EMPAREJA = new Set(["pago_proveedor", "cobro_tarjeta", "cobro_rappi"]);
const falla = (que: string): never => { throw Error(`No se pudo consultar ${que}. Verifica que la migración de Banca esté instalada.`); };

async function pagina(db: SupabaseClient, cuentaId: string, f: Filtros, n: number) {
  const vista = f.pestana === "pendientes" ? "banca_por_conciliar" : "banca_movimientos";
  const cols = f.pestana === "categorizados" ? `${COLS},banca_conciliacion_movimientos!inner(activa)` : COLS;
  let q = db.from(vista).select(cols, { count: "exact" }).eq("cuenta_id", cuentaId);
  if (f.pestana === "categorizados") q = q.eq("banca_conciliacion_movimientos.activa", true);
  if (f.desde) q = q.gte("fecha", f.desde);
  if (f.hasta) q = q.lte("fecha", f.hasta);
  if (f.q) q = q.or(filtroBusqueda(f.q));
  return q.order("fecha", { ascending: false }).order("fila_origen", { ascending: false }).order("id").range((n - 1) * POR_PAGINA, n * POR_PAGINA - 1).returns<Fila[]>();
}

export async function leerLista(db: SupabaseClient, cuenta: CuentaBanca, f: Filtros) {
  let n = f.pagina, r = await pagina(db, cuenta.id, f, n);
  // PostgREST responde 416 (PGRST103) si la página ya no existe: se cuenta y se lee la última.
  if (r.error?.code === "PGRST103" || (!r.error && !r.data.length && n > 1)) {
    const primera = await pagina(db, cuenta.id, f, 1);
    n = paginaValida(n, primera.count ?? 0);
    r = n === 1 ? primera : await pagina(db, cuenta.id, f, n);
  }
  if (r.error) falla("los movimientos");
  const movs = (r.data ?? []).map(aMov), ids = movs.map((m) => m.id);
  const con = ids.length && f.pestana !== "pendientes" ? await db.from("banca_conciliacion_movimientos").select("movimiento_id,banca_conciliaciones!inner(tipo)").eq("activa", true).in("movimiento_id", ids)
    .returns<{ movimiento_id: string; banca_conciliaciones: { tipo: string } }[]>() : { data: [], error: null };
  if (con.error) falla("el estado de los movimientos");
  const conciliados = new Map((con.data ?? []).map((c) => [c.movimiento_id, { creado: !EMPAREJA.has(c.banca_conciliaciones.tipo) }]));
  const libres = movs.filter((m) => !conciliados.has(m.id)).map((m) => m.fecha).sort();
  // Días completos: así los grupos (comisión + IVA, NetPay) aparecen aunque un miembro caiga en otra página.
  const d = libres.length ? await leerConciliacion(db, cuenta, libres[0], libres[libres.length - 1]) : null;
  const deDia = new Map((d?.pendientes ?? []).map((m) => [m.id, m]));
  const filas = renglones(movs, d?.sugerencias ?? [], conciliados).map((x) => ({ ...x,
    importe: Math.round(x.movimientos.reduce((t, id) => { const m = deDia.get(id) ?? movs.find((y) => y.id === id); return t + (m?.abono ?? 0) - (m?.cargo ?? 0); }, 0) * 100) / 100 }));
  // Mismo rango que confirma `confirmarExactas`, para que el botón diga cuántas va a confirmar.
  const exactas = (d?.sugerencias ?? []).filter((s) => s.exacta).length;
  return { filas, total: r.count ?? 0, pagina: n, exactas, rango: libres.length ? { desde: libres[0], hasta: libres[libres.length - 1] } : null };
}

export type FacturaPendiente = { id: string; proveedor_id: string; serie: string | null; folio: string | null; uuid: string | null; saldo: number; vence_el: string };
export async function leerPanel(db: SupabaseClient, cuenta: CuentaBanca, movId: string) {
  const { data: fila, error } = await db.from("banca_movimientos").select(COLS).eq("cuenta_id", cuenta.id).eq("id", movId).maybeSingle<Fila>();
  if (error) falla("el movimiento");
  if (!fila) return null;
  const mov = aMov(fila);
  const { data: v, error: e2 } = await db.from("banca_conciliacion_movimientos").select("conciliacion_id").eq("activa", true).eq("movimiento_id", movId).maybeSingle<{ conciliacion_id: string }>();
  if (e2) falla("el estado del movimiento");
  if (v) {
    const [c, ms] = await Promise.all([
      db.from("banca_conciliaciones").select("id,tipo,concepto,nota,diferencia,creado_en,pago_creado_id,factura_creada_id,perfiles!banca_conciliaciones_creado_por_fkey(nombre),banca_conciliacion_documentos(tipo_documento,pago_id,lote,monto,ventas_dia(fecha))").eq("id", v.conciliacion_id)
        .single<{ id: string; tipo: string; concepto: string; nota: string; diferencia: number | null; creado_en: string; pago_creado_id: string | null; factura_creada_id: string | null; perfiles: { nombre: string } | null; banca_conciliacion_documentos: { tipo_documento: string; pago_id: string | null; lote: string | null; monto: number | null; ventas_dia: { fecha: string } | null }[] }>(),
      db.from("banca_conciliacion_movimientos").select(`banca_movimientos!inner(${COLS})`).eq("conciliacion_id", v.conciliacion_id).returns<{ banca_movimientos: Fila }[]>(),
    ]);
    if (c.error || ms.error) falla("lo registrado");
    return { tipo: "hecho" as const, movimientos: (ms.data ?? []).map((x) => aMov(x.banca_movimientos)), conciliacion: c.data! };
  }
  const [d, provs, facs, sucs, cta] = await Promise.all([
    leerConciliacion(db, cuenta, mov.fecha, mov.fecha),
    db.from("proveedores").select("id,razon_social,nombre_comercial,clabe").order("razon_social").returns<{ id: string; razon_social: string; nombre_comercial: string | null; clabe: string | null }[]>(),
    db.from("facturas_saldo").select("id,proveedor_id,serie,folio,uuid,saldo,vence_el").eq("tipo", "ingreso").eq("rfc_receptor", cuenta.rfc).in("estado", ["por_pagar", "parcial"]).gt("saldo", 0).order("vence_el").limit(1000).returns<FacturaPendiente[]>(),
    db.from("razon_social_sucursales").select("sucursal_id,sucursales(nombre)").eq("rfc", cuenta.rfc).returns<{ sucursal_id: string; sucursales: { nombre: string } | null }[]>(),
    db.from("banca_cuentas").select("proveedor_banco_id").eq("id", cuenta.id).single<{ proveedor_banco_id: string | null }>(),
  ]);
  if (provs.error || facs.error || sucs.error || cta.error) falla("proveedores, facturas o sucursales");
  const sugerencia = d.sugerencias.find((s) => s.movimientos.includes(movId)) ?? null;
  const clabe = clabeDestino(mov.descripcion);
  return { tipo: "libre" as const, sugerencia, elegido: movId,
    movimientos: (sugerencia?.movimientos ?? [movId]).map((id) => d.movimiento(id)).filter((x): x is MovimientoBanco => !!x),
    proveedores: (provs.data ?? []).map((p) => ({ id: p.id, nombre: p.nombre_comercial || p.razon_social })),
    proveedorSugerido: clabe ? (provs.data ?? []).find((p) => p.clabe === clabe)?.id ?? null : null, proveedorBanco: cta.data!.proveedor_banco_id,
    facturas: facs.data ?? [], sucursales: (sucs.data ?? []).map((s) => ({ id: s.sucursal_id, nombre: s.sucursales?.nombre ?? "Sucursal" })),
    candidatos: mov.cargo > 0 ? d.pagos.map((p) => ({ clave: `pago:${p.id}`, texto: p.proveedor, fecha: p.fecha, monto: p.monto }))
      : [...d.ventas.map((x) => ({ clave: `venta_dia:${x.id}`, texto: "Venta con tarjeta", fecha: x.fecha, monto: x.tarjeta })),
         ...d.lotes.map((l) => ({ clave: `rappi_lote:${l.importacionId}:${l.lote}`, texto: `Paidlot ${l.lote} de Rappi`, fecha: null, monto: l.neto }))] };
}
export type DatosPanel = NonNullable<Awaited<ReturnType<typeof leerPanel>>>;
```

- [ ] **Step 4:** prueba del paso 1 y `npm run typecheck` → PASS. Agregar `lib/banca/lista.test.ts` a `package.json`.
- [ ] **Step 5: Commit** `feat(banca): lista de movimientos por cuenta`.

---

### Task 5: Acciones y panel

**Files:**
- Create: `lib/banca/formulario.ts`, `lib/banca/formulario.test.ts`, `app/banca/cuentas/[id]/acciones.ts`, `app/banca/cuentas/[id]/PanelMovimiento.tsx`, `tests/bancaPanel.cjs`
- Modify: `package.json`

**Interfaces:**
- Consumes: `categoria`, `categoriasDe`, `frasePrevia`, `DatosPanel`, `leerFiltros`, `queryDe`.
- Produces: `armarSolicitud(fd): {rpc:"categorizar_banca"|"conciliar_banca"; args}`; acciones `guardarMovimiento(previo,fd)`, `deshacerMovimiento(previo,fd)`, `confirmarExactas(fd)`; `<PanelMovimiento datos cuentaId edita cerrar volver solicitud />`.

- [ ] **Step 1: Pruebas que fallan** — `lib/banca/formulario.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { armarSolicitud } from "./formulario.ts";
const U = "00000000-0000-0000-0000-00000000000", fd = (o: Record<string, string>, docs: string[] = []) => { const f = new FormData(); for (const [k, v] of Object.entries({ solicitud: U + "1", movimientos: U + "2", lado: "cargo", ...o })) f.set(k, v); docs.forEach((d) => f.append("documento", d)); return f; };

test("pago de factura: solo las facturas marcadas, con monto en pesos", () => {
  const r = armarSolicitud(fd({ modo: "categorizar", categoria: "pago_factura", proveedor: U + "3", [`aplicar_${U}4`]: "$1,000.50", [`aplicar_${U}5`]: "" }));
  assert.equal(r.rpc, "categorizar_banca");
  assert.deepEqual(r.args.p_datos, { categoria: "pago_factura", nota: "", proveedor: U + "3", aplicaciones: [{ factura_id: U + "4", monto: 1000.5 }] });
});
test("las confirmaciones viajan solo si se marcaron", () => {
  const base = { modo: "categorizar", categoria: "gasto", proveedor: U + "3", cuenta_pl: "renta", concepto: "Renta", iva: "" };
  assert.ok(!("otro_pago" in (armarSolicitud(fd(base)).args.p_datos as object)));
  assert.equal((armarSolicitud(fd({ ...base, otro_pago: "si" })).args.p_datos as { otro_pago: boolean }).otro_pago, true);
});
test("categorías que no crean nada usan conciliar_banca y exigen nota", () => {
  assert.throws(() => armarSolicitud(fd({ modo: "categorizar", categoria: "imss", nota: " " })), /nota/);
  const r = armarSolicitud(fd({ modo: "categorizar", categoria: "imss", nota: "SUA" }));
  assert.deepEqual([r.rpc, r.args.p_tipo, r.args.p_concepto], ["conciliar_banca", "sin_documento", "imss_impuestos"]);
  assert.equal(armarSolicitud(fd({ modo: "categorizar", categoria: "nomina" })).args.p_tipo, "nomina");
});
test("una categoría del otro lado o un concepto inventado se rechaza", () => {
  assert.throws(() => armarSolicitud(fd({ modo: "categorizar", categoria: "gasto", lado: "abono" })), /categoría/);
  assert.throws(() => armarSolicitud(fd({ modo: "categorizar", categoria: "otro", nota: "abc", concepto_flujo: "x" })), /concepto/);
});
test("emparejar: un solo tipo de documento", () => {
  assert.throws(() => armarSolicitud(fd({ modo: "emparejar" })), /Elige/);
  assert.throws(() => armarSolicitud(fd({ modo: "emparejar", lado: "abono" }, [`venta_dia:${U}6`, `rappi_lote:${U}7:12345`])), /mismo tipo/);
  const r = armarSolicitud(fd({ modo: "emparejar", lado: "abono" }, [`rappi_lote:${U}7:12345`]));
  assert.deepEqual([r.args.p_tipo, r.args.p_concepto, r.args.p_documentos], ["cobro_rappi", "cobranza_rappi", [{ tipo: "rappi_lote", importacion: U + "7", lote: "12345" }]]);
});
```

`tests/bancaPanel.cjs` (copiar `cargar` de `tests/pagosBandeja.cjs`, añadiendo en `req`: `if(id==='next/navigation')return {useRouter:()=>({push(){}})};if(id.endsWith('/acciones')||id==='./acciones')return {guardarMovimiento(){},deshacerMovimiento(){}};`):

```js
const {PanelMovimiento}=cargar('app/banca/cuentas/[id]/PanelMovimiento.tsx');
const libre={tipo:'libre',elegido:'m',sugerencia:null,movimientos:[{id:'m',fecha:'2026-12-15',fila:1,descripcion:'SPEI QUESOS',referencia:'48213',cargo:100,abono:0}],proveedores:[{id:'p',nombre:'Quesos'}],proveedorSugerido:'p',proveedorBanco:null,facturas:[{id:'f',proveedor_id:'p',serie:null,folio:'77',uuid:null,saldo:100,vence_el:'2026-12-20'}],sucursales:[],candidatos:[]};
const pintar=(datos,edita=true)=>renderToStaticMarkup(React.createElement(PanelMovimiento,{datos,cuentaId:'c',edita,cerrar:'/banca/cuentas/c',volver:'',solicitud:'s'}));
test('panel: proveedor por CLABE preseleccionado y sus facturas',()=>{const h=pintar(libre);assert.match(h,/SPEI QUESOS/);assert.match(h,/Factura.*77|77/);assert.match(h,/la factura ya cuenta/);});
test('panel: avisa de un pago parecido a ±7 días, aunque sea de otro proveedor',()=>{const c=(fecha,monto)=>pintar({...libre,candidatos:[{clave:'pago:z',texto:'Harinas',fecha,monto}]});
 assert.match(c('2026-12-08',100),/Ya hay un pago.*Harinas/);assert.ok(!c('2026-12-07',100).includes('Ya hay un pago'));assert.ok(!c('2026-12-15',99).includes('Ya hay un pago'));});
test('panel: corporativo consulta sin formularios',()=>{assert.ok(!pintar(libre,false).includes('<form'));});
test('panel: lo hecho enlaza al pago y permite deshacer',()=>{const h=pintar({tipo:'hecho',movimientos:libre.movimientos,conciliacion:{id:'k',tipo:'gasto',concepto:'servicios',nota:'',diferencia:0,creado_en:'2026-12-16T00:00:00Z',pago_creado_id:'pg',factura_creada_id:'fx',perfiles:{nombre:'Ana'},banca_conciliacion_documentos:[]}});
 assert.match(h,/\/compras\/pagos\/pg/);assert.match(h,/\/compras\/facturas\/fx/);assert.match(h,/Deshacer/);});
```

- [ ] **Step 2:** `node --experimental-strip-types --test lib/banca/formulario.test.ts tests/bancaPanel.cjs` → FAIL.
- [ ] **Step 3: Implementar** `lib/banca/formulario.ts`:

```ts
/** Formulario del panel → llamada a la base (puro). La base vuelve a validar todo. */
import { categoria } from "./categorias.ts";
import { CONCEPTOS } from "./conciliacion.ts";

const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const txt = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const monto = (s: string) => { const n = Number(s.replace(/[$,\s]/g, "")); return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN; };
export type Solicitud = { rpc: "categorizar_banca" | "conciliar_banca"; args: Record<string, unknown> };

export function armarSolicitud(fd: FormData): Solicitud {
  const p_solicitud = txt(fd, "solicitud"), p_movimientos = txt(fd, "movimientos").split(",").filter(Boolean), lado = txt(fd, "lado"), nota = txt(fd, "nota");
  if (!UUID.test(p_solicitud) || !p_movimientos.length || p_movimientos.length > 200 || !p_movimientos.every((m) => UUID.test(m))) throw Error("Vuelve a abrir el movimiento.");
  if (txt(fd, "modo") === "emparejar") {
    const docs = fd.getAll("documento").map(String).map((d) => d.split(":"));
    if (!docs.length) throw Error("Elige con qué se empareja.");
    const tipo = docs[0][0];
    if (docs.some((d) => d[0] !== tipo)) throw Error("Elige documentos del mismo tipo.");
    const mapa: Record<string, [string, string]> = { pago: ["pago_proveedor", "proveedores"], venta_dia: ["cobro_tarjeta", "cobranza_tarjeta"], rappi_lote: ["cobro_rappi", "cobranza_rappi"] };
    if (!mapa[tipo] || docs.some((d) => !UUID.test(d[1] ?? ""))) throw Error("Vuelve a elegir los documentos.");
    const concepto = txt(fd, "concepto_flujo");
    return { rpc: "conciliar_banca", args: { p_solicitud, p_movimientos, p_tipo: mapa[tipo][0], p_concepto: CONCEPTOS.some((c) => c.clave === concepto) ? concepto : mapa[tipo][1],
      p_documentos: docs.map(([t, id, lote]) => (t === "rappi_lote" ? { tipo: t, importacion: id, lote } : { tipo: t, id })), p_nota: nota } };
  }
  const c = categoria(txt(fd, "categoria"));
  if (!c || (c.lado !== "ambos" && c.lado !== lado)) throw Error("Elige una categoría.");
  if (c.notaObligatoria && !nota) throw Error("Escribe una nota.");
  if (!c.crea) {
    const concepto = c.concepto ?? txt(fd, "concepto_flujo");
    if (!CONCEPTOS.some((x) => x.clave === concepto)) throw Error("Elige el concepto de flujo.");
    return { rpc: "conciliar_banca", args: { p_solicitud, p_movimientos, p_tipo: c.clave === "nomina" ? "nomina" : "sin_documento", p_concepto: concepto, p_documentos: [], p_nota: nota } };
  }
  const datos: Record<string, unknown> = { categoria: c.clave, nota };
  if (txt(fd, "proveedor")) datos.proveedor = txt(fd, "proveedor");
  if (c.clave === "pago_factura") {
    datos.aplicaciones = [...fd.entries()].filter(([k, v]) => k.startsWith("aplicar_") && String(v).trim()).map(([k, v]) => ({ factura_id: k.slice(8), monto: monto(String(v)) }));
    if ((datos.aplicaciones as { monto: number }[]).some((a) => !(a.monto > 0))) throw Error("Revisa el monto de cada factura.");
  } else {
    datos.sucursal = txt(fd, "sucursal");
    if (c.clave === "gasto") {
      const iva = txt(fd, "iva") ? monto(txt(fd, "iva")) : 0;
      if (!(iva >= 0)) throw Error("Revisa el IVA.");
      Object.assign(datos, { cuenta_pl: txt(fd, "cuenta_pl"), concepto: txt(fd, "concepto"), iva });
    } else if (txt(fd, "movimiento_iva")) datos.movimiento_iva = txt(fd, "movimiento_iva");
  }
  for (const k of ["otro_pago", "no_es_factura"]) if (txt(fd, k) === "si") datos[k] = true;
  return { rpc: "categorizar_banca", args: { p_solicitud, p_movimientos, p_datos: datos } };
}
```

`app/banca/cuentas/[id]/acciones.ts`:

```ts
"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { obtenerPerfil } from "@/lib/contexto";
import { leerCuentasBanca } from "@/app/banca/datos";
import { leerConciliacion } from "@/app/banca/sugerencias";
import { documentosRpc } from "@/lib/banca/conciliacion";
import { armarSolicitud } from "@/lib/banca/formulario";
import { leerFiltros, queryDe } from "@/lib/banca/lista";

const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export type EstadoPanel = { error?: string; pide?: "otro_pago" | "no_es_factura" };
async function admin() {
  const { supabase, perfil } = await obtenerPerfil();
  if (perfil.rol !== "admin") throw Error("Solo administración registra movimientos bancarios.");
  return supabase;
}
/** Regresa a la lista con sus filtros; `volver` se vuelve a leer para no aceptar direcciones ajenas. */
function regresar(fd: FormData, aviso: Record<string, string>): never {
  const cuenta = String(fd.get("cuenta") ?? "");
  for (const r of ["/banca", "/compras", "/finanzas"]) revalidatePath(r, "layout");
  if (!UUID.test(cuenta)) redirect("/banca");
  redirect(`/banca/cuentas/${cuenta}?${queryDe(leerFiltros(Object.fromEntries(new URLSearchParams(String(fd.get("volver") ?? "")))), aviso)}`);
}
const texto = (e: unknown) => (e instanceof Error ? e.message : "No se pudo guardar.");

export async function guardarMovimiento(_: EstadoPanel, fd: FormData): Promise<EstadoPanel> {
  try {
    const db = await admin(), s = armarSolicitud(fd);
    const { error } = await db.rpc(s.rpc, s.args);
    if (error) return { error: error.message, pide: error.hint === "otro_pago" || error.hint === "no_es_factura" ? error.hint : undefined };
  } catch (e) { return { error: texto(e) }; }
  regresar(fd, { ok: "Movimiento guardado." });
}
export async function deshacerMovimiento(_: EstadoPanel, fd: FormData): Promise<EstadoPanel> {
  try {
    const db = await admin();
    const { error } = await db.rpc("anular_conciliacion", { p_id: String(fd.get("id") ?? ""), p_motivo: String(fd.get("motivo") ?? "") });
    if (error) return { error: error.message };
  } catch (e) { return { error: texto(e) }; }
  regresar(fd, { ok: "Se deshizo; el movimiento vuelve a estar sin categorizar." });
}
/** Confirma las coincidencias exactas del rango visible. Solo empareja; nunca crea registros. */
export async function confirmarExactas(fd: FormData) {
  let aviso: Record<string, string>;
  try {
    const db = await admin(), f = leerFiltros({ desde: String(fd.get("rango_desde")), hasta: String(fd.get("rango_hasta")) });
    const cuenta = (await leerCuentasBanca(db)).find((c) => c.id === fd.get("cuenta"));
    if (!cuenta || !f.desde || !f.hasta) throw Error("Recarga la lista.");
    const { sugerencias } = await leerConciliacion(db, cuenta, f.desde, f.hasta);
    let n = 0; const fallas: string[] = [];
    for (const s of sugerencias.filter((x) => x.exacta)) {
      const r = await db.rpc("conciliar_banca", { p_solicitud: randomUUID(), p_movimientos: s.movimientos, p_tipo: s.tipo, p_concepto: s.concepto, p_documentos: documentosRpc(s.documentos), p_nota: s.nota });
      if (r.error) fallas.push(r.error.message); else n++;
    }
    aviso = fallas.length ? { error: `${n} confirmadas; ${fallas.length} no: ${fallas[0]}` } : { ok: `${n} coincidencias confirmadas.` };
  } catch (e) { aviso = { error: texto(e) }; }
  regresar(fd, aviso);
}
```

`PanelMovimiento.tsx` (campos controlados: React limpia los no controlados al terminar una acción, y la especificación pide conservar lo capturado):

```tsx
"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { BotonEnviar } from "@/components/BotonEnviar";
import { fechaMX, fechaTexto, pesos } from "@/lib/formato";
import { categoriaDeConcepto, categoriasDe, frasePrevia, type Categoria } from "@/lib/banca/categorias";
import { CONCEPTOS } from "@/lib/banca/conciliacion";
import { CUENTAS_GASTO, CUENTAS_MEMO, NOMBRE_CUENTA } from "@/lib/finanzas/cuentas";
import { nombreFactura } from "@/lib/compras/facturas";
import { deshacerMovimiento, guardarMovimiento, type EstadoPanel } from "./acciones";
import type { DatosPanel } from "./datos";
import styles from "./cuenta.module.css";

type Props = { datos: DatosPanel; cuentaId: string; edita: boolean; cerrar: string; volver: string; solicitud: string };
const suma = (ns: number[]) => Math.round(ns.reduce((a, b) => a + b, 0) * 100) / 100;
const num = (s: string) => Number(s.replace(/[$,\s]/g, "")) || 0;

export function PanelMovimiento(p: Props) {
  const router = useRouter(), titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titulo.current?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") router.push(p.cerrar, { scroll: false }); };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [router, p.cerrar]);
  const neto = suma(p.datos.movimientos.map((m) => m.abono - m.cargo));
  return <aside className={styles.panel} aria-label="Movimiento">
    <header className={styles.panelCabecera}><h2 ref={titulo} tabIndex={-1}>{pesos(neto)}</h2><Link href={p.cerrar} scroll={false} className="boton boton-secundario boton-compacto">Cerrar</Link></header>
    <ul className={styles.movimientos}>{p.datos.movimientos.map((m) => <li key={m.id}><span>{fechaTexto(m.fecha)} · {m.descripcion}{m.referencia.length > 1 && <small> · ref. {m.referencia}</small>}</span><strong>{pesos(m.abono - m.cargo)}</strong></li>)}</ul>
    {p.datos.tipo === "hecho" ? <Hecho {...p} datos={p.datos} /> : p.edita ? <Formulario {...p} datos={p.datos} /> : <p>Sin categorizar.</p>}
  </aside>;
}

function Hecho({ datos, edita, cuentaId, volver }: Props & { datos: Extract<DatosPanel, { tipo: "hecho" }> }) {
  const c = datos.conciliacion, [estado, accion] = useActionState<EstadoPanel, FormData>(deshacerMovimiento, {}), [motivo, setMotivo] = useState("");
  const pagos = c.banca_conciliacion_documentos.filter((d) => d.pago_id);
  return <>
    <dl className="tarjeta-datos">
      <dt>Concepto</dt><dd>{CONCEPTOS.find((x) => x.clave === c.concepto)?.nombre ?? c.concepto}</dd>
      {c.pago_creado_id && <><dt>Pago</dt><dd><Link href={`/compras/pagos/${c.pago_creado_id}`}>Ver el pago creado</Link></dd></>}
      {c.factura_creada_id && <><dt>Gasto</dt><dd><Link href={`/compras/facturas/${c.factura_creada_id}`}>Ver el gasto creado</Link></dd></>}
      {!c.pago_creado_id && pagos.map((d) => <div key={d.pago_id}><dt>Emparejado con</dt><dd><Link href={`/compras/pagos/${d.pago_id}`}>Pago de {pesos(Math.abs(Number(d.monto)))}</Link></dd></div>)}
      {c.banca_conciliacion_documentos.filter((d) => !d.pago_id).map((d, i) => <div key={i}><dt>Emparejado con</dt><dd>{d.lote ? `Paidlot ${d.lote}` : d.ventas_dia ? `Venta del ${fechaTexto(d.ventas_dia.fecha)}` : "Nómina"}{d.monto != null && ` · ${pesos(Number(d.monto))}`}</dd></div>)}
      {Number(c.diferencia ?? 0) !== 0 && <><dt>Diferencia</dt><dd>{pesos(Number(c.diferencia))}</dd></>}
      {c.nota && <><dt>Nota</dt><dd>{c.nota}</dd></>}
      <dt>Registró</dt><dd>{c.perfiles?.nombre ?? "Administración"} · {fechaTexto(fechaMX(c.creado_en))}</dd>
    </dl>
    {edita && <details><summary>Deshacer</summary><form action={accion} className="formulario">
      <input type="hidden" name="id" value={c.id} /><input type="hidden" name="cuenta" value={cuentaId} /><input type="hidden" name="volver" value={volver} />
      <p>{c.factura_creada_id ? "Se anula el pago y se cancela el gasto. Si ya tiene CFDI, la factura se conserva por pagar." : c.pago_creado_id ? "Se anula el pago y la factura recupera su saldo." : "Solo se separa; no se borra ningún documento."}</p>
      <label className="campo">Motivo<input name="motivo" required minLength={5} maxLength={1000} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>
      {estado.error && <p role="alert" className="aviso aviso-error">{estado.error}</p>}
      <BotonEnviar className="boton boton-alerta" pendiente="Deshaciendo…">Deshacer</BotonEnviar>
    </form></details>}
  </>;
}

function Formulario({ datos, cuentaId, volver, solicitud }: Props & { datos: Extract<DatosPanel, { tipo: "libre" }> }) {
  const s = datos.sugerencia;
  const [estado, accion] = useActionState<EstadoPanel, FormData>(guardarMovimiento, {});
  const claves = (s?.documentos ?? []).map((d) => (d.tipo === "rappi_lote" ? `rappi_lote:${d.importacionId}:${d.lote}` : `${d.tipo}:${d.id}`));
  const [modo, setModo] = useState(claves.length ? "emparejar" : "categorizar"), [marcados, setMarcados] = useState(claves), [buscar, setBuscar] = useState("");
  // Categorizar junta solo grupos sin documento (comisión + IVA, nómina); si no, trabaja con el movimiento que se tocó.
  const [juntos, setJuntos] = useState(!claves.length);
  const movs = modo === "categorizar" && !juntos ? datos.movimientos.filter((m) => m.id === datos.elegido) : datos.movimientos;
  const neto = suma(movs.map((m) => m.abono - m.cargo)), total = Math.abs(neto), lado: "cargo" | "abono" = neto < 0 ? "cargo" : "abono", defs = categoriasDe(lado);
  const provInicial = datos.proveedorSugerido ?? "";
  const [elegida, setElegida] = useState<Categoria>(s && !claves.length ? (s.tipo === "comision_bancaria" ? "comision_bancaria" : categoriaDeConcepto(s.concepto)) : "pago_factura");
  // Al separar un grupo puede cambiar de cargo a abono: la categoría siempre es una de su lado.
  const cat = defs.some((c) => c.clave === elegida) ? elegida : defs[0].clave;
  const [v, setV] = useState({ proveedor: provInicial, sucursal: "", cuenta_pl: "", concepto: "", iva: "", nota: s?.tipo === "comision_bancaria" ? "" : s?.nota ?? "", concepto_flujo: s?.concepto ?? "otros_operacion" });
  const [montos, setMontos] = useState<Record<string, string>>({});
  const pon = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const esComision = cat === "comision_bancaria", cargo = total;
  const iva = esComision ? (juntos ? movs.find((m) => m.id === s?.movimientoIva)?.cargo ?? 0 : 0) : cat === "gasto" ? num(v.iva) : 0;
  const facturas = datos.facturas.filter((f) => f.proveedor_id === v.proveedor), aplicado = suma(facturas.map((f) => num(montos[f.id] ?? "")));
  const visibles = datos.candidatos.filter((c) => marcados.includes(c.clave) || `${c.texto} ${c.fecha ?? ""} ${c.monto.toFixed(2)}`.toLowerCase().includes(buscar.trim().toLowerCase().replace(/[$,]/g, "")))
    .sort((a, b) => Number(marcados.includes(b.clave)) - Number(marcados.includes(a.clave)) || Math.abs(a.monto - total) - Math.abs(b.monto - total)).slice(0, 40);
  const elegido = suma(datos.candidatos.filter((c) => marcados.includes(c.clave)).map((c) => c.monto));
  // Con tarjeta, el depósito es la venta bruta; las comisiones del grupo no cuentan en la diferencia.
  const contra = marcados[0]?.startsWith("venta_dia") ? suma(datos.movimientos.map((m) => m.abono)) : total, diferencia = suma([contra, -elegido]);
  const dias = (f: string) => Math.abs(Date.parse(f) - Date.parse(datos.movimientos[0].fecha)) / 86400000;
  const parecido = ["pago_factura", "gasto", "comision_bancaria"].includes(cat) ? datos.candidatos.find((c) => c.clave.startsWith("pago:") && c.fecha && c.monto === total && dias(c.fecha) <= 7) : undefined;
  const proveedor = (etiqueta: string) => <label className="campo">{etiqueta}<select name="proveedor" required value={v.proveedor} onChange={pon("proveedor")}><option value="">Elige…</option>{datos.proveedores.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select><small><Link href="/compras/proveedores/nuevo">Agregar un proveedor</Link></small></label>;
  const nota = (obligatoria: boolean) => <label className="campo">{obligatoria ? "Nota" : "Nota (opcional)"}<input name="nota" maxLength={800} required={obligatoria} value={v.nota} onChange={pon("nota")} /></label>;
  return <form action={accion} className="formulario">
    <input type="hidden" name="solicitud" value={solicitud} /><input type="hidden" name="cuenta" value={cuentaId} /><input type="hidden" name="volver" value={volver} />
    <input type="hidden" name="modo" value={modo} /><input type="hidden" name="lado" value={lado} /><input type="hidden" name="movimientos" value={movs.map((m) => m.id).join(",")} />
    <div className="segmentos" role="group" aria-label="Qué hacer">{["emparejar", "categorizar"].map((m) => <button key={m} type="button" aria-pressed={modo === m} onClick={() => setModo(m)}>{m === "emparejar" ? "Emparejar" : "Categorizar"}</button>)}</div>
    {modo === "emparejar" ? <>
      <label className="campo">Buscar por nombre, fecha o monto<input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} /></label>
      {!visibles.length && <p>No hay documentos disponibles. Prueba con Categorizar.</p>}
      <ul className={styles.opciones}>{visibles.map((c) => <li key={c.clave}><label><input type="checkbox" name="documento" value={c.clave} checked={marcados.includes(c.clave)} onChange={(e) => setMarcados(e.target.checked ? [...marcados, c.clave] : marcados.filter((x) => x !== c.clave))} /><span>{c.texto}{c.fecha && <small> · {fechaTexto(c.fecha)}</small>}</span><strong>{pesos(c.monto)}</strong></label></li>)}</ul>
      <input type="hidden" name="concepto_flujo" value={claves.length && marcados[0] === claves[0] ? s!.concepto : ""} />
      <p className={styles.previa}>Elegido {pesos(elegido)} de {pesos(contra)} · diferencia {pesos(diferencia)}</p>
      {nota(marcados.length > 0 && diferencia !== 0)}
    </> : <>
      <label className="campo">Categoría<select name="categoria" value={cat} onChange={(e) => setElegida(e.target.value as Categoria)}>{defs.map((c) => <option key={c.clave} value={c.clave}>{c.nombre}</option>)}</select></label>
      {datos.movimientos.length > 1 && <label><input type="checkbox" checked={juntos} onChange={(e) => setJuntos(e.target.checked)} /> Registrar juntos los {datos.movimientos.length} movimientos</label>}
      {cat === "pago_factura" && <>{proveedor("Proveedor")}
        {v.proveedor && !facturas.length && <p>No tiene facturas pendientes de esta razón social.</p>}
        <ul className={styles.opciones}>{facturas.map((f) => <li key={f.id}><label><input type="checkbox" checked={!!montos[f.id]} onChange={(e) => setMontos({ ...montos, [f.id]: e.target.checked ? String(Math.min(Number(f.saldo), Math.max(0.01, suma([cargo, -aplicado])))) : "" })} /><span>{nombreFactura(f)}<small> · vence {fechaTexto(f.vence_el)} · saldo {pesos(Number(f.saldo))}</small></span></label>
          {montos[f.id] && <input aria-label={`Monto para ${nombreFactura(f)}`} name={`aplicar_${f.id}`} inputMode="decimal" value={montos[f.id]} onChange={(e) => setMontos({ ...montos, [f.id]: e.target.value })} />}</li>)}</ul>
        <p className={styles.previa}>Aplicado {pesos(aplicado)} de {pesos(cargo)}</p></>}
      {cat === "gasto" && <>{proveedor("Proveedor")}
        <label className="campo">Cuenta del P&amp;L<select name="cuenta_pl" required value={v.cuenta_pl} onChange={pon("cuenta_pl")}><option value="">Elige…</option>{[...CUENTAS_GASTO, ...CUENTAS_MEMO].map((c) => <option key={c} value={c}>{NOMBRE_CUENTA[c]}</option>)}</select></label>
        <label className="campo">Concepto<input name="concepto" required minLength={3} maxLength={300} value={v.concepto} onChange={pon("concepto")} /></label>
        <label className="campo">IVA incluido (opcional)<input name="iva" inputMode="decimal" value={v.iva} onChange={pon("iva")} /></label></>}
      {esComision && <>{datos.proveedorBanco && !v.proveedor ? null : proveedor("Proveedor del banco")}{juntos && s?.movimientoIva && <input type="hidden" name="movimiento_iva" value={s.movimientoIva} />}</>}
      {(cat === "gasto" || esComision) && <label className="campo">Sucursal<select name="sucursal" value={v.sucursal} onChange={pon("sucursal")}><option value="">Oficina</option>{datos.sucursales.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>}
      {cat === "otro" && <label className="campo">Concepto de flujo<select name="concepto_flujo" value={v.concepto_flujo} onChange={pon("concepto_flujo")}>{CONCEPTOS.map((c) => <option key={c.clave} value={c.clave}>{c.nombre}</option>)}</select></label>}
      {parecido && <p className="aviso">Ya hay un pago de {pesos(parecido.monto)} a {parecido.texto} del {fechaTexto(parecido.fecha!)}. <button type="button" className="boton boton-secundario boton-compacto" onClick={() => { setMarcados([parecido.clave]); setModo("emparejar"); }}>Emparejar con ese pago</button></p>}
      {nota(!!defs.find((c) => c.clave === cat)?.notaObligatoria || estado.pide === "otro_pago")}
      <p className={styles.previa}>{frasePrevia({ categoria: cat, total: cargo, iva, cuenta: v.cuenta_pl || null })}</p>
    </>}
    {estado.error && <p role="alert" className="aviso aviso-error">{estado.error}</p>}
    {estado.pide && modo === "categorizar" && <Confirmaciones pide={estado.pide} />}
    <BotonEnviar>Guardar</BotonEnviar>
  </form>;
}
/** Conserva la primera confirmación si la base pide después la segunda. */
function Confirmaciones({ pide }: { pide: "otro_pago" | "no_es_factura" }) {
  const [si, setSi] = useState({ otro_pago: false, no_es_factura: false });
  return <>{(["otro_pago", "no_es_factura"] as const).filter((k) => k === pide || si[k]).map((k) =>
    <label key={k}><input type="checkbox" name={k} value="si" checked={si[k]} onChange={(e) => setSi({ ...si, [k]: e.target.checked })} /> {k === "otro_pago" ? "Es otro pago" : "No es esta factura"}</label>)}</>;
}
```

- [ ] **Step 4:** correr el paso 2 y `npm run typecheck` → PASS. Agregar ambas pruebas a `package.json`.
- [ ] **Step 5: Commit** `feat(banca): panel para emparejar y categorizar`.

---

### Task 6: Páginas, redirecciones y retiro de lo anterior

**Files:**
- Create: `app/banca/cuentas/[id]/page.tsx`, `app/banca/cuentas/[id]/Lista.tsx`, `app/banca/cuentas/[id]/cuenta.module.css`, `lib/banca/rutas.ts`, `lib/banca/rutas.test.ts`
- Modify: `app/banca/page.tsx`, `app/banca/importar/page.tsx`, `app/finanzas/flujo/page.tsx`, `lib/migas.ts`, `package.json`
- Delete: `app/banca/Banregio.tsx`, `app/banca/conciliacion/Panel.tsx`, `app/banca/conciliacion/acciones.ts`

**Interfaces:**
- Consumes: `leerLista`, `leerPanel`, `PanelMovimiento`, `confirmarExactas`, `pendientesPorCuenta`.
- Produces: `rutaAnterior(q, cuentas, cuentaDeImportacion): string | null`.

- [ ] **Step 1: Prueba que falla** — `lib/banca/rutas.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { rutaAnterior } from "./rutas.ts";
const c = [{ id: "a" }, { id: "b" }];
test("direcciones anteriores llegan a su cuenta con fechas", () => {
  assert.equal(rutaAnterior({ vista: "conciliacion", cuenta: "b", desde: "2026-12-01", hasta: "2026-12-20" }, c, null), "/banca/cuentas/b?desde=2026-12-01&hasta=2026-12-20");
  assert.equal(rutaAnterior({ vista: "banregio", importacion: "i" }, c, "b"), "/banca/cuentas/b?pestana=todos");
});
test("sin cuenta conocida: la única o el inicio de Banca; otras vistas no redirigen", () => {
  assert.equal(rutaAnterior({ vista: "banregio", cuenta: "zz" }, [{ id: "a" }], null), "/banca/cuentas/a?pestana=todos");
  assert.equal(rutaAnterior({ vista: "conciliacion" }, c, null), "/banca");
  assert.equal(rutaAnterior({ vista: "rappi" }, c, null), null);
  assert.equal(rutaAnterior({}, c, null), null);
});
```

- [ ] **Step 2:** correrla → FAIL.
- [ ] **Step 3: Implementar** `lib/banca/rutas.ts`:

```ts
/** Direcciones de antes de las cuentas (`?vista=banregio|conciliacion`) → su lugar actual. */
export function rutaAnterior(q: Record<string, string | undefined>, cuentas: readonly { id: string }[], cuentaDeImportacion: string | null): string | null {
  if (q.vista !== "banregio" && q.vista !== "conciliacion") return null;
  const id = [cuentaDeImportacion, q.cuenta].find((x) => cuentas.some((c) => c.id === x)) ?? (cuentas.length === 1 ? cuentas[0].id : null);
  if (!id) return "/banca";
  const p = new URLSearchParams();
  if (q.vista === "banregio") p.set("pestana", "todos");
  for (const k of ["desde", "hasta"]) if (q[k]) p.set(k, q[k]!);
  return `/banca/cuentas/${id}${p.size ? `?${p}` : ""}`;
}
```

`Lista.tsx`:

```tsx
import Link from "next/link";
import { fechaTexto, pesos } from "@/lib/formato";
import type { Renglon } from "@/lib/banca/lista";
import styles from "./cuenta.module.css";
const TONO: Record<Renglon["estado"], string | undefined> = { Coincidencia: "info", Reconocido: "aviso", "Sin categorizar": undefined, Emparejado: "exito", Categorizado: "exito" };
export function Lista({ filas, elegido, enlace }: { filas: Renglon[]; elegido: string | null; enlace: (id: string) => string }) {
  return <ul className={styles.lista}>{filas.map((f) => <li key={f.id}><Link href={enlace(f.id)} scroll={false} aria-current={elegido && f.movimientos.includes(elegido) ? "true" : undefined}>
    <span className={styles.texto}>{f.descripcion}<small>{fechaTexto(f.fecha)}{f.referencia.length > 1 && ` · ref. ${f.referencia}`}{f.movimientos.length > 1 && ` · ${f.movimientos.length} movimientos`}</small></span>
    <span className={styles.importe}><strong>{pesos(f.importe)}</strong><span className="insignia" data-tono={TONO[f.estado]}>{f.estado}</span></span>
  </Link></li>)}</ul>;
}
```

`page.tsx`:

```tsx
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Aviso } from "@/components/Aviso";
import { BotonEnviar } from "@/components/BotonEnviar";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { EstadoVacio } from "@/components/EstadoVacio";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaTexto, pesos } from "@/lib/formato";
import { BASE } from "@/lib/ruta";
import { leerFiltros, PESTANAS, POR_PAGINA, queryDe } from "@/lib/banca/lista";
import { leerCuentasBanca, pendientesPorCuenta } from "../../datos";
import { confirmarExactas } from "./acciones";
import { leerLista, leerPanel } from "./datos";
import { Lista } from "./Lista";
import { PanelMovimiento } from "./PanelMovimiento";
import styles from "./cuenta.module.css";

const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const NOMBRE = { pendientes: "Sin categorizar", categorizados: "Categorizados", todos: "Todos" };
type Importacion = { id: string; archivo: string; primera_fecha: string; ultima_fecha: string; nuevos: number; repetidos: number; saldo_final: number };

export default async function CuentaBancaria({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ id }, q] = await Promise.all([params, searchParams]);
  const { supabase, perfil } = await obtenerPerfil();
  const cuenta = UUID.test(id) ? (await leerCuentasBanca(supabase)).find((c) => c.id === id) : undefined;
  if (!cuenta) notFound();
  const edita = perfil.rol === "admin", f = leerFiltros(q), mov = q.mov && UUID.test(q.mov) ? q.mov : null;
  const [lista, pendientes, panel, historial] = await Promise.all([leerLista(supabase, cuenta, f), pendientesPorCuenta(supabase, [id]), mov ? leerPanel(supabase, cuenta, mov) : null,
    supabase.from("banca_importaciones").select("id,archivo,primera_fecha,ultima_fecha,nuevos,repetidos,saldo_final").eq("cuenta_id", id).order("creado_en", { ascending: false }).limit(20).returns<Importacion[]>()]);
  if (historial.error) throw Error("No se pudo consultar el historial de importaciones.");
  const filtros = { ...f, pagina: lista.pagina }, base = `/banca/cuentas/${id}`;
  const url = (x: Partial<typeof f> = {}, extra: Record<string, string> = {}) => { const s = queryDe({ ...filtros, ...x }, extra); return s ? `${base}?${s}` : base; };
  return <div className={styles.pagina}>
    <EncabezadoPagina titulo={`${cuenta.razon_social} · Banregio ••${cuenta.numero.slice(-4)}`} descripcion={cuenta.saldo_final === null ? "Sin saldo reportado" : `Saldo en banco ${pesos(Number(cuenta.saldo_final))}${cuenta.ultima_fecha ? ` al ${fechaTexto(cuenta.ultima_fecha)}` : ""}`} acciones={edita && <Link className="boton" href="/banca/importar">Importar Excel</Link>} />
    <Aviso ok={q.ok} error={q.error} />
    <nav className="segmentos" aria-label="Movimientos">{PESTANAS.map((p) => <Link key={p} href={url({ pestana: p, pagina: 1 })} aria-current={f.pestana === p ? "page" : undefined}>{NOMBRE[p]}{p === "pendientes" && ` · ${pendientes.get(id) ?? 0}`}</Link>)}</nav>
    <form className="barra-filtros" role="search">
      {f.pestana !== "pendientes" && <input type="hidden" name="pestana" value={f.pestana} />}
      <label className="campo">Desde<input type="date" name="desde" defaultValue={f.desde} /></label><label className="campo">Hasta<input type="date" name="hasta" defaultValue={f.hasta} /></label>
      <label className="campo">Buscar<input type="search" name="q" defaultValue={f.q} placeholder="Descripción o referencia" maxLength={100} /></label>
      <button className="boton boton-secundario">Filtrar</button>
    </form>
    {f.desde && f.hasta && f.desde > f.hasta && <p role="alert" className="aviso aviso-error">La fecha inicial debe ser anterior a la final.</p>}
    {edita && lista.exactas > 0 && lista.rango && <form action={confirmarExactas}>
      <input type="hidden" name="cuenta" value={id} /><input type="hidden" name="volver" value={queryDe(filtros)} /><input type="hidden" name="rango_desde" value={lista.rango.desde} /><input type="hidden" name="rango_hasta" value={lista.rango.hasta} />
      <BotonEnviar className="boton boton-secundario" pendiente="Confirmando…">Confirmar {String(lista.exactas)} exactas</BotonEnviar></form>}
    <div className={styles.columnas} data-panel={panel ? "si" : undefined}>
      <div>{lista.filas.length ? <Lista filas={lista.filas} elegido={mov} enlace={(m) => url({}, { mov: m })} /> : <EstadoVacio icono="ok" titulo={f.q || f.desde || f.hasta ? "Sin movimientos con estos filtros" : "Todo categorizado"} descripcion="Cambia los filtros o importa otro reporte." />}
        {lista.total > POR_PAGINA && <nav className="acciones" aria-label="Páginas">{lista.pagina > 1 && <Link href={url({ pagina: lista.pagina - 1 })}>← Anterior</Link>}<span>Página {lista.pagina} de {Math.ceil(lista.total / POR_PAGINA)}</span>{lista.pagina * POR_PAGINA < lista.total && <Link href={url({ pagina: lista.pagina + 1 })}>Siguiente →</Link>}</nav>}</div>
      {panel && <PanelMovimiento key={mov} datos={panel} cuentaId={id} edita={edita} cerrar={url()} volver={queryDe(filtros)} solicitud={randomUUID()} />}
      {mov && !panel && <p role="alert" className="aviso aviso-error">Ese movimiento no es de esta cuenta.</p>}
    </div>
    <details><summary>Historial de importaciones · últimas 20</summary><ul className={styles.movimientos}>{(historial.data ?? []).map((i) => <li key={i.id}><span>{i.archivo}<small> · {fechaTexto(i.primera_fecha)} a {fechaTexto(i.ultima_fecha)} · {i.nuevos} nuevos, {i.repetidos} repetidos</small></span><a href={`${BASE}/banca/importaciones/${i.id}/archivo`}>Descargar Excel</a></li>)}</ul></details>
  </div>;
}
```

`cuenta.module.css`:

```css
.pagina { max-width: 1400px; margin-inline: auto; display: grid; gap: 16px; }
.columnas { display: grid; gap: 16px; align-items: start; grid-template-columns: minmax(0, 1fr); }
.columnas[data-panel] { grid-template-columns: minmax(0, 1fr) minmax(320px, 420px); }
.lista, .opciones, .movimientos { list-style: none; margin: 0; padding: 0; }
.lista { border: 1px solid var(--linea); border-radius: 12px; background: var(--superficie); overflow: hidden; }
.lista li + li, .opciones li + li, .movimientos li + li { border-top: 1px solid var(--linea); }
.lista a { display: flex; justify-content: space-between; gap: 12px; padding: 12px 14px; color: var(--tinta); text-decoration: none; }
.lista a:hover { background: var(--papel-2); }
.lista a[aria-current] { background: var(--accion-suave); }
.texto { min-width: 0; overflow-wrap: anywhere; }
.texto small { display: block; color: var(--tinta-2); margin-top: 2px; }
.importe { display: grid; justify-items: end; gap: 4px; white-space: nowrap; }
.panel { position: sticky; top: 16px; max-height: calc(100dvh - 32px); overflow-y: auto; border: 1px solid var(--linea); border-radius: 12px; background: var(--superficie); padding: 16px; display: grid; gap: 14px; }
.panelCabecera { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.panelCabecera h2 { margin: 0; outline: none; }
.movimientos li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; padding: 8px 0; overflow-wrap: anywhere; }
.opciones li { padding: 8px 0; display: grid; gap: 6px; }
.opciones label { display: flex; gap: 8px; align-items: baseline; min-height: 32px; }
.opciones label span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.previa { background: var(--papel-2); border-radius: 8px; padding: 10px 12px; margin: 0; }
@media (max-width: 900px) {
  .columnas[data-panel] { grid-template-columns: minmax(0, 1fr); }
  .panel { position: fixed; inset: 0; z-index: 50; max-height: none; border: 0; border-radius: 0; }
}
```

`app/banca/page.tsx`: al inicio, después de leer cuentas,

```tsx
  let deImportacion: string | null = null;
  if (q.importacion && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(q.importacion))
    deImportacion = (await supabase.from("banca_importaciones").select("cuenta_id").eq("id", q.importacion).maybeSingle<{ cuenta_id: string }>()).data?.cuenta_id ?? null;
  const destino = rutaAnterior(q, cuentas, deImportacion);
  if (destino) redirect(destino);
```

Quitar `banregio` de `FUENTES`, los tres indicadores, la barra de pestañas, el aviso y «Del cobro al depósito». Sin `vista` se muestra:

```tsx
    <section aria-label="Cuentas bancarias" className={styles.tarjetas}>{cuentas.map((c) => <Link key={c.id} className={styles.fuente} href={`/banca/cuentas/${c.id}`}>
      <div className={styles.tituloFuente}><Icono nombre="banco" /><h2>{c.razon_social}</h2></div><span>Banregio ••{c.numero.slice(-4)}</span>
      <p><strong>{c.saldo_final === null ? "Sin saldo" : pesos(Number(c.saldo_final))}</strong>{c.ultima_fecha && <> · al {fechaTexto(c.ultima_fecha)}</>}</p>
      <div className={styles.estado}>{pendientes.get(c.id) ? `${pendientes.get(c.id)} sin categorizar` : "Todo categorizado"}</div></Link>)}</section>
    {!cuentas.length && <EstadoVacio icono="banco" titulo="Importa tu primer reporte" descripcion="Sube el Excel de Banregio para dar de alta la cuenta y ver sus movimientos." />}
    <h2>Plataformas por liquidar</h2>
```

seguido de las tarjetas `FUENTES` actuales. Con `vista=rappi|netpay|dlocal` se conserva su contenido, con enlace «← Banca». El encabezado lleva «Importar Excel» si es admin. `EstadoVacio` y `fechaTexto` se importan.

`app/banca/importar/page.tsx`: `redirect("/banca")` y enlace «Volver a Banca» a `/banca`. `app/finanzas/flujo/page.tsx`: el enlace usa `cuentas.length === 1 ? \`/banca/cuentas/${cuentas[0].id}?${new URLSearchParams({ desde, hasta: d.mes.hasta })}\` : "/banca"` y dice «Categorizar en Banca →». `lib/migas.ts`: `{ patron: "/banca/cuentas/:id", texto: "Cuenta bancaria" }`. En `layout.tsx` el detalle dice «Cuentas y plataformas».

- [ ] **Step 4:** agregar `lib/banca/rutas.test.ts` a `package.json`; `npm run typecheck && npm run build` y `git grep -n "vista=banregio\|vista=conciliacion\|banca/Banregio" app lib` → sin errores ni usos.
- [ ] **Step 5: Commit** `feat(banca): cuentas y movimientos con panel, como Zoho Books`.

---

### Task 7: Compras, P&L y documentación

**Files:**
- Modify: `lib/finanzas/duplicados.ts`, `lib/finanzas/duplicados.test.ts`, `app/finanzas/datos.ts`, `app/compras/pagos/acciones.ts`, `app/compras/pagos/nuevo/page.tsx`, `app/compras/pagos/nuevo/FormPago.tsx`, `app/compras/pagos/[id]/page.tsx`, `docs/banca-conciliacion.md`, `docs/tecnica/corrida-pagos.md`

**Interfaces:**
- Consumes: `banca_conciliaciones.pago_creado_id`, `factura_creada_id`; hint `otro_pago`.
- Produces: `DocumentoCuenta.comisionBanca?: boolean`.

- [ ] **Step 1: Prueba que falla** en `duplicados.test.ts`:

```ts
test("comisiones creadas desde Banca no se avisan entre sí, pero sí contra el CFDI del banco", () => {
  const a = doc("BANCO 1", ["otros"], { comisionBanca: true }), b = doc("BANCO 2", ["otros"], { comisionBanca: true });
  assert.deepEqual(documentosDuplicados([a, b]), []);
  assert.deepEqual(documentosDuplicados([a, b, doc("CFDI-9", ["otros"])])[0].documentos, ["BANCO 1", "BANCO 2", "CFDI-9"]);
});
```

- [ ] **Step 2:** correrla → FAIL.
- [ ] **Step 3: Implementar.** En `duplicados.ts`: `comisionBanca?: boolean` en el tipo; cada grupo lleva `otros: boolean` (inicia en `false`, y `g.otros ||= !d.comisionBanca` por documento) y el filtro final es `g.ids.size > 1 && g.otros`.

En `app/finanzas/datos.ts`, después de leer las facturas:

```ts
  // Sin la migración de categorizar no hay comisiones de Banca: el P&L sigue igual.
  const comisiones = await leerTodo<{ factura_creada_id: string }>((d, h) => supabase.from("banca_conciliaciones").select("factura_creada_id")
    .eq("tipo", "comision_bancaria").is("anulada_en", null).order("id").range(d, h).returns<{ factura_creada_id: string }[]>()).catch(() => []);
  const comisionesBanca = new Set(comisiones.map((c) => c.factura_creada_id));
```

y en `avisoDuplicados`: `comisionBanca: comisionesBanca.has(x.id)`.

En `registrarPago`: agregar a `p_datos` `...(fd.get("otro_pago") === "si" ? { otro_pago: true, nota_otro_pago: String(fd.get("nota_otro_pago") ?? "").trim() } : {})`; en el error, `volver(error.hint === "otro_pago" ? \`${ruta}&confirmar=otro_pago\` : ruta, "error", error.message)`. `nuevo/page.tsx` lee `confirmar` y pasa `pideOtroPago={confirmar === "otro_pago"}`. `FormPago` recibe `pideOtroPago?: boolean` y, después del comprobante, muestra:

```tsx
          {pideOtroPago && banco && <div className="campo"><label><input type="checkbox" name="otro_pago" value="si" required /> Es otro pago, distinto del que ya registró Banca</label>
            <label htmlFor="nota_otro_pago">¿Por qué es otro?</label><input id="nota_otro_pago" name="nota_otro_pago" required minLength={5} maxLength={500} /></div>}
```

En `app/compras/pagos/[id]/page.tsx`:

```ts
  const { data: banca } = await supabase.from("banca_conciliacion_documentos").select("banca_conciliaciones!inner(cuenta_id,pago_creado_id,banca_conciliacion_movimientos(movimiento_id))").eq("pago_id", id).eq("activa", true)
    .maybeSingle<{ banca_conciliaciones: { cuenta_id: string; pago_creado_id: string | null; banca_conciliacion_movimientos: { movimiento_id: string }[] } }>();
  const enBanca = banca ? `/banca/cuentas/${banca.banca_conciliaciones.cuenta_id}?pestana=todos&mov=${banca.banca_conciliaciones.banca_conciliacion_movimientos[0]?.movimiento_id}` : null;
```

En los datos: `{enBanca && <><dt>Banco</dt><dd><Link href={enBanca}>{banca!.banca_conciliaciones.pago_creado_id ? "Registrado desde Banca" : "Emparejado en Banca"} · ver movimiento</Link></dd></>}`; el bloque «Anular el pago» se muestra solo con `edita && !enBanca`.

Reescribir `docs/banca-conciliacion.md` con: pantallas, tabla de categorías de la especificación §3, candados, deshacer y activación (migración → prueba → integrar PR → elegir el proveedor del banco). En `corrida-pagos.md`, un renglón sobre el candado `otro_pago`.

- [ ] **Step 4: Verificación completa:** `npm test && npm run typecheck && npm run build` → todo pasa. Anotar en el PR cualquier falla que ya exista en `origin/main`.
- [ ] **Step 5: Commit** `feat(banca): enlazar Compras y P&L con lo registrado desde Banca`.

---

## Entrega

1. Subir la rama y abrir PR hacia `main` con el SQL pendiente señalado. «Supabase Preview» falla siempre y no es obligatorio.
2. Sebastián corre en el proyecto de producción la migración y después la prueba; debe terminar en `PRUEBAS OK`.
3. Con ese resultado y `Historial válido` y `Pruebas y tipos` en verde, revisar en la vista previa de Vercel: cuentas, pestañas, panel y ancho de 375 px, sin guardar.
4. Integrar cuando Sebastián lo pida. Después, categorizar una comisión pequeña, revisar pago, P&L y Flujo, y deshacerla.
