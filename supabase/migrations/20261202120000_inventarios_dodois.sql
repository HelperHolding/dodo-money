-- Inventarios (revisiones) de Dodo IS. El cron de la noche guarda cada revisión terminada con la llave de servicio;
-- el flujo diario de avisos de n8n (cuenta de automatización, rol admin) los lee y confirma lo que avisó por canal.
-- Son la base del cuadre de consumo real contra teórico; aquí solo se guardan y se avisan.
begin;

create table public.inventarios_dodo (
  id text primary key check (id ~ '^[0-9a-f]{32}$'),
  sucursal_id uuid not null references public.sucursales(id),
  unit_id text not null check (unit_id ~ '^[0-9a-f]{32}$'),
  plantilla text check (length(plantilla) <= 200),
  periodicidad text check (length(periodicidad) <= 40),
  -- Hora local de Dodo IS (Ciudad de México), sin zona, como la entrega la API.
  terminado_en timestamp not null,
  modificado_en timestamp,
  insumos integer not null check (insumos >= 0),
  con_existencia integer not null check (con_existencia >= 0 and con_existencia <= insumos),
  renglones jsonb not null check (jsonb_typeof(renglones) = 'array'),
  recibido_en timestamptz not null default now()
);
create index inventarios_dodo_sucursal_terminado on public.inventarios_dodo (sucursal_id, terminado_en desc);

-- Qué ya se avisó y por qué canal: un inventario nuevo («inv:<id>») o un cierre faltante («falta:<sucursal>:<YYYY-MM>»).
create table public.inventarios_dodo_avisos (
  clave text not null check (clave ~ '^(inv:[0-9a-f]{32}|falta:[0-9a-f-]{36}:[0-9]{4}-[0-9]{2})$'),
  canal text not null check (canal in ('correo', 'chat')),
  entregado_en timestamptz not null default now(),
  primary key (clave, canal)
);

alter table public.inventarios_dodo enable row level security;
alter table public.inventarios_dodo_avisos enable row level security;
create policy consultar_inventarios_dodo on public.inventarios_dodo for select using (public.ve_finanzas());
create policy consultar_inventarios_dodo_avisos on public.inventarios_dodo_avisos for select using (public.ve_finanzas());
revoke all on public.inventarios_dodo, public.inventarios_dodo_avisos from anon, authenticated;
grant select on public.inventarios_dodo, public.inventarios_dodo_avisos to authenticated;

-- n8n confirma lo que sí salió. Repetir la misma confirmación no duplica nada.
create function public.registrar_avisos_inventario(p_claves text[], p_canal text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  if not coalesce(public.edita_finanzas(), false) then raise exception 'Solo administración.'; end if;
  if p_canal is null or p_canal not in ('correo', 'chat') then raise exception 'Canal inválido.'; end if;
  if p_claves is null or cardinality(p_claves) > 500 then raise exception 'Se aceptan hasta 500 claves.'; end if;
  insert into public.inventarios_dodo_avisos (clave, canal)
    select distinct c, p_canal from unnest(p_claves) as c
    on conflict (clave, canal) do nothing;
  get diagnostics v = row_count;
  return v;
end $$;
revoke all on function public.registrar_avisos_inventario(text[], text) from public, anon;
grant execute on function public.registrar_avisos_inventario(text[], text) to authenticated;

-- La bitácora de sincronizaciones también registra las corridas de inventarios.
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.dodois_sincronizaciones'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%tipo%' loop
    execute format('alter table public.dodois_sincronizaciones drop constraint %I', c);
  end loop;
end $$;
alter table public.dodois_sincronizaciones add constraint dodois_sincronizaciones_tipo_check
  check (tipo in ('ventas', 'recepciones', 'mermas', 'inventarios'));

commit;
