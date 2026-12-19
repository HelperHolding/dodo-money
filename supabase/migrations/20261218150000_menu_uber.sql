-- Menú Dodo y Uber Eats: liga cada producto de Uber (uber_productos) con un artículo del menú para comparar lo cobrado
-- en Uber contra la lista oficial (canal uber). Hasta hoy ningún producto de Uber estaba ligado (dodo_id nunca se llena).
-- La liga la hace solo el admin, en lote, desde Menú Dodo → Ligar Uber, mediante ligar_productos_uber.
-- Requiere 20261217120000_menu_dodo.sql (menu_articulos) y 20261218120000_uber_eats.sql (uber_productos).
-- Prueba: supabase/pruebas/20261218150000_menu_uber.sql (termina en PRUEBAS OK).
begin;
set local lock_timeout='5s';

alter table public.uber_productos add column menu_articulo_id uuid references public.menu_articulos(id);

-- p_ligas: arreglo de 1 a 2000 objetos {"id": número, "articulo_id": uuid en texto o null}. null deja el producto sin ligar.
create function public.ligar_productos_uber(p_ligas jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if not public.edita_finanzas() then raise exception 'Solo el admin liga productos de Uber.';end if;
 if p_ligas is null or jsonb_typeof(p_ligas)<>'array' or jsonb_array_length(p_ligas) not between 1 and 2000 then raise exception 'Liga inválida.';end if;
 -- case evita convertir a número o a uuid un valor que no lo es (Postgres no garantiza el orden de los OR).
 if exists(select 1 from jsonb_array_elements(p_ligas) l where case
   when jsonb_typeof(l)<>'object' or jsonb_typeof(l->'id') is distinct from 'number' then true
   when (l->>'id')::numeric<>trunc((l->>'id')::numeric) or (l->>'id')::numeric not between 1 and 9223372036854775807 then true
   when jsonb_typeof(l->'articulo_id')='null' then false
   when jsonb_typeof(l->'articulo_id') is distinct from 'string' then true
   else (l->>'articulo_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' end) then
  raise exception 'Liga inválida.';end if;
 if (select count(*) from jsonb_array_elements(p_ligas))<>(select count(distinct (l->>'id')::bigint) from jsonb_array_elements(p_ligas) l) then raise exception 'Producto repetido.';end if;
 if exists(select 1 from jsonb_array_elements(p_ligas) l where not exists(select 1 from public.uber_productos u where u.id=(l->>'id')::bigint)) then raise exception 'Producto de Uber no encontrado.';end if;
 if exists(select 1 from jsonb_array_elements(p_ligas) l where jsonb_typeof(l->'articulo_id')='string'
   and not exists(select 1 from public.menu_articulos a where a.id=(l->>'articulo_id')::uuid)) then raise exception 'Artículo no encontrado.';end if;
 update public.uber_productos u set menu_articulo_id=nullif(l->>'articulo_id','')::uuid
  from jsonb_array_elements(p_ligas) l where u.id=(l->>'id')::bigint;
 get diagnostics n=row_count;return n;
end $$;

revoke all on function public.ligar_productos_uber(jsonb) from public,anon;
grant execute on function public.ligar_productos_uber(jsonb) to authenticated;
commit;
