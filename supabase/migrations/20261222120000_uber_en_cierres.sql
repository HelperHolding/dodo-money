-- Uber Eats aparte en el arqueo de turno y en el cierre del día. Antes se capturaba dentro de Rappi, porque Dodo IS
-- registra esos pedidos como Rappi. Los registros anteriores no cambian: arqueos con uber en null y cierres con uber 0.
-- Requiere 0001, 0017 y 20261218120000. Correr ANTES de publicar la pantalla. Prueba: supabase/pruebas/20261222120000_uber_en_cierres.sql.
begin;
set local lock_timeout='5s';
do $$ begin
 if to_regprocedure('public.editar_anular_gasto_admin(uuid,uuid,bigint,text,jsonb,text)') is null or to_regclass('public.uber_ordenes') is null then
  raise exception 'Este no es el proyecto de dodo-money.';
 end if;
end $$;
alter table public.arqueos
 add column uber_real numeric(12,2) check(uber_real>=0),
 add column uber_sistema numeric(12,2) check(uber_sistema>=0);
alter table public.cierres_dia add column uber numeric(12,2) not null default 0 check(uber>=0);
-- Los totales son columnas calculadas: se rehacen con Uber incluido (con uber 0 dan lo mismo que antes).
alter table public.cierres_dia drop column venta_total, drop column venta_neta, drop column ticket_promedio;
alter table public.cierres_dia
 add column venta_total numeric(12,2) generated always as (efectivo+tarjeta+app+rappi+uber) stored,
 add column venta_neta numeric(12,2) generated always as (efectivo+tarjeta+app+rappi+uber-iva) stored,
 add column ticket_promedio numeric(12,2) generated always as (
  case when transacciones>0 then round((efectivo+tarjeta+app+rappi+uber-iva)/transacciones,2) else 0 end) stored;
notify pgrst,'reload schema';
commit;
select 'UBER EN CIERRES OK' as resultado;
