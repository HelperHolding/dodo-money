# Aperturas: horario, visitas recurrentes y enlace de calendario (HD-20) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agregar hora opcional a los registros de apertura, visitas semanales por responsable y obra que agrupan sus pendientes en el calendario, y un enlace .ics privado por responsable para Google Calendar.

**Architecture:** Una migración agrega `hora_inicio/hora_fin` a `apertura_items`, la tabla `apertura_visitas` (escritura solo por RPC de admin), `token_calendario` en el catálogo y la RPC `calendario_ics_datos` (solo `service_role`). La lógica de visitas (fechas, pendientes, ocultar, acomodo en la cuadrícula) y el generador .ics son funciones puras en `lib/`, con pruebas unitarias. La UI reutiliza el calendario existente: franja de todo el día + cuadrícula de horas en la semana, línea de visita en el mes, ventana de visita y sección «Visitas» en el panel.

**Tech Stack:** Next.js 15 (App Router, server actions), Supabase Postgres (RLS, `security definer`), PGlite para pruebas SQL, `node --experimental-strip-types --test`.

**Spec:** `docs/superpowers/specs/2026-11-30-aperturas-visitas-horario-design.md`

## Global Constraints

- Rama `feat/aperturas-visitas`; nunca commit ni push a `main`. Commits terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Migración única: `supabase/migrations/20261130120000_aperturas_visitas.sql`; prueba de producción: `supabase/pruebas/20261130120000_aperturas_visitas.sql`, que termina con `raise exception 'PRUEBAS OK — …'` (revierte todo).
- Funciones SQL: `security definer set search_path=''`, nombres con esquema `public.`; `revoke all ... from public,anon` y `grant execute ... to authenticated` (salvo `calendario_ics_datos`: solo `service_role`).
- Todo `update` y `delete` lleva `where` (safeupdate de PostgREST).
- Pendiente = `estado not in ('completado','verificado','no_aplica')`.
- `dia_semana` ISO: 1 = lunes … 7 = domingo.
- Zona horaria: `America/Mexico_City`, UTC-6 fijo (sin horario de verano).
- Token de calendario: 64 hex, `replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','')`.
- Textos de la UI en español de México. Mensajes de error exactos: «Solo administración puede programar visitas.», «La hora de fin debe ser después de la de inicio.», «Ya existe una visita de esta persona ese día a esa hora.», «Pon las dos horas o ninguna.», «Para poner hora, el registro necesita fecha.».
- Cuadrícula de la semana: de 7:00 a 21:00, filas de 30 min. En teléfono, desplazamiento horizontal dentro del contenedor (sin scroll horizontal de la página).
- Estilo visual: pastel con tokens existentes de `app/globals.css`; nada de colores llamativos nuevos.
- Cada prueba nueva se agrega al script `test` de `package.json` (lista explícita de archivos). El archivo tiene CRLF.
- Verificación final: `npm test`, `npm run -s typecheck`, `npm run -s build` en verde.

## Review Focus

1. Registro con hora y rango de varios días: debe salir en la cuadrícula cada día del rango a esa hora, y en el .ics como evento diario hasta `fin` (no un evento de varios días seguidos).
2. Responsable con visitas en la obra A pero no en la obra B: sus registros sin hora de B se siguen viendo día a día; solo se ocultan los de A.
3. Visita cuyo `desde` cae a media semana o `hasta` en el pasado: no se generan fechas fuera de la vigencia, ni en el calendario ni en el `RRULE` (`DTSTART` = primera fecha válida, `UNTIL` = `hasta`).
4. Nombres con comas, punto y coma, acentos o saltos de línea en el .ics: escapados y con líneas plegadas por octetos (UTF-8), sin partir un carácter.
5. Fallo al leer `apertura_visitas` (migración no aplicada): el calendario se pinta como hoy, con aviso, sin ocultar registros.

Cada línea tiene su prueba en la tarea dueña (Tareas 2, 3 y 5).

---

## Estructura de archivos

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/20261130120000_aperturas_visitas.sql` | Horas, visitas, token, RPC |
| `supabase/pruebas/20261130120000_aperturas_visitas.sql` | Prueba de producción (PRUEBAS OK) |
| `tests/aperturasVisitas.test.mjs` | Migración en PGlite |
| `lib/aperturasVisitas.ts` (+ `.test.ts`) | Fechas de visita, pendientes, ocultar, acomodo en la cuadrícula, validar horas |
| `lib/aperturasIcs.ts` (+ `.test.ts`) | Generar el texto .ics |
| `app/api/aperturas/calendario/[token]/route.ts` | Servir el .ics |
| `app/aperturas/acciones.ts`, `app/aperturas/[id]/page.tsx`, `app/aperturas/[id]/items/[item]/page.tsx`, `lib/aperturas.ts`, `lib/aperturasCalendario.ts` | Horas en tipos, ficha, alta y acciones |
| `app/aperturas/accionesVisitas.ts` | Server actions de visitas y enlaces |
| `app/aperturas/VistaSemana.tsx`, `VistaMes.tsx`, `TarjetaDia.tsx`, `PanelCalendario.tsx`, `Calendario.tsx`, `VentanaVisita.tsx`, `PanelVisitas.tsx` | Calendario con visitas y horas |
| `app/aperturas/EnlaceCalendario.tsx`, `app/aperturas/page.tsx`, `app/aperturas/responsables/page.tsx` | Botón de Google y enlaces en el catálogo |
| `tests/aperturasVisitasVista.test.mjs` | Pruebas de texto de la UI |

---

### Task 1: Migración, prueba de producción y prueba en PGlite

**Files:**
- Create: `supabase/migrations/20261130120000_aperturas_visitas.sql`
- Create: `supabase/pruebas/20261130120000_aperturas_visitas.sql`
- Create: `tests/aperturasVisitas.test.mjs`
- Modify: `package.json` (script `test`)

**Interfaces:**
- Produces (SQL):
  - columnas `apertura_items.hora_inicio time`, `apertura_items.hora_fin time`;
  - tabla `apertura_visitas(id,proyecto_id,responsable_id,dia_semana,hora_inicio,hora_fin,desde,hasta,activo,creado_en,creado_por)`;
  - `apertura_responsables.token_calendario text`;
  - `public.actualizar_apertura_item(p_item uuid,p_revision integer,p_datos jsonb)` acepta `hora_inicio`, `hora_fin` (cadena `HH:MM`/`HH:MM:SS` o `''` = null);
  - `public.crear_apertura_item_completo(p_proyecto uuid,p_tipo text,p_etapa text,p_categoria text,p_nombre text,p_descripcion text,p_responsable uuid,p_inicio date,p_fin date,p_hora_inicio time default null,p_hora_fin time default null) returns uuid`;
  - `public.guardar_visita_apertura(p_id uuid,p_proyecto uuid,p_responsable uuid,p_dia smallint,p_hora_inicio time,p_hora_fin time,p_desde date,p_hasta date,p_activo boolean) returns uuid`;
  - `public.borrar_visita_apertura(p_id uuid) returns void`;
  - `public.mi_enlace_calendario() returns text`;
  - `public.enlace_calendario_responsable(p_responsable uuid,p_regenerar boolean default false) returns text`;
  - `public.calendario_ics_datos(p_token text) returns jsonb` con forma `{responsable:text, visitas:[{id,proyecto_id,sucursal,dia_semana,hora_inicio,hora_fin,desde,hasta}], items:[{id,proyecto_id,sucursal,clave,nombre,estado,inicio,fin,hora_inicio,hora_fin}]}` o `null`.

- [ ] **Step 1: Escribir la prueba en PGlite (falla porque la migración no existe)**

Crear `tests/aperturasVisitas.test.mjs`. Reusa la base de `tests/aperturasResponsables.test.mjs`: copia literal de sus líneas 1–43 (imports, `load`, `aperturas`, `previas`, `rol`, `resp`, constantes de usuarios, `BASE`, `preparar`, `como`, `rechaza`, `ITEM`, `guardar`, `sesion`, `miResp`) y agrega:

```js
const visitas=load('supabase/migrations/20261130120000_aperturas_visitas.sql');
const PROY='00000000-0000-0000-0000-0000000000f2';
// El rol de servicio existe en Supabase; en PGlite se crea para probar el grant.
const prepararV=async db=>{await preparar(db);await db.exec(`create role service_role`);await db.exec(visitas);};
const revision=async db=>(await db.query(`select revision from apertura_items where id='${ITEM}'`)).rows[0].revision;

test('horas: las dos o ninguna, fin después de inicio y con fecha',async()=>{
 const db=new PGlite();
 try{await prepararV(db);await como(db,ADMIN);
  await rechaza(db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{hora_inicio:'12:30'}]),/Pon las dos horas o ninguna/);
  await rechaza(db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{hora_inicio:'12:30',hora_fin:'14:00'}]),/necesita fecha/);
  await rechaza(db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{inicio:'2026-12-07',hora_inicio:'14:00',hora_fin:'12:30'}]),/después de la de inicio/);
  await db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{inicio:'2026-12-07',fin:'2026-12-07',hora_inicio:'12:30',hora_fin:'14:00'}]);
  const r=(await db.query(`select hora_inicio::text h1,hora_fin::text h2 from apertura_items where id='${ITEM}'`)).rows[0];
  assert.deepEqual(r,{h1:'12:30:00',h2:'14:00:00'});
  // Clave ausente conserva; vacío limpia las dos.
  await db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{notas:'x'}]);
  assert.equal((await db.query(`select hora_inicio::text h from apertura_items where id='${ITEM}'`)).rows[0].h,'12:30:00');
  await db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{hora_inicio:'',hora_fin:''}]);
  assert.equal((await db.query(`select hora_inicio from apertura_items where id='${ITEM}'`)).rows[0].hora_inicio,null);
 }finally{await db.close();}
});

test('horas: el responsable del registro puede cambiarlas; alta completa con horas',async()=>{
 const db=new PGlite();
 try{await prepararV(db);await como(db,ADMIN);
  const r=await guardar(db,null,'Diego Michel',OPER,false);
  await db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,await revision(db),{responsable_id:r,inicio:'2026-12-07'}]);
  const rev=await revision(db);
  await sesion(db,OPER,()=>db.query(`select public.actualizar_apertura_item($1,$2,$3)`,[ITEM,rev,{hora_inicio:'12:30',hora_fin:'14:00'}]));
  assert.equal((await db.query(`select hora_fin::text h from apertura_items where id='${ITEM}'`)).rows[0].h,'14:00:00');
  await como(db,ADMIN);
  const id=(await db.query(`select public.crear_apertura_item_completo($1,'actividad','P1',null,'Con hora',null,$2,'2026-12-07','2026-12-07','09:00','10:00') id`,[PROY,r])).rows[0].id;
  assert.equal((await db.query(`select hora_inicio::text h from apertura_items where id=$1`,[id])).rows[0].h,'09:00:00');
  // La firma vieja de 9 parámetros sigue funcionando (defaults).
  await db.query(`select public.crear_apertura_item_completo($1,'actividad','P1',null,'Sin hora',null,null,null,null)`,[PROY]);
 }finally{await db.close();}
});

test('visitas: solo admin escribe; validaciones; el responsable lee solo las suyas',async()=>{
 const db=new PGlite();
 try{await prepararV(db);await como(db,ADMIN);
  const r=await guardar(db,null,'Diego Michel',OPER,false),otro=await guardar(db,null,'César',null,true);
  const guardarV=(rid,dia,h1,h2,id=null)=>db.query(`select public.guardar_visita_apertura($1,$2,$3,$4,$5,$6,null,null,true) id`,[id,PROY,rid,dia,h1,h2]).then(x=>x.rows[0].id);
  const v=await guardarV(r,1,'12:30','14:00');await guardarV(otro,3,'09:00','10:00');
  await rechaza(guardarV(r,1,'14:00','12:30'),/después de la de inicio/);
  await rechaza(guardarV(r,1,'12:30','15:00'),/Ya existe una visita/);
  await rechaza(guardarV(r,8,'12:30','14:00'),/Datos de la visita inválidos/);
  // Editar conserva el id.
  assert.equal(await guardarV(r,1,'12:00','14:00',v),v);
  for(const u of [CORP,OPER,APERT]){await como(db,u);await rechaza(guardarV(r,2,'08:00','09:00'),/Solo administración puede programar visitas/);await rechaza(db.query(`select public.borrar_visita_apertura($1)`,[v]),/Solo administración/);}
  // Sin escritura directa.
  await sesion(db,ADMIN,()=>rechaza(db.query(`insert into apertura_visitas(proyecto_id,responsable_id,dia_semana,hora_inicio,hora_fin) values($1,$2,2,'08:00','09:00')`,[PROY,r]),/permission denied|row-level security/));
  assert.equal(await sesion(db,OPER,async()=>(await db.query(`select count(*)::int n from apertura_visitas`)).rows[0].n),1);
  assert.equal(await sesion(db,CORP,async()=>(await db.query(`select count(*)::int n from apertura_visitas`)).rows[0].n),2);
  assert.equal(await sesion(db,OPER2,async()=>(await db.query(`select count(*)::int n from apertura_visitas`)).rows[0].n),0);
  await como(db,ADMIN);await db.query(`select public.borrar_visita_apertura($1)`,[v]);
  assert.equal((await db.query(`select count(*)::int n from apertura_visitas`)).rows[0].n,1);
 }finally{await db.close();}
});

test('enlace: token de 64 hex, estable, regenerable; null fuera del catálogo',async()=>{
 const db=new PGlite();
 try{await prepararV(db);await como(db,ADMIN);
  const r=await guardar(db,null,'Diego Michel',OPER,false);
  const t1=await sesion(db,OPER,async()=>(await db.query(`select public.mi_enlace_calendario() t`)).rows[0].t);
  assert.match(t1,/^[0-9a-f]{64}$/);
  assert.equal(await sesion(db,OPER,async()=>(await db.query(`select public.mi_enlace_calendario() t`)).rows[0].t),t1);
  assert.equal(await sesion(db,OPER2,async()=>(await db.query(`select public.mi_enlace_calendario() t`)).rows[0].t),null);
  await como(db,ADMIN);
  assert.equal((await db.query(`select public.enlace_calendario_responsable($1) t`,[r])).rows[0].t,t1);
  const t2=(await db.query(`select public.enlace_calendario_responsable($1,true) t`,[r])).rows[0].t;
  assert.notEqual(t2,t1);assert.match(t2,/^[0-9a-f]{64}$/);
  await como(db,CORP);await rechaza(db.query(`select public.enlace_calendario_responsable($1)`,[r]),/Solo administración/);
 }finally{await db.close();}
});

test('calendario_ics_datos: solo service_role, sin dinero, sin cerrados, null con token desconocido o responsable inactivo',async()=>{
 const db=new PGlite();
 try{await prepararV(db);await como(db,ADMIN);
  const r=await guardar(db,null,'Diego Michel',null,true);
  await db.query(`update apertura_items set responsable_id=$1,inicio='2026-12-07',fin='2026-12-14',precio=999 where id=$2`,[r,ITEM]);
  await db.query(`select public.crear_apertura_item_completo($1,'actividad','P1',null,'Cerrado',null,$2,'2026-12-01','2026-12-01')`,[PROY,r]);
  await db.query(`update apertura_items set estado='completado',evidencia='hecho' where nombre='Cerrado'`);
  await db.query(`select public.guardar_visita_apertura(null,$1,$2,1,'12:30','14:00',null,null,true)`,[PROY,r]);
  const t=(await db.query(`select public.enlace_calendario_responsable($1) t`,[r])).rows[0].t;
  await sesion(db,ADMIN,()=>rechaza(db.query(`select public.calendario_ics_datos($1)`,[t]),/permission denied/));
  await db.exec('set role service_role');
  const d=(await db.query(`select public.calendario_ics_datos($1) d`,[t])).rows[0].d;
  assert.equal(d.responsable,'Diego Michel');assert.equal(d.visitas.length,1);assert.equal(d.visitas[0].dia_semana,1);
  assert.deepEqual(d.items.map(i=>i.nombre),['x']);assert.ok(!JSON.stringify(d).includes('999'));assert.ok(!('precio' in d.items[0]));
  assert.equal((await db.query(`select public.calendario_ics_datos('0'||repeat('a',63)) d`)).rows[0].d,null);
  await db.exec('reset role');
  await db.query(`update apertura_responsables set activo=false where id=$1`,[r]);
  await db.exec('set role service_role');
  assert.equal((await db.query(`select public.calendario_ics_datos($1) d`,[t])).rows[0].d,null);
  await db.exec('reset role');
 }finally{await db.close();}
});

test('ningún update ni delete de la migración va sin where',()=>{
 const sinComentarios=visitas.replace(/--.*$/gm,'');
 for(const m of sinComentarios.matchAll(/\b(update|delete from)\s+public\.\w+[^;]*;/gi))assert.match(m[0],/\bwhere\b/i,m[0]);
});

test('la prueba de producción termina en PRUEBAS OK',async()=>{
 const db=new PGlite();
 try{await prepararV(db);
  await rechaza(db.exec(load('supabase/pruebas/20261130120000_aperturas_visitas.sql')),/PRUEBAS OK/);
  assert.equal((await db.query(`select count(*)::int n from apertura_visitas`)).rows[0].n,0);
 }finally{await db.close();}
});
```

Nota para el implementador: la prueba de producción usa el primer admin activo (`ADMIN` del stub) y el proyecto con registros que crea `preparar`. `OPER` (rol operación) sirve como usuario ligado al catálogo: cualquier rol salvo marketing puede ser responsable.

Agregar `tests/aperturasVisitas.test.mjs` al script `test` de `package.json` (insertar en la lista, respetando CRLF).

- [ ] **Step 2: Correr la prueba y ver que falla**

Run: `node --experimental-strip-types --test tests/aperturasVisitas.test.mjs`
Expected: FAIL con `ENOENT` de `20261130120000_aperturas_visitas.sql`.

- [ ] **Step 3: Escribir la migración**

Crear `supabase/migrations/20261130120000_aperturas_visitas.sql`:

```sql
-- HD-20: hora en los registros de apertura, visitas recurrentes por responsable y obra, y enlace .ics por responsable.
-- Después de 20261127160000_aperturas_responsables.sql. Spec: docs/superpowers/specs/2026-11-30-aperturas-visitas-horario-design.md
begin;
set local lock_timeout='5s';

-- <horas>
alter table public.apertura_items add column hora_inicio time, add column hora_fin time;
alter table public.apertura_items add constraint apertura_items_horas check(
 (hora_inicio is null and hora_fin is null)
 or (hora_inicio is not null and hora_fin is not null and hora_fin>hora_inicio and (inicio is not null or fin is not null)));
-- </horas>

-- <visitas>
create table public.apertura_visitas(
 id uuid primary key default gen_random_uuid(),
 proyecto_id uuid not null references public.apertura_proyectos(id) on delete cascade,
 responsable_id uuid not null references public.apertura_responsables(id) on delete cascade,
 dia_semana smallint not null check(dia_semana between 1 and 7),
 hora_inicio time not null,hora_fin time not null,check(hora_fin>hora_inicio),
 desde date,hasta date,check(hasta is null or desde is null or hasta>=desde),
 activo boolean not null default true,
 creado_en timestamptz not null default now(),creado_por uuid default auth.uid(),
 unique(proyecto_id,responsable_id,dia_semana,hora_inicio));
create index apertura_visitas_responsable on public.apertura_visitas(responsable_id);
alter table public.apertura_visitas enable row level security;
create policy ver_apertura_visitas on public.apertura_visitas for select using(public.ve_compras() or responsable_id=public.mi_responsable_id());
grant select on public.apertura_visitas to authenticated;
-- </visitas>

-- <token>
alter table public.apertura_responsables add column token_calendario text unique check(token_calendario ~ '^[0-9a-f]{64}$');
-- </token>

-- <edicion>
```

A continuación, en el mismo archivo: **copiar literal** la función `public.actualizar_apertura_item` de `supabase/migrations/20261127160000_aperturas_responsables.sql` (desde el comentario que la precede hasta el `end $$;` de la sección `<edicion>`, líneas 157–223) y aplicarle exactamente estos cambios:

1. En `declare`, agregar `v_h1 time;v_h2 time;`.
2. En la lista de claves válidas (`k not in ('estado','responsable',…,'categoria')`), agregar `'hora_inicio','hora_fin'`.
3. En la lista de claves del responsable (`k not in ('estado','inicio','fin','notas','evidencia','recibido')`), agregar `'hora_inicio','hora_fin'`.
4. Antes del `update public.apertura_items set …`, insertar:

```sql
 v_h1:=case when p_datos?'hora_inicio' then nullif(p_datos->>'hora_inicio','')::time else antes.hora_inicio end;
 v_h2:=case when p_datos?'hora_fin' then nullif(p_datos->>'hora_fin','')::time else antes.hora_fin end;
 if (v_h1 is null)<>(v_h2 is null) then raise exception 'Pon las dos horas o ninguna.';end if;
 if v_h1 is not null and v_h2<=v_h1 then raise exception 'La hora de fin debe ser después de la de inicio.';end if;
 if v_h1 is not null and (case when p_datos?'inicio' then nullif(p_datos->>'inicio','') else antes.inicio::text end) is null
  and (case when p_datos?'fin' then nullif(p_datos->>'fin','') else antes.fin::text end) is null then raise exception 'Para poner hora, el registro necesita fecha.';end if;
```

5. En el `update … set`, agregar `hora_inicio=v_h1,hora_fin=v_h2,` después de la línea de `fin=…`.
6. Actualizar el comentario de cabecera: el responsable puede cambiar también `hora_inicio` y `hora_fin`.

Después, continuar el archivo:

```sql
-- </edicion>

-- <alta-completa>
drop function public.crear_apertura_item_completo(uuid,text,text,text,text,text,uuid,date,date);
```

Copiar literal la función `crear_apertura_item_completo` de `20261127160000_aperturas_responsables.sql` (líneas 228–245) con estos cambios:
- firma: agregar al final `,p_hora_inicio time default null,p_hora_fin time default null`;
- antes del `insert`, las mismas validaciones de horas (con `p_hora_inicio/p_hora_fin`, y fecha = `p_inicio`/`p_fin`) y mensajes exactos de Global Constraints;
- en el `insert`, columnas `hora_inicio,hora_fin` y valores `p_hora_inicio,p_hora_fin`;
- `revoke`/`grant` con la firma nueva `(uuid,text,text,text,text,text,uuid,date,date,time,time)`.

Y luego:

```sql
-- </alta-completa>

-- <visitas-rpc>
create function public.guardar_visita_apertura(p_id uuid,p_proyecto uuid,p_responsable uuid,p_dia smallint,p_hora_inicio time,p_hora_fin time,p_desde date,p_hasta date,p_activo boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare resultado uuid;
begin
 if not public.edita_compras() then raise exception 'Solo administración puede programar visitas.';end if;
 if p_proyecto is null or p_responsable is null or p_dia is null or p_dia not between 1 and 7 or p_hora_inicio is null or p_hora_fin is null
  or not exists(select 1 from public.apertura_proyectos where id=p_proyecto) then raise exception 'Datos de la visita inválidos.';end if;
 if p_hora_fin<=p_hora_inicio then raise exception 'La hora de fin debe ser después de la de inicio.';end if;
 if p_hasta<p_desde then raise exception 'La vigencia termina antes de empezar.';end if;
 if not exists(select 1 from public.apertura_responsables where id=p_responsable and activo) then raise exception 'El responsable no existe o está inactivo.';end if;
 if exists(select 1 from public.apertura_visitas where proyecto_id=p_proyecto and responsable_id=p_responsable and dia_semana=p_dia and hora_inicio=p_hora_inicio and id is distinct from p_id)
  then raise exception 'Ya existe una visita de esta persona ese día a esa hora.';end if;
 if exists(select 1 from public.apertura_visitas where proyecto_id=p_proyecto and responsable_id=p_responsable and dia_semana=p_dia and id is distinct from p_id
  and hora_inicio<p_hora_fin and p_hora_inicio<hora_fin) then raise exception 'Ya existe una visita de esta persona ese día a esa hora.';end if;
 if p_id is null then
  insert into public.apertura_visitas(proyecto_id,responsable_id,dia_semana,hora_inicio,hora_fin,desde,hasta,activo)
  values(p_proyecto,p_responsable,p_dia,p_hora_inicio,p_hora_fin,p_desde,p_hasta,coalesce(p_activo,true)) returning id into resultado;
 else
  update public.apertura_visitas set proyecto_id=p_proyecto,responsable_id=p_responsable,dia_semana=p_dia,hora_inicio=p_hora_inicio,hora_fin=p_hora_fin,
   desde=p_desde,hasta=p_hasta,activo=coalesce(p_activo,true) where id=p_id returning id into resultado;
  if resultado is null then raise exception 'La visita no existe.';end if;
 end if;
 return resultado;
end $$;
revoke all on function public.guardar_visita_apertura(uuid,uuid,uuid,smallint,time,time,date,date,boolean) from public,anon;
grant execute on function public.guardar_visita_apertura(uuid,uuid,uuid,smallint,time,time,date,date,boolean) to authenticated;

create function public.borrar_visita_apertura(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.edita_compras() then raise exception 'Solo administración puede programar visitas.';end if;
 delete from public.apertura_visitas where id=p_id;
end $$;
revoke all on function public.borrar_visita_apertura(uuid) from public,anon;
grant execute on function public.borrar_visita_apertura(uuid) to authenticated;
-- </visitas-rpc>

-- <enlace>
create function public.nuevo_token_calendario() returns text language sql volatile set search_path='' as $$
 select replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','')
$$;
revoke all on function public.nuevo_token_calendario() from public,anon,authenticated;

create function public.mi_enlace_calendario() returns text language plpgsql security definer set search_path='' as $$
declare v_id uuid:=public.mi_responsable_id();v_token text;
begin
 if v_id is null then return null;end if;
 select token_calendario into v_token from public.apertura_responsables where id=v_id;
 if v_token is null then
  update public.apertura_responsables set token_calendario=public.nuevo_token_calendario() where id=v_id returning token_calendario into v_token;
 end if;
 return v_token;
end $$;
revoke all on function public.mi_enlace_calendario() from public,anon;
grant execute on function public.mi_enlace_calendario() to authenticated;

create function public.enlace_calendario_responsable(p_responsable uuid,p_regenerar boolean default false) returns text
language plpgsql security definer set search_path='' as $$
declare v_token text;
begin
 if not public.edita_compras() then raise exception 'Solo administración puede ver o regenerar enlaces de calendario.';end if;
 select token_calendario into v_token from public.apertura_responsables where id=p_responsable;
 if not found then raise exception 'El responsable no existe.';end if;
 if v_token is null or coalesce(p_regenerar,false) then
  update public.apertura_responsables set token_calendario=public.nuevo_token_calendario() where id=p_responsable returning token_calendario into v_token;
 end if;
 return v_token;
end $$;
revoke all on function public.enlace_calendario_responsable(uuid,boolean) from public,anon;
grant execute on function public.enlace_calendario_responsable(uuid,boolean) to authenticated;

-- Datos del .ics: solo el servidor (service_role) con el token. Sin precio, cantidad, orden ni factura; sin cerrados.
create function public.calendario_ics_datos(p_token text) returns jsonb language sql stable security definer set search_path='' as $$
 select case when r.id is null then null else jsonb_build_object(
  'responsable',r.nombre,
  'visitas',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'proyecto_id',v.proyecto_id,'sucursal',s.nombre,'dia_semana',v.dia_semana,
    'hora_inicio',to_char(v.hora_inicio,'HH24:MI'),'hora_fin',to_char(v.hora_fin,'HH24:MI'),'desde',v.desde,'hasta',v.hasta) order by v.dia_semana,v.hora_inicio)
   from public.apertura_visitas v join public.apertura_proyectos p on p.id=v.proyecto_id left join public.sucursales s on s.id=p.sucursal_id
   where v.responsable_id=r.id and v.activo),'[]'::jsonb),
  'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'proyecto_id',i.proyecto_id,'sucursal',s.nombre,'clave',i.clave,'nombre',i.nombre,'estado',i.estado,
    'inicio',i.inicio,'fin',i.fin,'hora_inicio',to_char(i.hora_inicio,'HH24:MI'),'hora_fin',to_char(i.hora_fin,'HH24:MI')) order by coalesce(i.fin,i.inicio),i.nombre)
   from public.apertura_items i join public.apertura_proyectos p on p.id=i.proyecto_id left join public.sucursales s on s.id=p.sucursal_id
   where i.responsable_id=r.id and i.estado not in ('completado','verificado','no_aplica') and (i.inicio is not null or i.fin is not null)),'[]'::jsonb)) end
 from (select null) x left join public.apertura_responsables r on p_token ~ '^[0-9a-f]{64}$' and r.token_calendario=p_token and r.activo
$$;
revoke all on function public.calendario_ics_datos(text) from public,anon,authenticated;
grant execute on function public.calendario_ics_datos(text) to service_role;
-- </enlace>
commit;
```

- [ ] **Step 4: Escribir la prueba de producción**

Crear `supabase/pruebas/20261130120000_aperturas_visitas.sql`:

```sql
-- Después de 20261130120000_aperturas_visitas.sql. PRUEBAS OK revierte todo: no deja horas, visitas ni tokens.
do $$
declare a uuid;p uuid;r uuid;i uuid;v uuid;t text;d jsonb;rev integer;
begin
 select id into a from public.perfiles where activo and not debe_cambiar_contrasena and rol::text='admin' order by id limit 1;
 select proyecto_id into p from public.apertura_items order by proyecto_id,clave limit 1;
 if a is null or p is null then raise exception 'FALTAN DATOS: admin activo y una apertura con registros.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 r:=public.guardar_responsable_apertura(null,'Prueba visitas '||left(gen_random_uuid()::text,8),null,true,true);
 i:=public.crear_apertura_item_completo(p,'actividad','P1',null,'Registro con hora',null,r,current_date,current_date,'12:30','14:00');
 if (select hora_fin from public.apertura_items where id=i)<>'14:00'::time then raise exception 'FALLÓ: alta con hora';end if;
 select revision into rev from public.apertura_items where id=i;
 begin perform public.actualizar_apertura_item(i,rev,'{"hora_inicio":"15:00","hora_fin":"14:00"}'::jsonb);raise exception 'FALLÓ: aceptó fin antes de inicio';
 exception when others then if sqlerrm not like '%después de la de inicio%' then raise;end if;end;
 v:=public.guardar_visita_apertura(null,p,r,1::smallint,'12:30','14:00',null,null,true);
 begin perform public.guardar_visita_apertura(null,p,r,1::smallint,'13:00','15:00',null,null,true);raise exception 'FALLÓ: aceptó visita encimada';
 exception when others then if sqlerrm not like '%Ya existe una visita%' then raise;end if;end;
 t:=public.enlace_calendario_responsable(r);
 if t !~ '^[0-9a-f]{64}$' then raise exception 'FALLÓ: token';end if;
 d:=public.calendario_ics_datos(t);
 if jsonb_array_length(d->'visitas')<>1 or jsonb_array_length(d->'items')<>1 or d::text like '%precio%' then raise exception 'FALLÓ: datos del calendario %',d;end if;
 if public.enlace_calendario_responsable(r,true)=t then raise exception 'FALLÓ: regenerar';end if;
 perform public.borrar_visita_apertura(v);
 raise exception 'PRUEBAS OK — horas en alta y edición · visita con validación de encime · enlace regenerable · datos .ics sin dinero';
end $$;
```

(En el SQL Editor de Supabase el rol es `postgres`, que puede ejecutar `calendario_ics_datos`.)

- [ ] **Step 5: Correr la prueba y verla pasar**

Run: `node --experimental-strip-types --test tests/aperturasVisitas.test.mjs tests/aperturasResponsables.test.mjs`
Expected: PASS (todas). Si PGlite no soporta algo, ajusta la migración, nunca el stub, salvo para copiar definiciones reales.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20261130120000_aperturas_visitas.sql supabase/pruebas/20261130120000_aperturas_visitas.sql tests/aperturasVisitas.test.mjs package.json
git commit -m "feat(aperturas): horas por registro, visitas por responsable y enlace de calendario en la base (HD-20)"
```

---

### Task 2: Lógica de visitas (funciones puras)

**Files:**
- Create: `lib/aperturasVisitas.ts`
- Test: `lib/aperturasVisitas.test.ts`
- Modify: `package.json` (script `test`)

**Interfaces:**
- Consumes: nada de otras tareas (solo tipos locales).
- Produces:
  - `type Visita = {id:string;proyecto_id:string;responsable_id:string;dia_semana:number;hora_inicio:string;hora_fin:string;desde:string|null;hasta:string|null;activo:boolean}` (horas `HH:MM`);
  - `type ItemVisita = {id:string;proyecto_id?:string;responsable_id?:string|null;nombre:string;estado:string;inicio:string|null;fin:string|null;hora_inicio?:string|null;hora_fin?:string|null}`;
  - `const CERRADOS: readonly string[]`, `esPendiente(i:{estado:string}):boolean`;
  - `diaSemanaISO(dia:string):number`;
  - `fechasVisita(v:Visita,desde:string,hasta:string):string[]`;
  - `pendientesDeVisita<T extends ItemVisita>(v:Visita,fecha:string,items:T[]):{item:T;vencido:boolean}[]`;
  - `responsablesConVisita(visitas:Visita[],proyecto:string):Set<string>`;
  - `ocultarPorVisitas<T extends ItemVisita>(items:T[],conVisita:ReadonlySet<string>,verPorFechas:boolean):T[]`;
  - `hhmm(h:string|null|undefined):string|null` (recorta `HH:MM:SS` a `HH:MM`);
  - `minutos(h:string):number`;
  - `type EventoHora = {clave:string;inicio:string;fin:string}`;
  - `acomodarEventos<T extends EventoHora>(eventos:T[]):(T&{carril:number;carriles:number})[]`;
  - `posicionEnRejilla(inicio:string,fin:string,desde?:number,hasta?:number):{top:number;alto:number;recortadoArriba:boolean;recortadoAbajo:boolean}` (porcentajes de 0 a 100 sobre 7:00–21:00 por defecto);
  - `validarHoras(h1:string,h2:string,conFecha:boolean):string|null` (mensajes exactos de Global Constraints).

- [ ] **Step 1: Escribir las pruebas**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {acomodarEventos,diaSemanaISO,esPendiente,fechasVisita,hhmm,ocultarPorVisitas,pendientesDeVisita,posicionEnRejilla,responsablesConVisita,validarHoras,type Visita} from './aperturasVisitas.ts';

const V:Visita={id:'v',proyecto_id:'p',responsable_id:'r',dia_semana:1,hora_inicio:'12:30',hora_fin:'14:00',desde:null,hasta:null,activo:true};

test('diaSemanaISO: lunes 1, domingo 7',()=>{
 assert.equal(diaSemanaISO('2026-11-30'),1);assert.equal(diaSemanaISO('2026-12-06'),7);
});
test('fechasVisita: lunes del periodo, respeta vigencia y activo',()=>{
 assert.deepEqual(fechasVisita(V,'2026-11-29','2026-12-15'),['2026-11-30','2026-12-07','2026-12-14']);
 assert.deepEqual(fechasVisita({...V,desde:'2026-12-02'},'2026-11-29','2026-12-15'),['2026-12-07','2026-12-14']);
 assert.deepEqual(fechasVisita({...V,hasta:'2026-12-07'},'2026-11-29','2026-12-15'),['2026-11-30','2026-12-07']);
 assert.deepEqual(fechasVisita({...V,hasta:'2026-11-01'},'2026-11-29','2026-12-15'),[]);
 assert.deepEqual(fechasVisita({...V,activo:false},'2026-11-29','2026-12-15'),[]);
 assert.deepEqual(fechasVisita({...V,dia_semana:7},'2026-11-30','2026-12-06'),['2026-12-06']);
});
test('pendientesDeVisita: solo del proyecto y responsable, abiertos, que ya empezaron o sin fecha; vencidos primero',()=>{
 const it=(id:string,o:object)=>({id,proyecto_id:'p',responsable_id:'r',nombre:id,estado:'pendiente',inicio:null,fin:null,...o});
 const items=[it('futuro',{inicio:'2026-12-10',fin:'2026-12-20'}),it('vencido',{inicio:'2026-11-01',fin:'2026-11-20'}),it('en-curso',{inicio:'2026-11-25',fin:'2026-12-20'}),
  it('sin-fecha',{}),it('cerrado',{inicio:'2026-11-01',fin:'2026-12-20',estado:'completado'}),it('otro',{responsable_id:'x',inicio:'2026-11-01'}),it('otra-obra',{proyecto_id:'q',inicio:'2026-11-01'}),
  it('solo-fin',{fin:'2026-12-01'})];
 const r=pendientesDeVisita(V,'2026-11-30',items);
 assert.deepEqual(r.map(x=>x.item.id),['vencido','en-curso','sin-fecha']);
 assert.deepEqual(r.map(x=>x.vencido),[true,false,false]);
 assert.deepEqual(pendientesDeVisita(V,'2026-12-07',items).map(x=>x.item.id),['vencido','solo-fin','en-curso','sin-fecha']);
});
test('esPendiente',()=>{for(const e of ['completado','verificado','no_aplica'])assert.equal(esPendiente({estado:e}),false);assert.equal(esPendiente({estado:'por_cerrar'}),true);});
test('ocultarPorVisitas: solo sin hora y solo de quien tiene visita en el proyecto; casilla lo desactiva',()=>{
 const con=responsablesConVisita([V,{...V,id:'w',proyecto_id:'otra',responsable_id:'z'},{...V,id:'i',responsable_id:'inactivo',activo:false}],'p');
 assert.deepEqual([...con],['r']);
 const items=[{id:'a',responsable_id:'r',nombre:'a',estado:'pendiente',inicio:'2026-12-01',fin:null},{id:'b',responsable_id:'r',nombre:'b',estado:'pendiente',inicio:'2026-12-01',fin:null,hora_inicio:'09:00',hora_fin:'10:00'},
  {id:'c',responsable_id:'z',nombre:'c',estado:'pendiente',inicio:'2026-12-01',fin:null}];
 assert.deepEqual(ocultarPorVisitas(items,con,false).map(i=>i.id),['b','c']);
 assert.deepEqual(ocultarPorVisitas(items,con,true).map(i=>i.id),['a','b','c']);
});
test('hhmm y validarHoras',()=>{
 assert.equal(hhmm('12:30:00'),'12:30');assert.equal(hhmm(null),null);
 assert.equal(validarHoras('',''  ,false),null);
 assert.equal(validarHoras('12:30','',true),'Pon las dos horas o ninguna.');
 assert.equal(validarHoras('14:00','12:30',true),'La hora de fin debe ser después de la de inicio.');
 assert.equal(validarHoras('12:30','14:00',false),'Para poner hora, el registro necesita fecha.');
 assert.equal(validarHoras('12:30','14:00',true),null);
});
test('acomodarEventos: encimados lado a lado, separados en un carril',()=>{
 const r=acomodarEventos([{clave:'a',inicio:'12:30',fin:'14:00'},{clave:'b',inicio:'13:00',fin:'13:30'},{clave:'c',inicio:'15:00',fin:'16:00'},{clave:'d',inicio:'13:30',fin:'14:30'}]);
 const m=Object.fromEntries(r.map(e=>[e.clave,[e.carril,e.carriles]]));
 assert.deepEqual(m.a,[0,2]);assert.deepEqual(m.b,[1,2]);assert.deepEqual(m.d,[1,2]);assert.deepEqual(m.c,[0,1]);
});
test('posicionEnRejilla: porcentaje sobre 7–21 y recorte',()=>{
 assert.deepEqual(posicionEnRejilla('07:00','14:00'),{top:0,alto:50,recortadoArriba:false,recortadoAbajo:false});
 const r=posicionEnRejilla('06:00','08:00');assert.equal(r.top,0);assert.equal(r.recortadoArriba,true);assert.ok(Math.abs(r.alto-100/14)<1e-9);
 assert.equal(posicionEnRejilla('20:00','22:00').recortadoAbajo,true);
});
```

Agregar `lib/aperturasVisitas.test.ts` al script `test`.

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `node --experimental-strip-types --test lib/aperturasVisitas.test.ts`
Expected: FAIL (módulo no existe).

- [ ] **Step 3: Implementar**

```ts
// Visitas recurrentes de aperturas (HD-20): fechas de cada visita, pendientes que agrupa, qué se oculta del día a día
// y acomodo de eventos con hora en la cuadrícula de la semana. Sin dependencias: lo usan el calendario y el .ics.
export type Visita = {id:string;proyecto_id:string;responsable_id:string;dia_semana:number;hora_inicio:string;hora_fin:string;desde:string|null;hasta:string|null;activo:boolean};
export type ItemVisita = {id:string;proyecto_id?:string;responsable_id?:string|null;nombre:string;estado:string;inicio:string|null;fin:string|null;hora_inicio?:string|null;hora_fin?:string|null};

export const CERRADOS:readonly string[] = ['completado','verificado','no_aplica'];
export const esPendiente = (i:{estado:string}) => !CERRADOS.includes(i.estado);

const ms=(d:string)=>Date.parse(`${d}T00:00:00Z`);
const dia=(t:number)=>new Date(t).toISOString().slice(0,10);
export const diaSemanaISO = (d:string) => {const w=new Date(ms(d)).getUTCDay();return w===0?7:w;};

export function fechasVisita(v:Visita,desde:string,hasta:string):string[] {
 if(!v.activo)return [];
 const ini=v.desde&&v.desde>desde?v.desde:desde,fin=v.hasta&&v.hasta<hasta?v.hasta:hasta;
 if(ini>fin)return [];
 const salto=(v.dia_semana-diaSemanaISO(ini)+7)%7,fechas:string[]=[];
 for(let t=ms(ini)+salto*864e5;t<=ms(fin);t+=7*864e5)fechas.push(dia(t));
 return fechas;
}

export function pendientesDeVisita<T extends ItemVisita>(v:Visita,fecha:string,items:T[]):{item:T;vencido:boolean}[] {
 return items.filter(i=>(i.proyecto_id===undefined||i.proyecto_id===v.proyecto_id)&&i.responsable_id===v.responsable_id&&esPendiente(i)
   &&((i.inicio??i.fin)===null||(i.inicio??i.fin)!<=fecha))
  .map(item=>({item,vencido:item.fin!==null&&item.fin<fecha}))
  .sort((a,b)=>Number(b.vencido)-Number(a.vencido)||(a.item.fin??'9999').localeCompare(b.item.fin??'9999')||a.item.nombre.localeCompare(b.item.nombre,'es-MX'));
}

export const responsablesConVisita = (visitas:Visita[],proyecto:string) => new Set(visitas.filter(v=>v.activo&&v.proyecto_id===proyecto).map(v=>v.responsable_id));
const conHora=(i:ItemVisita)=>!!i.hora_inicio&&!!i.hora_fin;
export const ocultarPorVisitas = <T extends ItemVisita>(items:T[],conVisita:ReadonlySet<string>,verPorFechas:boolean):T[] =>
 verPorFechas?items:items.filter(i=>conHora(i)||!i.responsable_id||!conVisita.has(i.responsable_id));

export const hhmm = (h:string|null|undefined) => h?h.slice(0,5):null;
export const minutos = (h:string) => Number(h.slice(0,2))*60+Number(h.slice(3,5));

export function validarHoras(h1:string,h2:string,conFecha:boolean):string|null {
 if(!h1&&!h2)return null;
 if(!h1||!h2)return 'Pon las dos horas o ninguna.';
 if(minutos(h2)<=minutos(h1))return 'La hora de fin debe ser después de la de inicio.';
 if(!conFecha)return 'Para poner hora, el registro necesita fecha.';
 return null;
}

export type EventoHora = {clave:string;inicio:string;fin:string};
// Grupos de eventos que se enciman; dentro de cada grupo, el primer carril libre. carriles = ancho del grupo.
export function acomodarEventos<T extends EventoHora>(eventos:T[]):(T&{carril:number;carriles:number})[] {
 const orden=[...eventos].sort((a,b)=>minutos(a.inicio)-minutos(b.inicio)||minutos(b.fin)-minutos(a.fin));
 const salida:(T&{carril:number;carriles:number})[]=[];let grupo:(T&{carril:number;carriles:number})[]=[],finGrupo=-1;
 const cerrar=()=>{const n=Math.max(0,...grupo.map(e=>e.carril+1));for(const e of grupo)e.carriles=n;salida.push(...grupo);grupo=[];};
 for(const e of orden){
  if(grupo.length&&minutos(e.inicio)>=finGrupo)cerrar();
  const ocupados=new Set(grupo.filter(g=>minutos(g.fin)>minutos(e.inicio)).map(g=>g.carril));
  let carril=0;while(ocupados.has(carril))carril++;
  grupo.push({...e,carril,carriles:1});finGrupo=Math.max(finGrupo,minutos(e.fin));
 }
 if(grupo.length)cerrar();
 return salida;
}

export function posicionEnRejilla(inicio:string,fin:string,desde=7*60,hasta=21*60) {
 const total=hasta-desde,a=Math.max(minutos(inicio),desde),b=Math.min(minutos(fin),hasta);
 return {top:(Math.min(a,hasta)-desde)/total*100,alto:Math.max(b-a,0)/total*100,recortadoArriba:minutos(inicio)<desde,recortadoAbajo:minutos(fin)>hasta};
}
```

Nota de diseño de `acomodarEventos` (prueba `d`): `d` (13:30–14:30) empieza cuando `b` ya terminó, así que reusa el carril 1; sigue en el grupo de `a` porque `a` termina a las 14:00.

- [ ] **Step 4: Correr y ver que pasan**

Run: `node --experimental-strip-types --test lib/aperturasVisitas.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/aperturasVisitas.ts lib/aperturasVisitas.test.ts package.json
git commit -m "feat(aperturas): lógica de visitas, pendientes y acomodo por hora (HD-20)"
```

---

### Task 3: Generador .ics y ruta pública

**Files:**
- Create: `lib/aperturasIcs.ts`
- Test: `lib/aperturasIcs.test.ts`
- Create: `app/api/aperturas/calendario/[token]/route.ts`
- Modify: `package.json` (script `test`)

**Interfaces:**
- Consumes (Task 2): `fechasVisita`, `pendientesDeVisita`, `diaSemanaISO`, `type Visita`.
- Consumes (Task 1): RPC `calendario_ics_datos(p_token)` → `DatosIcs | null`.
- Produces:
  - `type DatosIcs = {responsable:string;visitas:{id:string;proyecto_id:string;sucursal:string|null;dia_semana:number;hora_inicio:string;hora_fin:string;desde:string|null;hasta:string|null}[];items:{id:string;proyecto_id:string;sucursal:string|null;clave:string;nombre:string;estado:string;inicio:string|null;fin:string|null;hora_inicio:string|null;hora_fin:string|null}[]}`;
  - `generarIcs(d:DatosIcs,ahora:Date,hoy:string):string`;
  - `escaparIcs(t:string):string`, `plegarIcs(linea:string):string`.

- [ ] **Step 1: Escribir las pruebas**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {escaparIcs,generarIcs,plegarIcs,type DatosIcs} from './aperturasIcs.ts';

const base:DatosIcs={responsable:'Diego Michel',visitas:[],items:[]};
const ahora=new Date('2026-11-30T18:00:00Z');

test('escapes de texto',()=>{assert.equal(escaparIcs('a,b;c\\d\ne'),'a\\,b\\;c\\\\d\\ne');});
test('plegado a 75 octetos sin partir un carácter',()=>{
 const l='DESCRIPTION:'+'ñ'.repeat(60),p=plegarIcs(l);
 for(const x of p.split('\r\n'))assert.ok(Buffer.byteLength(x,'utf8')<=75,x);
 assert.equal(p.split('\r\n').map((x,k)=>k?x.slice(1):x).join(''),l);
});
test('calendario: cabecera, zona horaria y CRLF',()=>{
 const t=generarIcs(base,ahora,'2026-11-30');
 assert.match(t,/^BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-\/\/Dodo MX\/\/Aperturas\/\/ES\r\n/);
 assert.match(t,/X-WR-CALNAME:Aperturas · Diego Michel\r\n/);
 assert.match(t,/BEGIN:VTIMEZONE\r\nTZID:America\/Mexico_City\r\n[\s\S]*TZOFFSETTO:-0600[\s\S]*END:VTIMEZONE/);
 assert.ok(t.endsWith('END:VCALENDAR\r\n'));assert.ok(!/[^\r]\n/.test(t));
});
test('visita semanal: primera fecha válida, BYDAY y UNTIL; descripción con pendientes',()=>{
 const d:DatosIcs={...base,
  visitas:[{id:'v1',proyecto_id:'p',sucursal:'Guadalajara-1 López Mateos',dia_semana:1,hora_inicio:'12:30',hora_fin:'14:00',desde:'2026-12-02',hasta:'2026-12-28'}],
  items:[{id:'i1',proyecto_id:'p',sucursal:'Guadalajara-1 López Mateos',clave:'T-1',nombre:'Gas LP, prueba',estado:'pendiente',inicio:'2026-11-01',fin:'2026-11-20',hora_inicio:null,hora_fin:null}]};
 const t=generarIcs(d,ahora,'2026-11-30');
 assert.match(t,/UID:visita-v1@dodo-money\r\n/);
 assert.match(t,/DTSTART;TZID=America\/Mexico_City:20261207T123000\r\n/);
 assert.match(t,/DTEND;TZID=America\/Mexico_City:20261207T140000\r\n/);
 assert.match(t,/RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261228T235959Z\r\n/);
 assert.match(t,/SUMMARY:Visita Guadalajara-1 López Mateos\r\n/);
 assert.match(t.replace(/\r\n /g,''),/DESCRIPTION:Pendientes:\\n! Gas LP\\, prueba — vence 20 nov/);
});
test('visita sin fechas válidas no se emite',()=>{
 const t=generarIcs({...base,visitas:[{id:'v',proyecto_id:'p',sucursal:'X',dia_semana:1,hora_inicio:'12:30',hora_fin:'14:00',desde:null,hasta:'2026-11-01'}]},ahora,'2026-11-30');
 assert.ok(!t.includes('visita-v@'));
});
test('registro con hora de varios días: diario hasta fin; sin hora: todo el día en su fin',()=>{
 const d:DatosIcs={...base,items:[
  {id:'h',proyecto_id:'p',sucursal:'X',clave:'T-2',nombre:'Instalar',estado:'en_curso',inicio:'2026-12-07',fin:'2026-12-09',hora_inicio:'09:00',hora_fin:'10:30'},
  {id:'s',proyecto_id:'p',sucursal:'X',clave:'T-3',nombre:'Contrato',estado:'pendiente',inicio:'2026-12-01',fin:'2026-12-10',hora_inicio:null,hora_fin:null}]};
 const t=generarIcs(d,ahora,'2026-11-30');
 assert.match(t,/UID:h@dodo-money\r\nDTSTAMP:20261130T180000Z\r\nDTSTART;TZID=America\/Mexico_City:20261207T090000\r\nDTEND;TZID=America\/Mexico_City:20261207T103000\r\nRRULE:FREQ=DAILY;UNTIL=20261209T235959Z\r\n/);
 assert.match(t,/UID:s@dodo-money\r\nDTSTAMP:20261130T180000Z\r\nDTSTART;VALUE=DATE:20261210\r\nDTEND;VALUE=DATE:20261211\r\nSUMMARY:Fecha límite: Contrato\r\n/);
});
```

Agregar `lib/aperturasIcs.test.ts` al script `test`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `node --experimental-strip-types --test lib/aperturasIcs.test.ts` → FAIL.

- [ ] **Step 3: Implementar `lib/aperturasIcs.ts`**

```ts
// Calendario .ics de un responsable (HD-20): visitas semanales, registros con hora y fechas límite.
// RFC 5545: CRLF, escapes y líneas plegadas a 75 octetos. Zona America/Mexico_City (UTC-6 fijo desde 2022).
import {diaSemanaISO,fechasVisita,pendientesDeVisita,type Visita} from './aperturasVisitas.ts';

export type DatosIcs = {responsable:string;
 visitas:{id:string;proyecto_id:string;sucursal:string|null;dia_semana:number;hora_inicio:string;hora_fin:string;desde:string|null;hasta:string|null}[];
 items:{id:string;proyecto_id:string;sucursal:string|null;clave:string;nombre:string;estado:string;inicio:string|null;fin:string|null;hora_inicio:string|null;hora_fin:string|null}[]};

const TZ='America/Mexico_City',BYDAY=['','MO','TU','WE','TH','FR','SA','SU'],LIMITE_LISTA=50,HORIZONTE_DIAS=400;
export const escaparIcs = (t:string) => t.replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');
export function plegarIcs(linea:string):string {
 const partes:string[]=[];let actual='',bytes=0,limite=75;
 for(const c of linea){const b=Buffer.byteLength(c,'utf8');if(bytes+b>limite){partes.push(actual);actual='';bytes=0;limite=74;}actual+=c;bytes+=b;}
 partes.push(actual);return partes.join('\r\n ');
}
const fecha=(d:string)=>d.replace(/-/g,'');
const local=(d:string,h:string)=>`${fecha(d)}T${h.replace(':','')}00`;
const sumarDias=(d:string,n:number)=>new Date(Date.parse(`${d}T00:00:00Z`)+n*864e5).toISOString().slice(0,10);
const sello=(t:Date)=>t.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
const corta=(d:string)=>new Intl.DateTimeFormat('es-MX',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(`${d}T00:00:00Z`)).replace('.','');

export function generarIcs(d:DatosIcs,ahora:Date,hoy:string):string {
 const l:string[]=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Dodo MX//Aperturas//ES','CALSCALE:GREGORIAN','METHOD:PUBLISH',
  `X-WR-CALNAME:${escaparIcs(`Aperturas · ${d.responsable}`)}`,`X-WR-TIMEZONE:${TZ}`,
  'BEGIN:VTIMEZONE',`TZID:${TZ}`,'BEGIN:STANDARD','DTSTART:19700101T000000','TZOFFSETFROM:-0600','TZOFFSETTO:-0600','TZNAME:CST','END:STANDARD','END:VTIMEZONE'];
 const st=sello(ahora);
 for(const v of d.visitas){
  const visita:Visita={...v,responsable_id:'r',activo:true};
  // Primera fecha válida: desde la vigencia (o hoy menos 8 semanas, para que se vean las recientes) en adelante.
  const inicio=v.desde??sumarDias(hoy,-56),[primera]=fechasVisita(visita,inicio,v.hasta??sumarDias(hoy,HORIZONTE_DIAS));
  if(!primera)continue;
  const pend=pendientesDeVisita(visita,hoy,d.items.filter(i=>i.proyecto_id===v.proyecto_id).map(i=>({...i,responsable_id:'r'}))).slice(0,LIMITE_LISTA);
  const desc=pend.length?`Pendientes:\n${pend.map(p=>`${p.vencido?'! ':''}${p.item.nombre}${p.item.fin?` — vence ${corta(p.item.fin)}`:''}`).join('\n')}`:'Sin pendientes por ahora.';
  l.push('BEGIN:VEVENT',`UID:visita-${v.id}@dodo-money`,`DTSTAMP:${st}`,`DTSTART;TZID=${TZ}:${local(primera,v.hora_inicio)}`,`DTEND;TZID=${TZ}:${local(primera,v.hora_fin)}`,
   `RRULE:FREQ=WEEKLY;BYDAY=${BYDAY[v.dia_semana]}${v.hasta?`;UNTIL=${fecha(v.hasta)}T235959Z`:''}`,
   `SUMMARY:${escaparIcs(`Visita ${v.sucursal??'apertura'}`)}`,`DESCRIPTION:${escaparIcs(desc)}`,'END:VEVENT');
 }
 for(const i of d.items){
  const desde=i.inicio??i.fin!,hasta=i.fin??i.inicio!;
  if(i.hora_inicio&&i.hora_fin){
   l.push('BEGIN:VEVENT',`UID:${i.id}@dodo-money`,`DTSTAMP:${st}`,`DTSTART;TZID=${TZ}:${local(desde,i.hora_inicio)}`,`DTEND;TZID=${TZ}:${local(desde,i.hora_fin)}`,
    ...(hasta>desde?[`RRULE:FREQ=DAILY;UNTIL=${fecha(hasta)}T235959Z`]:[]),
    `SUMMARY:${escaparIcs(i.nombre)}`,`DESCRIPTION:${escaparIcs(`${i.sucursal??''} · ${i.clave}`)}`,'END:VEVENT');
  }else{
   l.push('BEGIN:VEVENT',`UID:${i.id}@dodo-money`,`DTSTAMP:${st}`,`DTSTART;VALUE=DATE:${fecha(hasta)}`,`DTEND;VALUE=DATE:${fecha(sumarDias(hasta,1))}`,
    `SUMMARY:${escaparIcs(`Fecha límite: ${i.nombre}`)}`,`DESCRIPTION:${escaparIcs(`${i.sucursal??''} · ${i.clave}`)}`,'END:VEVENT');
  }
 }
 l.push('END:VCALENDAR');
 return l.map(plegarIcs).join('\r\n')+'\r\n';
}
// diaSemanaISO se reexporta para la ruta y las pruebas de vista.
export {diaSemanaISO};
```

Nota: la prueba de la visita espera `DTSTART` 2026-12-07 porque `desde`=2026-12-02 (miércoles) y la primera fecha lunes válida es el 7.

- [ ] **Step 4: Crear la ruta**

`app/api/aperturas/calendario/[token]/route.ts`:

```ts
import {NextResponse} from 'next/server';
import {crearClienteAdmin} from '@/lib/supabase/admin';
import {generarIcs,type DatosIcs} from '@/lib/aperturasIcs';
import {hoyCalendarioMX} from '@/lib/formato';

export const dynamic='force-dynamic';
const NO=()=>new NextResponse('No encontrado',{status:404,headers:{'cache-control':'no-store'}});
// Calendario de un responsable para Google Calendar (HD-20). El token es el único acceso: 404 sin detalles si no sirve.
export async function GET(_req:Request,{params}:{params:Promise<{token:string}>}) {
 const token=(await params).token.replace(/\.ics$/,'');
 if(!/^[0-9a-f]{64}$/.test(token))return NO();
 try{
  const {data,error}=await crearClienteAdmin().rpc('calendario_ics_datos',{p_token:token});
  if(error||!data)return NO();
  return new NextResponse(generarIcs(data as DatosIcs,new Date(),hoyCalendarioMX()),{headers:{'content-type':'text/calendar; charset=utf-8','cache-control':'private, max-age=900','content-disposition':'inline; filename="aperturas.ics"'}});
 }catch{return NO();}
}
```

`hoyCalendarioMX` existe en `lib/formato.ts`. El middleware manda a `/login` todo lo que no esté en `lib/rutasPublicas.ts`: agregar `"/api/aperturas/calendario/"` al arreglo `CON_PREFIJO` y actualizar el comentario de cabecera («… y el calendario .ics de aperturas, público por token»). En `lib/rutasPublicas.test.ts`, agregar:

```ts
test('el calendario .ics de aperturas pasa sin sesión (se autentica por token)',()=>{
 assert.equal(rutaSinSesion('/api/aperturas/calendario/'+'a'.repeat(64)+'.ics'),true);
 assert.equal(rutaSinSesion('/api/aperturas'),false);
});
```

(ajusta los imports al estilo del archivo existente).

- [ ] **Step 5: Correr pruebas y tipos**

Run: `node --experimental-strip-types --test lib/aperturasIcs.test.ts lib/aperturasVisitas.test.ts && npm run -s typecheck`
Expected: PASS y sin errores de tipos.

- [ ] **Step 6: Commit**

```bash
git add lib/aperturasIcs.ts lib/aperturasIcs.test.ts "app/api/aperturas/calendario/[token]/route.ts" lib/rutasPublicas.ts lib/rutasPublicas.test.ts package.json
git commit -m "feat(aperturas): enlace .ics por responsable para Google Calendar (HD-20)"
```

---

### Task 4: Horas en tipos, ficha, alta y acciones

**Files:**
- Modify: `lib/aperturas.ts` (tipo `ItemApertura`, `COLUMNAS_ITEM_RESPONSABLE`)
- Modify: `lib/aperturasCalendario.ts` (tipo `ItemCalendario`)
- Modify: `app/aperturas/acciones.ts` (`guardarItem`, `CAMPOS_RESPONSABLE`, `agregarItem`)
- Modify: `app/aperturas/[id]/items/[item]/page.tsx` (los dos formularios con «Inicio previsto»)
- Modify: `app/aperturas/[id]/page.tsx` (alta en un paso y `items.map` del calendario)
- Modify: `app/aperturas/Historial.tsx` (etiquetas)
- Test: `tests/aperturasVisitasVista.test.mjs`; `package.json`

**Interfaces:**
- Consumes (Task 1): claves `hora_inicio`, `hora_fin` en `actualizar_apertura_item`; parámetros `p_hora_inicio`, `p_hora_fin` en `crear_apertura_item_completo`.
- Consumes (Task 2): `validarHoras`, `hhmm`.
- Produces: `ItemApertura.hora_inicio?:string|null`, `ItemApertura.hora_fin?:string|null`; `ItemCalendario` incluye `hora_inicio` y `hora_fin` (opcionales).

- [ ] **Step 1: Pruebas de texto (fallan)**

Crear `tests/aperturasVisitasVista.test.mjs`:

```js
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const leer=r=>readFileSync(new URL(`../${r}`,import.meta.url),'utf8');

test('horas: tipos, columnas del responsable y calendario',()=>{
 assert.match(leer('lib/aperturas.ts'),/hora_inicio\?:string\|null;hora_fin\?:string\|null/);
 assert.match(leer('lib/aperturas.ts'),/COLUMNAS_ITEM_RESPONSABLE = '[^']*,hora_inicio,hora_fin'/);
 assert.match(leer('lib/aperturasCalendario.ts'),/'hora_inicio'\|'hora_fin'/);
});
test('horas: acciones mandan hora_inicio y hora_fin, también el responsable',()=>{
 const a=leer('app/aperturas/acciones.ts');
 assert.match(a,/const CAMPOS_RESPONSABLE=\['estado','inicio','fin','hora_inicio','hora_fin','notas','evidencia','recibido'\]/);
 assert.match(a,/'hora_inicio','hora_fin'/);
 assert.match(a,/p_hora_inicio:opcional\('hora_inicio'\),p_hora_fin:opcional\('hora_fin'\)/);
 assert.match(a,/validarHoras\(/);
});
test('horas: ficha y alta con campos de hora',()=>{
 const ficha=leer('app/aperturas/[id]/items/[item]/page.tsx');
 assert.equal((ficha.match(/name="hora_inicio" type="time"/g)??[]).length,2);
 assert.equal((ficha.match(/name="hora_fin" type="time"/g)??[]).length,2);
 assert.match(ficha,/defaultValue=\{hhmm\(i\.hora_inicio\)\?\?''\}/);
 const p=leer('app/aperturas/[id]/page.tsx');
 assert.match(p,/id="nuevo_hora_inicio" name="hora_inicio" type="time"/);
 assert.match(p,/hora_inicio:hhmm\(hora_inicio\),hora_fin:hhmm\(hora_fin\)/);
 assert.match(leer('app/aperturas/Historial.tsx'),/hora_inicio:'Hora de inicio',hora_fin:'Hora de fin'/);
});
```

Agregar al script `test`. Run: `node --experimental-strip-types --test tests/aperturasVisitasVista.test.mjs` → FAIL.

- [ ] **Step 2: Tipos y columnas**

- `lib/aperturas.ts`: en `ItemApertura`, después de `origen_id?:string|null` agregar `;hora_inicio?:string|null;hora_fin?:string|null`. En `COLUMNAS_ITEM_RESPONSABLE`, agregar `,hora_inicio,hora_fin` al final de la cadena.
- `lib/aperturasCalendario.ts` línea 13: `Pick<ItemApertura,…|'responsable_id'|'hora_inicio'|'hora_fin'>`.

- [ ] **Step 3: Acciones**

En `app/aperturas/acciones.ts`:
- `import {validarHoras} from '@/lib/aperturasVisitas';`
- `guardarItem`: agregar `'hora_inicio','hora_fin'` a la lista `opcionales` (`['responsable','nombre','descripcion','responsable_id','categoria','hora_inicio','hora_fin'].filter(c=>fd.has(c))`) y, antes del `rpc`, validar:

```ts
 if('hora_inicio' in datos||'hora_fin' in datos){
  const malo=validarHoras(datos.hora_inicio??'',datos.hora_fin??'',!!(datos.inicio||datos.fin));
  if(malo)redirect(`${ruta}?error=${encodeURIComponent(malo)}`);
 }
```

- `CAMPOS_RESPONSABLE`: `['estado','inicio','fin','hora_inicio','hora_fin','notas','evidencia','recibido']`; en `guardarSeguimiento`, filtrar `hora_inicio`/`hora_fin` igual que `recibido` (solo si `fd.has(c)`) y validar con `validarHoras` como arriba.
- `agregarItem`: agregar `,p_hora_inicio:opcional('hora_inicio'),p_hora_fin:opcional('hora_fin')` a la llamada de `crear_apertura_item_completo`, y antes validar con `validarHoras(texto('hora_inicio'),texto('hora_fin'),!!(texto('inicio')||texto('fin')))` (si hay error, `redirect(`/aperturas/${id}?error=…`)`).

- [ ] **Step 4: Ficha y alta**

- Ficha (`app/aperturas/[id]/items/[item]/page.tsx`), en **los dos** formularios (líneas 114 y 125), justo después del campo «Fin previsto / entrega», agregar:

```tsx
<div className="campo"><label htmlFor="hora_inicio">Hora de inicio (opcional)</label><input id="hora_inicio" name="hora_inicio" type="time" step={900} defaultValue={hhmm(i.hora_inicio)??''}/></div><div className="campo"><label htmlFor="hora_fin">Hora de fin (opcional)</label><input id="hora_fin" name="hora_fin" type="time" step={900} defaultValue={hhmm(i.hora_fin)??''}/></div>
```

  e importar `hhmm` de `@/lib/aperturasVisitas`. Si la ficha muestra la fecha en el KPI «Fecha», agregar al `pie` la hora cuando exista: `${…} · ${hhmm(i.hora_inicio)}–${hhmm(i.hora_fin)}`.
- Alta (`app/aperturas/[id]/page.tsx`, línea 91): después del campo `nuevo_fin`, agregar:

```tsx
<div className="campo"><label htmlFor="nuevo_hora_inicio">Hora de inicio (opcional)</label><input id="nuevo_hora_inicio" name="hora_inicio" type="time" step={900}/></div><div className="campo"><label htmlFor="nuevo_hora_fin">Hora de fin (opcional)</label><input id="nuevo_hora_fin" name="hora_fin" type="time" step={900}/></div>
```

- Calendario en `[id]/page.tsx` (línea 92): en el `items.map(({…,inicio,fin,revision})=>({…}))` que alimenta `<Calendario>`, desestructurar también `hora_inicio,hora_fin` y agregar `hora_inicio:hhmm(hora_inicio),hora_fin:hhmm(hora_fin)` al objeto. Importar `hhmm`.
- `app/aperturas/Historial.tsx`: en `CAMPOS` agregar `hora_inicio:'Hora de inicio',hora_fin:'Hora de fin'`; en el formateo, si la clave es `hora_inicio` u `hora_fin`, mostrar `String(v).slice(0,5)`.

- [ ] **Step 5: Correr pruebas y tipos**

Run: `node --experimental-strip-types --test tests/aperturasVisitasVista.test.mjs tests/aperturasResponsablesVista.test.mjs && npm run -s typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/aperturas.ts lib/aperturasCalendario.ts app/aperturas/acciones.ts "app/aperturas/[id]/items/[item]/page.tsx" "app/aperturas/[id]/page.tsx" app/aperturas/Historial.tsx tests/aperturasVisitasVista.test.mjs package.json
git commit -m "feat(aperturas): hora de inicio y fin en ficha, alta y seguimiento (HD-20)"
```

---

### Task 5: Calendario con visitas y cuadrícula de horas

**Files:**
- Create: `app/aperturas/accionesVisitas.ts`
- Create: `app/aperturas/VentanaVisita.tsx`
- Create: `app/aperturas/PanelVisitas.tsx`
- Modify: `app/aperturas/[id]/page.tsx` (cargar visitas y pasarlas)
- Modify: `app/aperturas/Calendario.tsx`, `VistaSemana.tsx`, `VistaMes.tsx`, `TarjetaDia.tsx`, `PanelCalendario.tsx`
- Modify: `app/globals.css` (clases nuevas `ap-gcal-horas*`, `ap-gcal-visita*`)
- Test: `tests/aperturasVisitasVista.test.mjs` (agregar)

**Interfaces:**
- Consumes (Task 2): `Visita`, `fechasVisita`, `pendientesDeVisita`, `responsablesConVisita`, `ocultarPorVisitas`, `acomodarEventos`, `posicionEnRejilla`, `hhmm`, `diaSemanaISO`.
- Consumes (Task 4): `ItemCalendario.hora_inicio/hora_fin`.
- Consumes (Task 1): RPC `guardar_visita_apertura`, `borrar_visita_apertura`; tabla `apertura_visitas` (select).
- Produces:
  - `guardarVisita(fd:FormData):Promise<{error:string}|{ok:true}>` y `borrarVisita(id:string):Promise<{error:string}|{ok:true}>` en `app/aperturas/accionesVisitas.ts` (`"use server"`, admin con `puedeEditarCompras`, `revalidatePath('/aperturas','layout')`);
  - props nuevas de `<Calendario>`: `visitas:Visita[]|null` (null = falló la consulta);
  - `type EventoVisita = {visita:Visita;fecha:string;pendientes:{item:ItemCalendario;vencido:boolean}[]}`, exportado desde `VentanaVisita.tsx`.

- [ ] **Step 1: Pruebas de texto (fallan)**

Agregar a `tests/aperturasVisitasVista.test.mjs`:

```js
test('calendario: carga visitas y avisa si fallan',()=>{
 const p=leer('app/aperturas/[id]/page.tsx');
 assert.match(p,/from\('apertura_visitas'\)\.select\('id,proyecto_id,responsable_id,dia_semana,hora_inicio,hora_fin,desde,hasta,activo'\)\.eq\('proyecto_id',id\)/);
 const c=leer('app/aperturas/Calendario.tsx');
 assert.match(c,/No se pudieron consultar las visitas/);
 assert.match(c,/ocultarPorVisitas\(/);
 assert.match(c,/calPorFechas/);
});
test('semana: franja de todo el día y cuadrícula de 7 a 21 con acomodo lado a lado',()=>{
 const s=leer('app/aperturas/VistaSemana.tsx');
 assert.match(s,/className="ap-gcal-horas"/);
 assert.match(s,/acomodarEventos\(/);assert.match(s,/posicionEnRejilla\(/);
 assert.match(s,/Visita · /);
 assert.match(leer('app/globals.css'),/\.ap-gcal-horas-marco \{[^}]*overflow-x:auto/);
});
test('mes y día: línea de visita primero',()=>{
 assert.match(leer('app/aperturas/VistaMes.tsx'),/ap-gcal-visita/);
 assert.match(leer('app/aperturas/TarjetaDia.tsx'),/ap-gcal-visita/);
});
test('ventana de visita: pendientes con fecha límite, vencidos con «!» y «Estado de hoy» en visitas pasadas',()=>{
 const v=leer('app/aperturas/VentanaVisita.tsx');
 assert.match(v,/Estado de hoy/);assert.match(v,/vencido&&'! '/);assert.match(v,/\/aperturas\/\$\{proyecto\}\/items\/\$\{/);
});
test('panel de visitas: admin agrega, edita y borra; responsable solo ve',()=>{
 const p=leer('app/aperturas/PanelVisitas.tsx');
 assert.match(p,/guardarVisita/);assert.match(p,/borrarVisita/);assert.match(p,/edita&&/);assert.match(p,/Terminó/);
 const a=leer('app/aperturas/accionesVisitas.ts');
 assert.match(a,/"use server"/);assert.match(a,/puedeEditarCompras/);assert.match(a,/rpc\('guardar_visita_apertura'/);assert.match(a,/rpc\('borrar_visita_apertura'/);
});
```

Run → FAIL.

- [ ] **Step 2: Acciones de visitas**

`app/aperturas/accionesVisitas.ts`:

```ts
"use server";
import {revalidatePath} from 'next/cache';
import {obtenerPerfil} from '@/lib/contexto';
import {puedeEditarCompras} from '@/lib/roles';

type Respuesta={error:string}|{ok:true};
const texto=(fd:FormData,c:string)=>String(fd.get(c)??'').trim();
// Visitas recurrentes (HD-20): solo administración. La base valida horas, encimes y responsable activo.
export async function guardarVisita(fd:FormData):Promise<Respuesta> {
 const {supabase,perfil}=await obtenerPerfil();
 if(!puedeEditarCompras(perfil.rol))return {error:'Solo administración puede programar visitas.'};
 const {error}=await supabase.rpc('guardar_visita_apertura',{p_id:texto(fd,'id')||null,p_proyecto:texto(fd,'proyecto_id'),p_responsable:texto(fd,'responsable_id'),
  p_dia:Number(texto(fd,'dia_semana')),p_hora_inicio:texto(fd,'hora_inicio'),p_hora_fin:texto(fd,'hora_fin'),p_desde:texto(fd,'desde')||null,p_hasta:texto(fd,'hasta')||null,p_activo:fd.get('activo')!=='off'});
 if(error)return {error:error.message};
 revalidatePath('/aperturas','layout');return {ok:true};
}
export async function borrarVisita(id:string):Promise<Respuesta> {
 const {supabase,perfil}=await obtenerPerfil();
 if(!puedeEditarCompras(perfil.rol))return {error:'Solo administración puede programar visitas.'};
 const {error}=await supabase.rpc('borrar_visita_apertura',{p_id:id});
 if(error)return {error:error.message};
 revalidatePath('/aperturas','layout');return {ok:true};
}
```

- [ ] **Step 3: Cargar visitas en la página**

En `app/aperturas/[id]/page.tsx`, agregar al `Promise.all` inicial (al final del arreglo, y su nombre `visitas` al desestructurar):

```ts
  // Visitas recurrentes (HD-20): null si falla (sin la migración); el calendario avisa y no oculta registros.
  Promise.resolve(supabase.from('apertura_visitas').select('id,proyecto_id,responsable_id,dia_semana,hora_inicio,hora_fin,desde,hasta,activo').eq('proyecto_id',id).order('dia_semana').returns<Visita[]>())
   .then(r=>r.error?null:(r.data??[]).map(v=>({...v,hora_inicio:hhmm(v.hora_inicio)!,hora_fin:hhmm(v.hora_fin)!}))).catch(()=>null),
```

Importar `type Visita` y `hhmm` de `@/lib/aperturasVisitas`. Pasar `visitas={visitas}` y `catalogo={catalogo??[]}` a `<Calendario>`.

- [ ] **Step 4: Ventana de visita**

`app/aperturas/VentanaVisita.tsx`:

```tsx
"use client";
import Link from 'next/link';
import {nombreEstado} from '@/lib/aperturas';
import type {ItemCalendario} from '@/lib/aperturasCalendario';
import type {Visita} from '@/lib/aperturasVisitas';

export type EventoVisita = {visita:Visita;fecha:string;pendientes:{item:ItemCalendario;vencido:boolean}[]};
const corta=(d:string)=>new Intl.DateTimeFormat('es-MX',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(`${d}T00:00:00Z`)).replace('.','');
// Una visita abierta: quién, cuándo y sus pendientes de la obra con su fecha límite real (HD-20).
export function VentanaVisita({evento,nombre,proyecto,hoy}:{evento:EventoVisita;nombre:string;proyecto:string;hoy:string}) {
 const {visita:v,fecha,pendientes}=evento;
 return <div className="ap-visita">
  <p className="ap-nota">{nombre} · {v.hora_inicio}–{v.hora_fin}{fecha<hoy?' · Estado de hoy':''}</p>
  {pendientes.length===0?<p className="ap-nota">Sin pendientes para esta visita.</p>:
  <ul className="ap-dia-tarjetas">{pendientes.map(({item:i,vencido})=><li key={i.id} className="ap-dia-tarjeta" data-tono={vencido?'alerta':undefined}>
   <Link href={`/aperturas/${proyecto}/items/${i.id}`} className="ap-dia-nombre">{vencido&&'! '}{i.nombre}</Link>
   <div className="ap-dia-datos"><span className="ap-estado">{nombreEstado(i)}</span><small>{i.fin?`Vence ${corta(i.fin)}`:'Sin fecha límite'}</small></div>
  </li>)}</ul>}
 </div>;
}
```

- [ ] **Step 5: Panel de visitas**

`app/aperturas/PanelVisitas.tsx` — lista de visitas del proyecto; admin con formulario (responsable, día, horas, desde, hasta, activa) para agregar y editar, y botón «Borrar» con `confirm`. Usa `guardarVisita`/`borrarVisita`, `router.refresh()` al terminar y muestra el error en un `<p className="aviso aviso-error">`. Visita con `hasta < hoy` muestra «Terminó».

```tsx
"use client";
import {useState} from 'react';
import {useRouter} from 'next/navigation';
import type {Visita} from '@/lib/aperturasVisitas';
import {borrarVisita,guardarVisita} from './accionesVisitas';

const DIAS=['','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
type Opcion={id:string;nombre:string;activo:boolean};
export function PanelVisitas({proyecto,visitas,catalogo,edita,hoy}:{proyecto:string;visitas:Visita[];catalogo:Opcion[];edita:boolean;hoy:string}) {
 const router=useRouter(),[editando,setEditando]=useState<Visita|'nueva'|null>(null),[error,setError]=useState(''),[ocupado,setOcupado]=useState(false);
 const nombre=(id:string)=>catalogo.find(r=>r.id===id)?.nombre??'Responsable';
 const correr=async(accion:()=>Promise<{error:string}|{ok:true}>)=>{setOcupado(true);setError('');
  try{const r=await accion();if('error' in r){setError(r.error);return;}setEditando(null);router.refresh();}catch{setError('No se pudo guardar. Recarga la página e intenta de nuevo.');}finally{setOcupado(false);}};
 const v=editando==='nueva'?null:editando;
 return <section className="ap-gcal-visitas" aria-label="Visitas">
  <h3 className="ap-gcal-panel-titulo">Visitas</h3>
  {visitas.length===0&&<p className="ap-nota">Sin visitas programadas.</p>}
  <ul>{visitas.map(x=><li key={x.id} data-inactiva={!x.activo||undefined}>
   <strong>{nombre(x.responsable_id)}</strong><small>{DIAS[x.dia_semana]} · {x.hora_inicio}–{x.hora_fin}{x.hasta&&x.hasta<hoy?' · Terminó':''}{!x.activo?' · Inactiva':''}</small>
   {edita&&<span className="ap-gcal-visita-acciones"><button type="button" className="boton-texto" onClick={()=>setEditando(x)}>Editar</button>
    <button type="button" className="boton-texto" disabled={ocupado} onClick={()=>{if(confirm('¿Borrar esta visita?'))void correr(()=>borrarVisita(x.id));}}>Borrar</button></span>}
  </li>)}</ul>
  {edita&&editando===null&&<button type="button" className="boton-texto" onClick={()=>setEditando('nueva')}>＋ Agregar visita</button>}
  {edita&&editando!==null&&<form className="formulario" onSubmit={e=>{e.preventDefault();const fd=new FormData(e.currentTarget);if(!fd.get('activo'))fd.set('activo','off');void correr(()=>guardarVisita(fd));}}>
   <input type="hidden" name="proyecto_id" value={proyecto}/>{v&&<input type="hidden" name="id" value={v.id}/>}
   <div className="campo"><label htmlFor="vis-resp">Responsable</label><select id="vis-resp" name="responsable_id" required defaultValue={v?.responsable_id??''}><option value="" disabled>Elige</option>{catalogo.filter(r=>r.activo||r.id===v?.responsable_id).map(r=><option key={r.id} value={r.id}>{r.nombre}</option>)}</select></div>
   <div className="campo"><label htmlFor="vis-dia">Día</label><select id="vis-dia" name="dia_semana" defaultValue={v?.dia_semana??1}>{DIAS.slice(1).map((d,k)=><option key={d} value={k+1}>{d}</option>)}</select></div>
   <div className="rejilla"><div className="campo"><label htmlFor="vis-h1">Desde las</label><input id="vis-h1" name="hora_inicio" type="time" step={900} required defaultValue={v?.hora_inicio??''}/></div>
    <div className="campo"><label htmlFor="vis-h2">Hasta las</label><input id="vis-h2" name="hora_fin" type="time" step={900} required defaultValue={v?.hora_fin??''}/></div></div>
   <div className="rejilla"><div className="campo"><label htmlFor="vis-desde">Vigente desde (opcional)</label><input id="vis-desde" name="desde" type="date" defaultValue={v?.desde??''}/></div>
    <div className="campo"><label htmlFor="vis-hasta">Hasta (opcional)</label><input id="vis-hasta" name="hasta" type="date" defaultValue={v?.hasta??''}/></div></div>
   <label className="ap-casilla"><input type="checkbox" name="activo" defaultChecked={v?.activo??true}/> Activa</label>
   {error&&<p className="aviso aviso-error">{error}</p>}
   <div className="acciones"><button type="submit" className="boton" disabled={ocupado}>Guardar visita</button><button type="button" className="boton-texto" onClick={()=>{setEditando(null);setError('');}}>Cancelar</button></div>
  </form>}
  {!edita&&error&&<p className="aviso aviso-error">{error}</p>}
 </section>;
}
```

`PanelCalendario` recibe un nuevo prop `visitas?:ReactNode` y lo pinta después de la lista de responsables. También recibe `porFechas:boolean`, `alternarPorFechas:()=>void` y `hayVisitas:boolean`; si `hayVisitas`, en «Mostrar» agrega una casilla «Ver también por fechas» con el mismo patrón de `ap-gcal-mostrar` (botón con `role="checkbox"` y `aria-checked`).

- [ ] **Step 6: Calendario: ocultar, eventos de visita y ventana**

En `app/aperturas/Calendario.tsx`:
- Props nuevas: `visitas:Visita[]|null;catalogo:{id:string;nombre:string;activo:boolean}[]`.
- Estado `porFechas` leído y guardado en `localStorage` con la llave `calPorFechas:${proyecto}` (patrón de `calPanel`, con try/catch).
- Visitas vigentes en pantalla: `const activas=useMemo(()=>(visitas??[]).filter(v=>catalogo.some(r=>r.id===v.responsable_id&&r.activo)),[visitas,catalogo])` (si el responsable se desactiva, sus visitas dejan de pintarse y sus registros vuelven al día a día). Usar `activas` en lugar de `visitas` en todo lo que sigue, salvo en `PanelVisitas` (que lista todas).
- `const conVisita=useMemo(()=>responsablesConVisita(activas,proyecto),[activas,proyecto])`.
- `visibles` pasa a `filtrarOcultos(ocultarPorVisitas(delTipo.filter(enCalendario),conVisita,porFechas),ocultos)`.
- Eventos de visita del periodo:

```ts
 const eventosVisita=useMemo<EventoVisita[]>(()=>activas.filter(v=>!ocultos.has(`r:${v.responsable_id}`))
  .flatMap(v=>fechasVisita(v,periodoVista.desde,periodoVista.hasta).map(fecha=>({visita:v,fecha,pendientes:pendientesDeVisita(v,fecha,items)}))),[activas,ocultos,items,periodoVista.desde,periodoVista.hasta]);
```

  donde `periodoVista` en mes es el rango completo de `semanasCalendario(mes)` (primer día de la primera semana al último de la última) para cubrir los días de fuera del mes, y en semana `dias7[0]..dias7[6]`.
- `Abierta` agrega `{tipo:'visita';evento:EventoVisita}`; título de la ventana `Visita · ${nombre} · ${fechaLarga(fecha)}`; cuerpo `<VentanaVisita …/>`.
- Si `visitas===null`: `<p className="aviso aviso-error">No se pudieron consultar las visitas.</p>` arriba de la vista.
- Pasar `visitas={eventosVisita}` y `abrirVisita={e=>setAbierta({tipo:'visita',evento:e})}` a `VistaMes`, `VistaSemana` y `TarjetaDia`; color de la visita: `porClave.get(`r:${v.responsable_id}`)?.color ?? SIN_ASIGNAR.color`; el nombre, del catálogo.
- Pasar a `PanelCalendario` el `<PanelVisitas proyecto={proyecto} visitas={visitas??[]} catalogo={catalogo} edita={edita} hoy={hoy}/>` como prop `visitas`, más `porFechas`, `alternarPorFechas` y `hayVisitas={conVisita.size>0}`.
- Agenda de celular (`ap-cal-agenda`): agregar las visitas del periodo al inicio, como botones que abren la ventana de visita.

- [ ] **Step 7: Vistas**

- `VistaSemana`: nuevos props `visitas:EventoVisita[]`, `abrirVisita`, `colorVisita:(v:Visita)=>string`, `nombreVisita:(v:Visita)=>string`. Las columnas actuales quedan como «todo el día» con los registros **sin hora** (`!i.hora_inicio`). Debajo, un `<div className="ap-gcal-horas-marco"><div className="ap-gcal-horas">` con una columna de etiquetas (7:00…20:00) y 7 columnas de días; en cada día, `acomodarEventos` sobre la lista `[...visitas del día (clave `v:${id}`, inicio/fin de la visita), ...registros con hora que cubren el día (clave `i:${id}`)]` y cada evento como `<button>` con `style={{top:`${pos.top}%`,height:`${pos.alto}%`,left:`${carril/carriles*100}%`,width:`${100/carriles}%`,background:color,color:textoSobre(color)}}` usando `posicionEnRejilla`. Texto de visita: `Visita · ${nombre} · ${h1}–${h2} (${pendientes.length})`. Texto de registro: `${h1}–${h2} ${nombre}`. Si `recortadoArriba||recortadoAbajo`, el texto lleva la hora real igual (ya la trae).
- `VistaMes`: nuevos props `visitas`, `abrirVisita`, `colorVisita`, `nombreVisita`. En cada día, antes de las barras, las visitas de ese día como `<button className="ap-gcal-visita">` con `${h1} Visita ${nombre} (${n})`, apiladas en la fila 2 de la celda (si hay visitas, `LIMITE` de barras baja en 1 para esa semana). Los registros con hora de un día muestran `${hhmm(i.hora_inicio)} ` antes del nombre.
- `TarjetaDia`: las visitas del día arriba de la lista, con la misma clase `ap-gcal-visita`.

- [ ] **Step 8: Estilos**

En `app/globals.css`, junto a las reglas `ap-gcal-*`:

```css
.ap-gcal-horas-marco { overflow-x:auto; border-top:1px solid var(--linea); }
.ap-gcal-horas { display:grid; grid-template-columns:44px repeat(7,minmax(96px,1fr)); min-width:720px; }
.ap-gcal-horas-etiquetas, .ap-gcal-horas-dia { position:relative; height:calc(28 * 22px); }
.ap-gcal-horas-etiquetas span { position:absolute; right:6px; font-size:.7rem; color:var(--tinta-2); transform:translateY(-50%); }
.ap-gcal-horas-dia { border-left:1px solid var(--linea); background:repeating-linear-gradient(to bottom,transparent 0 43px,var(--linea) 43px 44px); }
.ap-gcal-horas-evento { position:absolute; padding:2px 4px; border:0; border-radius:var(--r-sm); font-size:.72rem; line-height:1.2; text-align:left; overflow:hidden; cursor:pointer; box-shadow:0 0 0 1px var(--fondo); }
.ap-gcal-visita { display:block; width:100%; padding:1px 6px; border:0; border-left:3px solid var(--ap-c,var(--linea-fuerte)); border-radius:var(--r-sm); background:var(--dato-pista); font-size:.72rem; font-weight:600; text-align:left; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; cursor:pointer; }
.ap-gcal-visitas ul { list-style:none; margin:0; padding:0; display:grid; gap:6px; }
.ap-gcal-visitas li { display:grid; gap:2px; }
.ap-gcal-visitas li[data-inactiva] { opacity:.6; }
.ap-gcal-visita-acciones { display:flex; gap:8px; }
```

(Usa solo tokens existentes; si alguno no existe en `globals.css`, usa el equivalente que sí exista; búscalo con grep.)

- [ ] **Step 9: Correr pruebas, tipos y build**

Run: `node --experimental-strip-types --test tests/aperturasVisitasVista.test.mjs tests/aperturasResponsablesVista.test.mjs lib/aperturasVisitas.test.ts lib/aperturasCalendario.test.ts && npm run -s typecheck && npm run -s build`
Expected: PASS y build sin errores.

- [ ] **Step 10: Commit**

```bash
git add app/aperturas/accionesVisitas.ts app/aperturas/VentanaVisita.tsx app/aperturas/PanelVisitas.tsx "app/aperturas/[id]/page.tsx" app/aperturas/Calendario.tsx app/aperturas/VistaSemana.tsx app/aperturas/VistaMes.tsx app/aperturas/TarjetaDia.tsx app/aperturas/PanelCalendario.tsx app/globals.css tests/aperturasVisitasVista.test.mjs
git commit -m "feat(aperturas): visitas recurrentes y cuadrícula de horas en el calendario (HD-20)"
```

---

### Task 6: Enlaces para Google Calendar en la portada y el catálogo

**Files:**
- Create: `app/aperturas/EnlaceCalendario.tsx`
- Modify: `app/aperturas/accionesVisitas.ts` (acciones de enlace)
- Modify: `app/aperturas/page.tsx` (botón en el encabezado)
- Modify: `app/aperturas/responsables/page.tsx` (por tarjeta, fuera del `<form>` de la tarjeta)
- Test: `tests/aperturasVisitasVista.test.mjs` (agregar)

**Interfaces:**
- Consumes (Task 1): RPC `mi_enlace_calendario()`, `enlace_calendario_responsable(p_responsable,p_regenerar)`.
- Consumes (Task 3): ruta `/api/aperturas/calendario/<token>.ics`.
- Produces: `miEnlaceCalendario():Promise<{url:string}|{error:string}>`, `enlaceResponsable(id:string,regenerar:boolean):Promise<{url:string}|{error:string}>`; componente `EnlaceCalendario({modo:'mio'}|{modo:'responsable';id:string})`.

- [ ] **Step 1: Pruebas de texto (fallan)**

```js
test('enlaces de Google: portada para quien está en el catálogo, catálogo para admin con regenerar',()=>{
 const a=leer('app/aperturas/accionesVisitas.ts');
 assert.match(a,/rpc\('mi_enlace_calendario'\)/);assert.match(a,/rpc\('enlace_calendario_responsable',\{p_responsable:id,p_regenerar:regenerar\}\)/);
 assert.match(a,/\/api\/aperturas\/calendario\/\$\{[^}]+\}\.ics/);
 const e=leer('app/aperturas/EnlaceCalendario.tsx');
 assert.match(e,/navigator\.clipboard\.writeText/);assert.match(e,/Desde URL/);assert.match(e,/el enlace anterior deja de funcionar/);
 assert.match(leer('app/aperturas/page.tsx'),/<EnlaceCalendario modo="mio"\/>/);
 const r=leer('app/aperturas/responsables/page.tsx');
 assert.match(r,/<EnlaceCalendario modo="responsable" id=\{r\.id\}\/>/);
 // Botones fuera del formulario de la tarjeta (no se anidan formularios ni se envía la tarjeta al copiar).
 assert.match(r,/<\/form>\s*<EnlaceCalendario modo="responsable"/);
});
```

Run → FAIL.

- [ ] **Step 2: Acciones de enlace**

Agregar a `app/aperturas/accionesVisitas.ts`:

```ts
import {headers} from 'next/headers';
// URL absoluta del .ics: el origen de APP_URL si está configurada; si no, el host de la petición.
async function urlIcs(token:string) {
 const h=await headers();
 const base=process.env.APP_URL?.trim()||`https://${h.get('x-forwarded-host')??h.get('host')}`;
 return `${new URL(base).origin}/api/aperturas/calendario/${token}.ics`;
}
export async function miEnlaceCalendario():Promise<{url:string}|{error:string}> {
 const {supabase}=await obtenerPerfil();
 const {data,error}=await supabase.rpc('mi_enlace_calendario');
 if(error)return {error:error.message};
 if(!data)return {error:'No estás en el catálogo de responsables. Pide a administración que te ligue.'};
 return {url:await urlIcs(data as string)};
}
export async function enlaceResponsable(id:string,regenerar:boolean):Promise<{url:string}|{error:string}> {
 const {supabase,perfil}=await obtenerPerfil();
 if(!puedeEditarCompras(perfil.rol))return {error:'Solo administración puede ver o regenerar enlaces de calendario.'};
 const {data,error}=await supabase.rpc('enlace_calendario_responsable',{p_responsable:id,p_regenerar:regenerar});
 if(error)return {error:error.message};
 return {url:await urlIcs(data as string)};
}
```

- [ ] **Step 3: Componente**

`app/aperturas/EnlaceCalendario.tsx`:

```tsx
"use client";
import {useState} from 'react';
import {enlaceResponsable,miEnlaceCalendario} from './accionesVisitas';

type Props={modo:'mio'}|{modo:'responsable';id:string};
// Copia el enlace .ics (HD-20). En la portada, el propio; en el catálogo (admin), el de cada responsable y regenerar.
export function EnlaceCalendario(props:Props) {
 const [estado,setEstado]=useState<{url?:string;error?:string;copiado?:boolean}>({}),[ocupado,setOcupado]=useState(false);
 const pedir=async(regenerar:boolean)=>{
  setOcupado(true);setEstado({});
  try{
   const r=props.modo==='mio'?await miEnlaceCalendario():await enlaceResponsable(props.id,regenerar);
   if('error' in r){setEstado({error:r.error});return;}
   let copiado=false;try{await navigator.clipboard.writeText(r.url);copiado=true;}catch{/* se muestra para copiar a mano */}
   setEstado({url:r.url,copiado});
  }catch{setEstado({error:'No se pudo obtener el enlace. Recarga la página e intenta de nuevo.'});}
  finally{setOcupado(false);}
 };
 return <div className="ap-enlace-cal">
  <button type="button" className="boton boton-secundario" disabled={ocupado} onClick={()=>void pedir(false)}>{props.modo==='mio'?'Agregar a Google Calendar':'Copiar enlace de calendario'}</button>
  {props.modo==='responsable'&&<button type="button" className="boton-texto" disabled={ocupado} onClick={()=>{if(confirm('Se crea un enlace nuevo y el enlace anterior deja de funcionar. ¿Continuar?'))void pedir(true);}}>Regenerar enlace</button>}
  {estado.url&&<p className="ap-nota">{estado.copiado?'Enlace copiado. ':'Copia este enlace: '}<code>{estado.url}</code><br/>En Google Calendar: Otros calendarios → + → Desde URL, pega el enlace y agrega. Google lo actualiza cada pocas horas.</p>}
  {estado.error&&<p className="aviso aviso-error">{estado.error}</p>}
 </div>;
}
```

- [ ] **Step 4: Colocar los botones**

- `app/aperturas/page.tsx`: en `acciones` del `EncabezadoPagina` (las dos variantes: completo y responsable) agregar `<EnlaceCalendario modo="mio"/>`. Para admin o corporativo que no esté en el catálogo, la acción responde el mensaje «No estás en el catálogo…»; es aceptable.
- `app/aperturas/responsables/page.tsx`: hoy cada tarjeta es un `<form …className="tarjeta">`. Envolver cada tarjeta en `<div key={r.id} className="tarjeta-con-enlace">` con el `<form>` (sin `key`) y, **después** del `</form>`, `<EnlaceCalendario modo="responsable" id={r.id}/>`. Mantener el resto igual.
- `app/globals.css`: `.ap-enlace-cal { display:flex; flex-wrap:wrap; gap:8px; align-items:center; } .ap-enlace-cal code { word-break:break-all; font-size:.75rem; }`.

- [ ] **Step 5: Verificación completa**

Run: `npm test && npm run -s typecheck && npm run -s build`
Expected: todo en verde.

- [ ] **Step 6: Commit**

```bash
git add app/aperturas/EnlaceCalendario.tsx app/aperturas/accionesVisitas.ts app/aperturas/page.tsx app/aperturas/responsables/page.tsx app/globals.css tests/aperturasVisitasVista.test.mjs
git commit -m "feat(aperturas): enlace de Google Calendar en la portada y el catálogo (HD-20)"
```
