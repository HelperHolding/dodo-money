-- Ventas de Uber Eats desde el portal Uber Eats Manager (extractor en el servidor de n8n → /api/uber/importar).
-- Desde el 17-dic-2026 La Calma vende por Uber Eats. Operación los captura en Dodo IS como call center, pero la
-- sincronización de Dodo IS ignora esos pedidos (PR #150): la venta de Uber Eats sale de aquí.
-- Venta = subtotal del portal (precio de menú con IVA, antes de la promoción que paga el restaurante). La promoción,
-- comisión de Uber, cargo por oferta, ajuste de marketing, retenciones y neto se guardan aparte por pedido.
-- No se guardan nombres, teléfonos ni direcciones de clientes o repartidores.
-- Requiere 0006 (ve_catalogo_ventas, productos_venta), 0012 (hoy_mx), 0025 (edita_finanzas) y
-- 20261127160000 (sucursales_ventas). Prueba: supabase/pruebas/20261218120000_uber_eats.sql (termina en PRUEBAS OK).
begin;
set local lock_timeout='5s';

create table public.uber_tiendas(
  id uuid primary key,
  nombre text not null check(length(nombre) between 1 and 200),
  sucursal_id uuid not null references public.sucursales(id)
);

create table public.uber_productos(
  id bigint generated always as identity primary key,
  clave text not null unique check(clave ~ '^[0-9a-f]{64}$'),
  nombre text not null check(length(nombre) between 1 and 1600),
  dodo_id integer references public.productos_venta(dodo_id)
);

create table public.uber_ordenes(
  uber_id uuid primary key,
  pedido text not null check(pedido ~ '^[0-9A-Za-z]{3,20}$'),
  tienda_id uuid not null references public.uber_tiendas(id),
  sucursal_id uuid not null references public.sucursales(id),
  fecha date not null check(fecha<=public.hoy_mx()),
  hora time not null,
  estado text not null check(estado in ('Finalizado','Cancelado')),
  subtotal numeric(16,2) not null check(subtotal>=0 and subtotal<1e12),
  promo_restaurante numeric(16,2) not null check(promo_restaurante>=0 and promo_restaurante<1e12),
  comision numeric(16,2) not null check(comision>=0 and comision<1e12),
  cargo_oferta numeric(16,2) not null check(cargo_oferta>=0 and cargo_oferta<1e12),
  ajuste_marketing numeric(16,2) not null check(ajuste_marketing>-1e12 and ajuste_marketing<1e12),
  retencion_iva numeric(16,2) not null check(retencion_iva>=0 and retencion_iva<1e12),
  retencion_isr numeric(16,2) not null check(retencion_isr>=0 and retencion_isr<1e12),
  otros numeric(16,2) not null check(otros>-1e12 and otros<1e12),
  neto numeric(16,2) not null check(neto>-1e12 and neto<1e12),
  conceptos jsonb not null default '{}' check(jsonb_typeof(conceptos)='object'),
  sumar boolean not null default true,
  archivo text not null check(length(archivo) between 1 and 255),
  huella text not null check(huella ~ '^[0-9a-f]{64}$'),
  registrado_en timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id),
  fuente_cambiada_en timestamptz,
  fuente_cambiada_por uuid references public.perfiles(id),
  check(subtotal-promo_restaurante-comision-cargo_oferta+ajuste_marketing-retencion_iva-retencion_isr+otros=neto)
);
create index uber_ordenes_sucursal_fecha on public.uber_ordenes(sucursal_id,fecha,uber_id);

create table public.uber_lineas(
  uber_id uuid not null references public.uber_ordenes(uber_id) on delete cascade,
  linea integer not null check(linea>0),
  producto_id bigint not null references public.uber_productos(id),
  nombre text not null check(length(nombre) between 1 and 500),
  opciones text not null check(length(opciones)<=1000),
  cantidad integer not null check(cantidad between 1 and 10000),
  importe numeric(16,2) not null check(importe>=0 and importe<1e12),
  primary key(uber_id,linea)
);
create index uber_lineas_producto on public.uber_lineas(producto_id);

alter table public.uber_tiendas enable row level security;
alter table public.uber_productos enable row level security;
alter table public.uber_ordenes enable row level security;
alter table public.uber_lineas enable row level security;
-- Mismo permiso que el resto de Ventas (20261127160000): la lista de sucursales visibles se calcula una vez por consulta.
create policy leer_uber_tiendas on public.uber_tiendas for select using (sucursal_id = any ((select public.sucursales_ventas())::uuid[]));
create policy leer_uber_productos on public.uber_productos for select using ((select public.ve_catalogo_ventas()));
create policy leer_uber_ordenes on public.uber_ordenes for select using (sucursal_id = any ((select public.sucursales_ventas())::uuid[]));
create policy leer_uber_lineas on public.uber_lineas for select
  using (exists (select 1 from public.uber_ordenes o where o.uber_id = uber_lineas.uber_id and o.sucursal_id = any ((select public.sucursales_ventas())::uuid[])));
revoke all on public.uber_tiendas, public.uber_productos, public.uber_ordenes, public.uber_lineas from anon, authenticated;
grant select on public.uber_tiendas, public.uber_productos, public.uber_ordenes, public.uber_lineas to authenticated;

-- Alta o actualización de pedidos de una tienda. Reimportar no duplica: actualiza montos, estado y renglones de los
-- pedidos incluidos y conserva la elección manual de fuente (sumar). No borra pedidos ausentes del envío.
create function public.importar_uber(p_sucursal uuid, p_tienda jsonb, p_archivo text, p_huella text, p_ordenes jsonb, p_productos jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare tienda uuid; nombre_tienda text; reemplazadas integer; orden record;
begin
  if not edita_finanzas() then raise exception 'Solo el admin importa Uber Eats.';end if;
  if p_sucursal is null or not exists(select 1 from sucursales where id=p_sucursal) or p_archivo is null or length(trim(p_archivo)) not between 1 and 255 or p_huella is null or p_huella !~ '^[0-9a-f]{64}$' then raise exception 'Sucursal o archivo inválido.';end if;
  if p_tienda is null or jsonb_typeof(p_tienda)<>'object' or coalesce(p_tienda->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or length(coalesce(p_tienda->>'nombre','')) not between 1 and 200 then raise exception 'Tienda inválida.';end if;
  tienda:=(p_tienda->>'id')::uuid; nombre_tienda:=p_tienda->>'nombre';
  if p_ordenes is null or p_productos is null or jsonb_typeof(p_ordenes)<>'array' or jsonb_typeof(p_productos)<>'array' then raise exception 'Se requieren pedidos y productos.';end if;
  if jsonb_array_length(p_ordenes) not between 1 and 5000 or jsonb_array_length(p_productos)>50000 then raise exception 'Envía un periodo más corto.';end if;
  if exists(select 1 from jsonb_array_elements(p_ordenes) e where jsonb_typeof(e)<>'object'
    or coalesce(e->>'uber_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or coalesce(e->>'fecha','') !~ '^\d{4}-\d{2}-\d{2}$' or jsonb_typeof(e->'conceptos') is distinct from 'object') then raise exception 'Pedido inválido.';end if;
  if exists(select 1 from jsonb_to_recordset(p_ordenes) as o(uber_id uuid,pedido text,fecha date,hora text,estado text,subtotal numeric,promo_restaurante numeric,comision numeric,cargo_oferta numeric,ajuste_marketing numeric,retencion_iva numeric,retencion_isr numeric,otros numeric,neto numeric)
    where pedido is null or pedido !~ '^[0-9A-Za-z]{3,20}$' or fecha is null or fecha>hoy_mx() or hora is null or hora !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or estado is null or estado not in ('Finalizado','Cancelado')
    or subtotal is null or not(subtotal>=0 and subtotal<1e12) or subtotal<>round(subtotal,2)
    or promo_restaurante is null or not(promo_restaurante>=0 and promo_restaurante<1e12) or promo_restaurante<>round(promo_restaurante,2)
    or comision is null or not(comision>=0 and comision<1e12) or comision<>round(comision,2)
    or cargo_oferta is null or not(cargo_oferta>=0 and cargo_oferta<1e12) or cargo_oferta<>round(cargo_oferta,2)
    or ajuste_marketing is null or not(abs(ajuste_marketing)<1e12) or ajuste_marketing<>round(ajuste_marketing,2)
    or retencion_iva is null or not(retencion_iva>=0 and retencion_iva<1e12) or retencion_iva<>round(retencion_iva,2)
    or retencion_isr is null or not(retencion_isr>=0 and retencion_isr<1e12) or retencion_isr<>round(retencion_isr,2)
    or otros is null or not(abs(otros)<1e12) or otros<>round(otros,2)
    or neto is null or not(abs(neto)<1e12) or neto<>round(neto,2)
    or subtotal-promo_restaurante-comision-cargo_oferta+ajuste_marketing-retencion_iva-retencion_isr+otros<>neto) then raise exception 'Pedido inválido.';end if;
  if exists(select 1 from jsonb_to_recordset(p_ordenes) as o(uber_id uuid) group by uber_id having count(*)>1) then raise exception 'Pedidos repetidos.';end if;
  perform pg_advisory_xact_lock(hashtextextended('uber:'||tienda::text,0));
  for orden in select uber_id from jsonb_to_recordset(p_ordenes) as o(uber_id uuid) order by uber_id loop
    perform pg_advisory_xact_lock(hashtextextended('uber:orden:'||orden.uber_id::text,0));
  end loop;
  if exists(select 1 from uber_tiendas where id=tienda and sucursal_id<>p_sucursal) then raise exception 'La tienda Uber Eats ya está ligada a otra sucursal.';end if;
  if exists(select 1 from uber_ordenes r join jsonb_to_recordset(p_ordenes) as o(uber_id uuid) using(uber_id) where r.tienda_id<>tienda or r.sucursal_id<>p_sucursal) then raise exception 'Un pedido pertenece a otra tienda o sucursal.';end if;
  if exists(select 1 from jsonb_to_recordset(p_productos) as p(uber_id uuid,linea integer,nombre text,opciones text,cantidad integer,importe numeric,clave text)
    where not exists(select 1 from jsonb_to_recordset(p_ordenes) as o(uber_id uuid) where o.uber_id=p.uber_id)
    or linea is null or linea<1 or nombre is null or length(nombre) not between 1 and 500 or opciones is null or length(opciones)>1000 or cantidad is null or cantidad not between 1 and 10000
    or importe is null or not(importe>=0 and importe<1e12) or importe<>round(importe,2) or clave is null or clave !~ '^[0-9a-f]{64}$') then raise exception 'Producto inválido.';end if;
  if exists(select 1 from jsonb_to_recordset(p_productos) as p(uber_id uuid) group by uber_id having count(*)>200) then raise exception 'Envía un periodo más corto.';end if;
  if exists(select 1 from jsonb_to_recordset(p_productos) as p(uber_id uuid,linea integer) group by uber_id,linea having count(*)>1) then raise exception 'Renglones repetidos.';end if;
  -- Un pedido finalizado trae sus productos y suman su subtotal; uno cancelado puede llegar sin productos.
  if exists(select 1 from jsonb_to_recordset(p_ordenes) as o(uber_id uuid,estado text,subtotal numeric)
    where (o.estado='Finalizado' or exists(select 1 from jsonb_to_recordset(p_productos) as p(uber_id uuid) where p.uber_id=o.uber_id))
    and o.subtotal is distinct from (select sum(importe) from jsonb_to_recordset(p_productos) as p(uber_id uuid,importe numeric) where p.uber_id=o.uber_id)) then raise exception 'Los productos no cuadran con los pedidos.';end if;
  select count(*) into reemplazadas from uber_ordenes r join jsonb_to_recordset(p_ordenes) as o(uber_id uuid) using(uber_id);
  insert into uber_tiendas values(tienda,nombre_tienda,p_sucursal) on conflict(id) do update set nombre=excluded.nombre;
  insert into uber_productos(clave,nombre) select distinct on (clave) clave,nombre||case when opciones='' then '' else ' · '||opciones end
    from jsonb_to_recordset(p_productos) as p(clave text,nombre text,opciones text) order by clave on conflict(clave) do nothing;
  insert into uber_ordenes(uber_id,pedido,tienda_id,sucursal_id,fecha,hora,estado,subtotal,promo_restaurante,comision,cargo_oferta,ajuste_marketing,retencion_iva,retencion_isr,otros,neto,conceptos,archivo,huella,registrado_por)
    select o.uber_id,o.pedido,tienda,p_sucursal,o.fecha,o.hora,o.estado,o.subtotal,o.promo_restaurante,o.comision,o.cargo_oferta,o.ajuste_marketing,o.retencion_iva,o.retencion_isr,o.otros,o.neto,o.conceptos,p_archivo,p_huella,auth.uid()
    from jsonb_to_recordset(p_ordenes) as o(uber_id uuid,pedido text,fecha date,hora time,estado text,subtotal numeric,promo_restaurante numeric,comision numeric,cargo_oferta numeric,ajuste_marketing numeric,retencion_iva numeric,retencion_isr numeric,otros numeric,neto numeric,conceptos jsonb)
    on conflict(uber_id) do update set pedido=excluded.pedido,fecha=excluded.fecha,hora=excluded.hora,estado=excluded.estado,subtotal=excluded.subtotal,promo_restaurante=excluded.promo_restaurante,
      comision=excluded.comision,cargo_oferta=excluded.cargo_oferta,ajuste_marketing=excluded.ajuste_marketing,retencion_iva=excluded.retencion_iva,retencion_isr=excluded.retencion_isr,
      otros=excluded.otros,neto=excluded.neto,conceptos=excluded.conceptos,archivo=excluded.archivo,huella=excluded.huella,registrado_por=excluded.registrado_por,registrado_en=now();
  delete from uber_lineas l using jsonb_to_recordset(p_ordenes) as o(uber_id uuid) where l.uber_id=o.uber_id;
  insert into uber_lineas select p.uber_id,p.linea,c.id,p.nombre,p.opciones,p.cantidad,p.importe
    from jsonb_to_recordset(p_productos) as p(uber_id uuid,linea integer,nombre text,opciones text,cantidad integer,importe numeric,clave text) join uber_productos c using(clave);
  return jsonb_build_object('ordenes',jsonb_array_length(p_ordenes),'actualizadas',reemplazadas);
end $$;

-- Excepciones: un pedido que no debe sumar (p. ej. una prueba) o que vuelve a sumar. Reimportar conserva la elección.
create function public.fuente_orden_uber(p_id uuid, p_sumar boolean) returns void
language plpgsql security definer set search_path=public as $$
begin
  if not edita_finanzas() then raise exception 'Solo el admin cambia la fuente.';end if;
  if p_sumar is null then raise exception 'Fuente inválida.';end if;
  update uber_ordenes set sumar=p_sumar,fuente_cambiada_en=now(),fuente_cambiada_por=auth.uid() where uber_id=p_id;
  if not found then raise exception 'Pedido Uber Eats no encontrado.';end if;
end $$;

revoke execute on function public.importar_uber(uuid,jsonb,text,text,jsonb,jsonb), public.fuente_orden_uber(uuid,boolean) from public, anon;
grant execute on function public.importar_uber(uuid,jsonb,text,text,jsonb,jsonb), public.fuente_orden_uber(uuid,boolean) to authenticated;

-- La tienda de Uber Eats («Dodo Pizza (La Calma)») es la misma cocina que la tienda Rappi MX1930486109: queda ligada a su
-- sucursal (Zapopan-1 La Calma) y el extractor no tiene que mandar la sucursal. Si no hubiera esa tienda Rappi, el
-- importador pide «sucursal» en el primer envío.
do $$ begin
  if to_regclass('public.rappi_tiendas') is not null then
    execute $q$insert into uber_tiendas(id,nombre,sucursal_id)
      select 'ce69fca5-d59f-5b87-a1f1-6cede19be2e3'::uuid,'Dodo Pizza (La Calma)',sucursal_id from rappi_tiendas where id='MX1930486109'
      on conflict (id) do nothing$q$;
  end if;
end $$;
commit;
