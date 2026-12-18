-- Reprogramación de pagos (18/12/2026). Correr en el SQL Editor del proyecto de PRODUCCIÓN.
-- Problema reportado: pagos que según la nota iban en otra fecha aparecían vencidos o para hoy. Si una fecha solo está
-- en la nota y no en «Día de pago», Pagos usa el día sugerido: las vencidas y las que vencen antes del próximo viernes
-- caen en «Por pagar hoy». Las que tienen una fecha programada que ya pasó sin pagarse aparecen atrasadas.
--
-- CORRIDO el 18/12/2026 por Sebastián en producción. El bloque 1 dio 0 «aplicar» y 6 «decidir»: 5 programadas en fechas
-- que ya pasaron (2, 4 y 11 de diciembre) y 1 con la fecha solo en la nota (Begoser 40 %, formato «25-dic», que este
-- lector no reconoce). Con el bloque 2 se reprogramaron las 6 al 23/12, con 6 cambios en el historial y 3 notas; se
-- verificó después con una consulta.
--
-- BLOQUE 1 (solo lectura): lista cada factura por pagar con el problema, la fecha que encontré en su nota y la propuesta.
-- BLOQUE 2 (aplica): programa con la función de la app (programar_pago_detalle), así queda en el historial de cada
-- factura a nombre de Sebastián. Toca las filas «aplicar» y las «decidir» capturadas en reprogramar_manual.
--
-- Fechas en la nota: 20/12/2026, 20-12-26, 20/12, «20 de diciembre (de 2026)». Día/mes al estilo México. Sin año, toma el
-- de la nota (o el siguiente si quedaría más de 31 días antes de escribirla). Solo cuentan notas que hablan de pago o
-- programación; se usa la más reciente.

-- ============ BLOQUE 1: REVISIÓN (solo lectura). Corre esto primero y revisa la columna fecha_en_nota. ============
-- El SQL Editor no tiene usuario y los saldos solo se calculan para quien ve Compras: sin esta línea todo sale vacío.
select set_config('request.jwt.claims', jsonb_build_object('sub', u.id, 'role', 'authenticated')::text, false)
  from auth.users u
 where lower(u.email) = 'scervera@dodopizza.mx'
   and exists (select 1 from public.perfiles pf where pf.id = u.id and pf.rol::text = 'admin' and pf.activo);

with hoy as (select public.hoy_mx() as d),
notas as (
 select cn.factura_id, cn.texto, cn.creado_en from public.compra_notas cn where cn.factura_id is not null
 union all
 select f.id, f.revision_nota, coalesce(f.revisada_en, f.creado_en) from public.facturas f where coalesce(f.revision_nota, '') <> ''
),
relevantes as (
 select distinct on (factura_id) factura_id, texto, creado_en,
  regexp_match(texto, '(?<![0-9])([0-9]{1,2})[/.-]([0-9]{1,2})(?:[/.-]([0-9]{2,4}))?(?![0-9])') as num,
  regexp_match(lower(texto), '(?<![0-9])([0-9]{1,2})\s+de\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[a-z]*(?:\s+(?:de|del)\s+([0-9]{4}))?') as txt
 from notas where texto ~* '(program|pag[oaá]|transfer|dep[oó]sit)'
 order by factura_id, creado_en desc
),
partes as (
 select rl.*, (rl.creado_en at time zone 'America/Mexico_City')::date as nota_el,
  coalesce(rl.num[1], rl.txt[1])::int as dia,
  coalesce(rl.num[2]::int, array_position(array['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'], rl.txt[2])) as mes,
  nullif(coalesce(rl.num[3], rl.txt[3]), '')::int as anio
 from relevantes rl
),
fechas as (
 select pt.factura_id, pt.texto, pt.nota_el,
  case when pt.dia between 1 and 31 and pt.mes between 1 and 12 then (
   select case when pt.anio is null and f0 < pt.nota_el - 31 then (f0 + interval '1 year')::date else f0 end
   from (select make_date(a, pt.mes, least(pt.dia, extract(day from (make_date(a, pt.mes, 1) + interval '1 month - 1 day'))::int)) as f0
         from (select case when pt.anio is null then extract(year from pt.nota_el)::int when pt.anio < 100 then 2000 + pt.anio else pt.anio end as a) y) x
  ) end as fecha_nota
 from partes pt
),
base as (
 select f.id, coalesce(pr.nombre_comercial, pr.razon_social) as proveedor,
  coalesce(nullif(concat_ws('-', f.serie, f.folio), ''), left(coalesce(f.uuid, f.uuid_manual, f.id::text), 8)) as factura,
  f.saldo, f.vence_el, f.pago_programado_el as programada, f.pago_programado_forma::text as forma,
  fe.fecha_nota, fe.texto as nota, h.d as hoy
 from public.facturas_saldo f
 cross join hoy h
 left join public.proveedores pr on pr.id = f.proveedor_id
 left join fechas fe on fe.factura_id = f.id
 where f.tipo = 'ingreso' and f.estado in ('por_pagar', 'parcial') and f.saldo > 0
),
revision as (
 select b.*,
  case
   when b.fecha_nota >= b.hoy and b.programada is distinct from b.fecha_nota then 'aplicar'
   when b.programada < b.hoy then 'decidir'
   when b.programada is null and b.nota is not null and (b.fecha_nota is null or b.fecha_nota < b.hoy) then 'decidir'
  end as accion,
  case
   when b.fecha_nota >= b.hoy and b.programada is null then 'La nota dice ' || to_char(b.fecha_nota, 'DD/MM/YYYY') || ' pero no tiene día de pago programado'
   when b.fecha_nota >= b.hoy then 'La nota dice ' || to_char(b.fecha_nota, 'DD/MM/YYYY') || ' pero está programada el ' || to_char(b.programada, 'DD/MM/YYYY')
   when b.programada < b.hoy then 'Programada el ' || to_char(b.programada, 'DD/MM/YYYY') || ', ya pasó y sigue sin pagarse'
   when b.fecha_nota is not null then 'La nota dice ' || to_char(b.fecha_nota, 'DD/MM/YYYY') || ' (ya pasó) y no tiene día de pago'
   else 'Habla de pago en la nota pero no encontré una fecha'
  end as motivo,
  case when b.fecha_nota >= b.hoy then b.fecha_nota end as fecha_propuesta,
  coalesce(b.forma, case when b.nota ~* 'efectivo' then 'efectivo' when b.nota ~* 'cheque' then 'cheque' when b.nota ~* 'tarjeta' then 'tarjeta' else 'transferencia' end) as forma_propuesta
 from base b
)
select accion, count(*) filter (where accion = 'aplicar') over () as filas_aplicar,
 proveedor, factura, saldo, vence_el, programada, fecha_propuesta, forma_propuesta, motivo, nota, id
from revision where accion is not null
order by accion, coalesce(fecha_propuesta, programada, vence_el), proveedor;


-- ============ BLOQUE 2: APLICACIÓN. v_esperado = filas_aplicar del bloque 1. Corre todo junto. ============
-- reprogramar_manual: las facturas «decidir» que se reprograman, con su id (columna id del bloque 1), la fecha (desde
-- hoy), la forma prevista y, opcional, una nota interna que se agrega a la factura.
-- Valores del 18/12/2026: el bloque 1 dio 0 filas «aplicar» y 6 «decidir»; Sebastián eligió el miércoles 23/12 para todas.
begin;
create temp table reprogramar_manual(id uuid primary key, fecha date not null, forma text not null, nota text) on commit drop;
insert into reprogramar_manual values
 ('d157ddc9-2086-4c36-a23e-4b9be57bf744', '2026-12-23', 'transferencia', null), -- Hobart lavaloza (era 02/12)
 ('88c63a10-f4ef-44d5-80ba-26f5ab538f9c', '2026-12-23', 'tarjeta', '18-dic: aún no se compra; se compra con tarjeta. Reprogramado al 23-dic.'), -- Mercado Libre (era 02/12)
 ('ad55581e-a80a-4f34-b893-be6c2b0d30df', '2026-12-23', 'transferencia', null), -- Begoser BB-22158 (era 04/12)
 ('bff8ae9a-402b-47ce-a278-5e506dbc93e8', '2026-12-23', 'transferencia', '18-dic: se paga con Master Sitru (PayWise). Reprogramado al 23-dic.'), -- Meta Ads (era 04/12)
 ('1a606da4-477f-4757-a95c-54abf419ef7f', '2026-12-23', 'transferencia', null), -- Juan Pablo Coronado (era 11/12)
 ('3e322722-1e95-45bc-a2e4-193f9b98f2ff', '2026-12-23', 'transferencia', '18-dic: programado al miércoles 23-dic (el 25 es feriado). Confirmar que llegó la factura del 40 % antes de pagar.'); -- Begoser 40 % cámaras OC-0117

do $$
declare
 v_esperado integer := 0; -- ← número de filas «aplicar» del bloque 1
 v_autor uuid; v_fila record; v_auto integer := 0; v_manual integer := 0;
begin
 -- Candado: otro proyecto de Supabase también tiene facturas y una tabla perfiles distinta (user_id, sin id).
 if to_regclass('public.factura_programacion_historial') is null or to_regprocedure('public.programar_pago_detalle(uuid,date,text)') is null
    or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'perfiles' and column_name = 'id') then
  raise exception 'Este no es el proyecto de dodo-money. Cambia arriba al proyecto de producción de dodo-money (el de NEXT_PUBLIC_SUPABASE_URL en Vercel) y vuelve a correrlo.';
 end if;
 -- SQL Editor atribuye la operación al administrador que la pidió.
 select u.id into strict v_autor from auth.users u
  where lower(u.email) = 'scervera@dodopizza.mx'
    and exists (select 1 from public.perfiles pf where pf.id = u.id and pf.rol::text = 'admin' and pf.activo);
 perform set_config('request.jwt.claims', jsonb_build_object('sub', v_autor, 'role', 'authenticated')::text, true);

 create temp table reprogramar_auto on commit drop as
 with hoy as (select public.hoy_mx() as d),
 notas as (
  select cn.factura_id, cn.texto, cn.creado_en from public.compra_notas cn where cn.factura_id is not null
  union all
  select f.id, f.revision_nota, coalesce(f.revisada_en, f.creado_en) from public.facturas f where coalesce(f.revision_nota, '') <> ''
 ),
 relevantes as (
  select distinct on (factura_id) factura_id, texto, creado_en,
   regexp_match(texto, '(?<![0-9])([0-9]{1,2})[/.-]([0-9]{1,2})(?:[/.-]([0-9]{2,4}))?(?![0-9])') as num,
   regexp_match(lower(texto), '(?<![0-9])([0-9]{1,2})\s+de\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[a-z]*(?:\s+(?:de|del)\s+([0-9]{4}))?') as txt
  from notas where texto ~* '(program|pag[oaá]|transfer|dep[oó]sit)'
  order by factura_id, creado_en desc
 ),
 partes as (
  select rl.*, (rl.creado_en at time zone 'America/Mexico_City')::date as nota_el,
   coalesce(rl.num[1], rl.txt[1])::int as dia,
   coalesce(rl.num[2]::int, array_position(array['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'], rl.txt[2])) as mes,
   nullif(coalesce(rl.num[3], rl.txt[3]), '')::int as anio
  from relevantes rl
 ),
 fechas as (
  select pt.factura_id, pt.texto, pt.nota_el,
   case when pt.dia between 1 and 31 and pt.mes between 1 and 12 then (
    select case when pt.anio is null and f0 < pt.nota_el - 31 then (f0 + interval '1 year')::date else f0 end
    from (select make_date(a, pt.mes, least(pt.dia, extract(day from (make_date(a, pt.mes, 1) + interval '1 month - 1 day'))::int)) as f0
          from (select case when pt.anio is null then extract(year from pt.nota_el)::int when pt.anio < 100 then 2000 + pt.anio else pt.anio end as a) y) x
   ) end as fecha_nota
  from partes pt
 )
 select f.id, fe.fecha_nota as fecha,
  coalesce(f.pago_programado_forma::text, case when fe.texto ~* 'efectivo' then 'efectivo' when fe.texto ~* 'cheque' then 'cheque' when fe.texto ~* 'tarjeta' then 'tarjeta' else 'transferencia' end) as forma
 from public.facturas_saldo f cross join hoy h join fechas fe on fe.factura_id = f.id
 where f.tipo = 'ingreso' and f.estado in ('por_pagar', 'parcial') and f.saldo > 0
  and fe.fecha_nota >= h.d and f.pago_programado_el is distinct from fe.fecha_nota;

 select count(*) into v_auto from reprogramar_auto;
 if v_auto <> v_esperado then
  raise exception 'Hay % facturas para reprogramar desde la nota y esperabas %. Revisa el bloque 1 y corrige v_esperado.', v_auto, v_esperado;
 end if;
 if exists (select 1 from reprogramar_manual rm join reprogramar_auto ra using (id)) then
  raise exception 'Una factura de manual(...) ya se reprograma desde su nota. Quítala de manual.';
 end if;

 for v_fila in select id, fecha, forma from reprogramar_auto union all select id, fecha, forma from reprogramar_manual order by 1 loop
  perform public.programar_pago_detalle(v_fila.id, v_fila.fecha, v_fila.forma);
 end loop;
 for v_fila in select id, nota from reprogramar_manual where nota is not null order by 1 loop
  perform public.agregar_compra_nota(gen_random_uuid(), 'factura', v_fila.id, v_fila.nota);
 end loop;
 select count(*) into v_manual from reprogramar_manual;
 raise notice 'Reprogramadas: % desde la nota y % a mano.', v_auto, v_manual;
end $$;
commit;
