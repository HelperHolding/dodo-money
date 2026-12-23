-- Menú Dodo, fase 1: lista oficial de precios por artículo, sucursal y canal, con historial por fecha.
-- Ver docs/superpowers/specs/2026-12-17-menu-dodo-design.md. Escribe solo el admin mediante funciones; corporativo ve todo,
-- el gerente solo su sucursal. precios_rappi se copia aquí y queda de solo lectura.
begin;

create table public.menu_articulos (
 id uuid primary key default gen_random_uuid(),
 nombre text not null check(length(trim(nombre)) between 1 and 200),
 tipo text not null check(tipo in ('producto','combo')),
 seccion text not null check(seccion in ('pizzas','combos','snacks','postres','dips','bebidas','otros')),
 dodo_id integer references public.productos_venta(dodo_id),
 nombre_dodo text check(nombre_dodo is null or length(trim(nombre_dodo)) between 1 and 200),
 activo boolean not null default true,
 orden integer not null default 0,
 registrado_por uuid references public.perfiles(id) default auth.uid(),
 creado_en timestamptz not null default now(),
 check((tipo='producto' and dodo_id is not null and nombre_dodo is null) or (tipo='combo' and dodo_id is null))
);
create unique index menu_articulos_producto on public.menu_articulos(dodo_id) where tipo='producto';
create unique index menu_articulos_combo_dodo on public.menu_articulos(public.normalizar_nombre_producto(nombre_dodo)) where nombre_dodo is not null;

create table public.menu_combo_piezas (
 articulo_id uuid not null references public.menu_articulos(id) on delete cascade,
 grupo integer not null check(grupo between 1 and 50),
 dodo_id integer not null references public.productos_venta(dodo_id),
 cantidad integer not null check(cantidad between 1 and 50),
 primary key(articulo_id,grupo,dodo_id)
);

create table public.menu_precios (
 id uuid primary key default gen_random_uuid(),
 articulo_id uuid not null references public.menu_articulos(id),
 sucursal_id uuid not null references public.sucursales(id),
 canal text not null check(canal in ('tienda','entrega','rappi','rappi_turbo','didi','uber')),
 precio numeric(10,2) check(precio is null or (precio>0 and precio<100000)),
 se_vende boolean not null,
 vigente_desde date not null,
 nota text check(nota is null or length(nota)<=500),
 registrado_por uuid references public.perfiles(id) default auth.uid(),
 creado_en timestamptz not null default now(),
 unique(articulo_id,sucursal_id,canal,vigente_desde),
 check(not se_vende or precio is not null)
);
create index menu_precios_sucursal_canal on public.menu_precios(sucursal_id,canal,vigente_desde);

alter table public.rappi_tiendas add column canal text not null default 'rappi' check(canal in ('rappi','rappi_turbo'));
alter table public.rappi_productos add column menu_articulo_id uuid references public.menu_articulos(id);

-- Comisiones de DiDi y Uber Eats: mismas reglas que rappi_pct (fracción sobre el precio con IVA).
alter table public.pl_parametros drop constraint pl_parametros_clave_check;
alter table public.pl_parametros add constraint pl_parametros_clave_check check (clave in (
 'regalias_pct','shared_services_pct','rappi_pct','dlocal_pct','oxxo_pct','oxxo_participacion','netpay_pct','amex_pct','amex_participacion','didi_pct','uber_pct'));

alter table public.menu_articulos enable row level security;
alter table public.menu_combo_piezas enable row level security;
alter table public.menu_precios enable row level security;
create policy ver_menu_articulos on public.menu_articulos for select using(public.ve_catalogo_ventas());
create policy ver_menu_combo_piezas on public.menu_combo_piezas for select using(public.ve_catalogo_ventas());
create policy ver_menu_precios on public.menu_precios for select using(public.ve_ventas(sucursal_id));
revoke all on public.menu_articulos,public.menu_combo_piezas,public.menu_precios from public,anon,authenticated;
grant select on public.menu_articulos,public.menu_combo_piezas,public.menu_precios to authenticated;
revoke insert,update,delete on public.precios_rappi from public,anon,authenticated;

create function public.seccion_de_producto(p_dodo integer) returns text language sql stable set search_path='' as $$
 select case when p.nombre ilike 'dip %' or p.nombre ilike '% dip' then 'dips'
  else coalesce(case p.categoria::text when 'pizza' then 'pizzas' when 'snack' then 'snacks' when 'postre' then 'postres' when 'bebida' then 'bebidas' end,'otros') end
 from public.productos_venta p where p.dodo_id=p_dodo
$$;

create function public.crear_menu_articulos(p_dodo_ids integer[]) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if not public.edita_finanzas() then raise exception 'Solo el admin edita el menú.';end if;
 if p_dodo_ids is null or cardinality(p_dodo_ids) not between 1 and 2000 then raise exception 'Se requieren productos.';end if;
 insert into public.menu_articulos(nombre,tipo,seccion,dodo_id)
  select p.nombre,'producto',public.seccion_de_producto(p.dodo_id),p.dodo_id from public.productos_venta p
  where p.dodo_id=any(p_dodo_ids) and not exists(select 1 from public.menu_articulos a where a.tipo='producto' and a.dodo_id=p.dodo_id);
 get diagnostics n=row_count;return n;
end $$;

create function public.guardar_menu_precios(p_vigente date,p_renglones jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if not public.edita_finanzas() then raise exception 'Solo el admin edita el menú.';end if;
 if p_vigente is null then raise exception 'Falta la fecha desde la que rige.';end if;
 if p_renglones is null or jsonb_typeof(p_renglones)<>'array' or jsonb_array_length(p_renglones) not between 1 and 5000 then raise exception 'Se requieren renglones.';end if;
 if exists(select 1 from jsonb_array_elements(p_renglones) r where
   jsonb_typeof(r->'articulo_id')<>'string' or jsonb_typeof(r->'sucursal_id')<>'string' or jsonb_typeof(r->'se_vende')<>'boolean'
   or coalesce(r->>'canal','') not in ('tienda','entrega','rappi','rappi_turbo','didi','uber')
   or (r ? 'precio' and jsonb_typeof(r->'precio') not in ('number','null'))
   or (jsonb_typeof(r->'precio')='number' and not((r->>'precio')::numeric>0 and (r->>'precio')::numeric<100000 and (r->>'precio')::numeric=round((r->>'precio')::numeric,2)))
   or ((r->>'se_vende')::boolean and jsonb_typeof(r->'precio') is distinct from 'number')
   or (r ? 'nota' and jsonb_typeof(r->'nota') not in ('string','null'))) then
  raise exception 'Renglón inválido.';end if;
 if (select count(*) from jsonb_array_elements(p_renglones))<>(select count(distinct (r->>'articulo_id',r->>'sucursal_id',r->>'canal')) from jsonb_array_elements(p_renglones) r) then
  raise exception 'Un artículo aparece dos veces para la misma sucursal y canal.';end if;
 insert into public.menu_precios(articulo_id,sucursal_id,canal,precio,se_vende,vigente_desde,nota)
  select (r->>'articulo_id')::uuid,(r->>'sucursal_id')::uuid,r->>'canal',(r->>'precio')::numeric,(r->>'se_vende')::boolean,p_vigente,nullif(trim(r->>'nota'),'')
  from jsonb_array_elements(p_renglones) r
 on conflict(articulo_id,sucursal_id,canal,vigente_desde) do update
  set precio=excluded.precio,se_vende=excluded.se_vende,nota=excluded.nota,registrado_por=auth.uid(),creado_en=now();
 get diagnostics n=row_count;return n;
end $$;

create function public.guardar_menu_combo(p_id uuid,p_nombre text,p_seccion text,p_nombre_dodo text,p_piezas jsonb,p_rappi bigint[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare v uuid;
begin
 if not public.edita_finanzas() then raise exception 'Solo el admin edita el menú.';end if;
 if p_piezas is null or jsonb_typeof(p_piezas)<>'array' or jsonb_array_length(p_piezas) not between 1 and 100
  or exists(select 1 from jsonb_array_elements(p_piezas) x where jsonb_typeof(x->'grupo')<>'number' or jsonb_typeof(x->'dodo_id')<>'number' or jsonb_typeof(x->'cantidad')<>'number') then
  raise exception 'El combo necesita piezas válidas.';end if;
 if p_id is null then
  insert into public.menu_articulos(nombre,tipo,seccion,nombre_dodo) values(trim(p_nombre),'combo',coalesce(p_seccion,'combos'),nullif(trim(p_nombre_dodo),'')) returning id into v;
 else
  update public.menu_articulos set nombre=trim(p_nombre),seccion=coalesce(p_seccion,'combos'),nombre_dodo=nullif(trim(p_nombre_dodo),'') where id=p_id and tipo='combo' returning id into v;
  if v is null then raise exception 'Combo no encontrado.';end if;
  delete from public.menu_combo_piezas where articulo_id=v;
  update public.rappi_productos set menu_articulo_id=null where menu_articulo_id=v;
 end if;
 insert into public.menu_combo_piezas(articulo_id,grupo,dodo_id,cantidad)
  select v,(x->>'grupo')::int,(x->>'dodo_id')::int,(x->>'cantidad')::int from jsonb_array_elements(p_piezas) x;
 if exists(select 1 from public.menu_combo_piezas where articulo_id=v group by grupo having count(distinct cantidad)>1) then
  raise exception 'Las opciones de un mismo grupo llevan la misma cantidad.';end if;
 if p_rappi is not null and cardinality(p_rappi)>0 then
  update public.rappi_productos set menu_articulo_id=v where id=any(p_rappi);
 end if;
 return v;
end $$;

revoke all on function public.crear_menu_articulos(integer[]),public.guardar_menu_precios(date,jsonb),public.guardar_menu_combo(uuid,text,text,text,jsonb,bigint[]),public.seccion_de_producto(integer) from public,anon;
grant execute on function public.crear_menu_articulos(integer[]),public.guardar_menu_precios(date,jsonb),public.guardar_menu_combo(uuid,text,text,text,jsonb,bigint[]) to authenticated;

-- Copia de la lista Rappi: un artículo por producto y su historial en cada sucursal con tienda Rappi Full Service.
insert into public.menu_articulos(nombre,tipo,seccion,dodo_id)
 select distinct p.nombre,'producto',public.seccion_de_producto(p.dodo_id),p.dodo_id
 from public.precios_rappi r join public.productos_venta p using(dodo_id)
 where not exists(select 1 from public.menu_articulos a where a.tipo='producto' and a.dodo_id=p.dodo_id);
insert into public.menu_precios(articulo_id,sucursal_id,canal,precio,se_vende,vigente_desde,nota,registrado_por)
 select a.id,t.sucursal_id,'rappi',r.precio,true,r.vigente_desde,'Copiado de la lista Rappi',r.registrado_por
 from public.precios_rappi r join public.menu_articulos a on a.tipo='producto' and a.dodo_id=r.dodo_id
 cross join (select distinct sucursal_id from public.rappi_tiendas where canal='rappi') t
 on conflict do nothing;
commit;
