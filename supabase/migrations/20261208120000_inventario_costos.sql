-- Costos capturados de insumos de Dodo IS para valuar los conteos (Inventario → Costos). Ganan sobre las recepciones,
-- los costos de Dodo IS y el catálogo de costeo. Sirven para lo que no se compra por Dodo IS (ajo, parmesano, sobres…)
-- y para corregir insumos contados en otra unidad que la de compra.
-- Carga inicial: "Peperoni (old)" se contaba por rebanada y se recibía por bolsa de 5.67 kg; una rebanada pesa
-- 2.654 g (receta UC: 14 rebanadas = 37.156 g) y el kilo costó $155.47 sin IVA (bolsa de 22.68 kg a $3,526).
-- Requiere 0011 (ve_compras, edita_compras) y perfiles.
begin;
set local lock_timeout='5s';

create table public.inventario_costos(
 dodo_insumo_id text not null check(dodo_insumo_id ~ '^[0-9a-f]{32}$'),
 vigente_desde date not null check(vigente_desde >= '2024-01-01'),
 nombre text not null check(length(trim(nombre)) between 1 and 200),
 unidad text not null check(unidad in ('kg','l','pza','m')),
 costo numeric(14,6) not null check(costo > 0 and costo < 1000000),
 nota text check(nota is null or length(nota) <= 300),
 registrado_en timestamptz not null default now(),
 registrado_por uuid references public.perfiles(id),
 primary key(dodo_insumo_id, vigente_desde)
);

alter table public.inventario_costos enable row level security;
create policy ver_inventario_costos on public.inventario_costos for select using(public.ve_compras());
grant select on public.inventario_costos to authenticated;

-- Fija (o reemplaza) el costo sin IVA por unidad base de un insumo desde una fecha.
create or replace function public.fijar_costo_inventario(p_id text, p_nombre text, p_unidad text, p_costo numeric, p_desde date, p_nota text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not public.edita_compras() then raise exception 'Solo administración captura costos.'; end if;
 if p_id is null or lower(p_id) !~ '^[0-9a-f]{32}$' then raise exception 'Insumo inválido.'; end if;
 if p_costo is null or p_costo <= 0 or p_costo >= 1000000 then raise exception 'Costo inválido.'; end if;
 if p_unidad is null or p_unidad not in ('kg','l','pza','m') then raise exception 'Unidad inválida.'; end if;
 if p_desde is null or p_desde < '2024-01-01' or p_desde > current_date + 31 then raise exception 'Fecha inválida.'; end if;
 if length(trim(coalesce(p_nombre, ''))) = 0 then raise exception 'Falta el nombre del insumo.'; end if;
 insert into public.inventario_costos(dodo_insumo_id, vigente_desde, nombre, unidad, costo, nota, registrado_por)
 values(lower(p_id), p_desde, left(trim(p_nombre), 200), p_unidad, round(p_costo, 6), nullif(left(trim(coalesce(p_nota, '')), 300), ''), auth.uid())
 on conflict(dodo_insumo_id, vigente_desde) do update set nombre = excluded.nombre, unidad = excluded.unidad, costo = excluded.costo,
  nota = excluded.nota, registrado_en = now(), registrado_por = excluded.registrado_por;
end $$;

create or replace function public.quitar_costo_inventario(p_id text, p_desde date)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not public.edita_compras() then raise exception 'Solo administración captura costos.'; end if;
 delete from public.inventario_costos where dodo_insumo_id = lower(p_id) and vigente_desde = p_desde;
 if not found then raise exception 'Costo no encontrado.'; end if;
end $$;
revoke all on function public.fijar_costo_inventario(text, text, text, numeric, date, text), public.quitar_costo_inventario(text, date) from public;
grant execute on function public.fijar_costo_inventario(text, text, text, numeric, date, text), public.quitar_costo_inventario(text, date) to authenticated;

insert into public.inventario_costos(dodo_insumo_id, vigente_desde, nombre, unidad, costo, nota) values
 ('11f199939dd501657c461297b418c340', '2026-01-01', 'Peperoni (old)', 'pza', 0.412611,
  'Por rebanada: 2.654 g (receta UC, 14 rebanadas = 37.156 g) × $155.47/kg sin IVA (bolsa 22.68 kg a $3,526).');

commit;
