-- Shared Services: Master Sitru se lo cobra a Helper Comercializadora Master. Se calcula como las regalías de Dodo
-- (venta neta sin IVA de cada día × el % vigente) con su propio parámetro: 2.5 % desde noviembre de 2026.
begin;

do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.pl_parametros'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%clave%' loop
    execute format('alter table public.pl_parametros drop constraint %I', c);
  end loop;
end $$;
alter table public.pl_parametros add constraint pl_parametros_clave_check check (clave in (
  'regalias_pct', 'shared_services_pct', 'rappi_pct', 'dlocal_pct', 'oxxo_pct', 'oxxo_participacion', 'netpay_pct', 'amex_pct', 'amex_participacion'));

insert into public.pl_parametros (clave, valor, vigente_desde) values ('shared_services_pct', 0.025, '2026-11-01')
  on conflict (clave, vigente_desde) do nothing;

commit;
