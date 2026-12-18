-- Pagos de aguinaldo (Nómina → Aguinaldo): cada transferencia a una persona de Personal, con su comprobante.
-- El aguinaldo ya se provisiona cada mes en el P&L; estos pagos se registran contra esa provisión y NO suman gasto.
-- El flujo de efectivo sigue saliendo de la conciliación bancaria.
begin;
set local lock_timeout = '5s';

create table public.nomina_pagos (
  id uuid primary key default gen_random_uuid(),
  concepto text not null check (concepto = 'aguinaldo'),
  anio integer not null check (anio between 2020 and 2100),
  personal_id uuid not null references public.personal(id),
  empresa_rfc text not null references public.razones_sociales(rfc),
  monto numeric(12,2) not null check (monto > 0),
  fecha date not null,
  referencia text not null check (length(trim(referencia)) between 1 and 80),
  comprobante_ruta text not null,
  creado_por uuid not null references public.perfiles(id),
  creado_en timestamptz not null default now(),
  anulado_en timestamptz,
  anulado_por uuid references public.perfiles(id),
  motivo_anulacion text
);
-- La misma transferencia no se registra dos veces.
create unique index nomina_pagos_referencia_unica on public.nomina_pagos (empresa_rfc, lower(trim(referencia))) where anulado_en is null;
create index nomina_pagos_anio on public.nomina_pagos (concepto, anio);

alter table public.nomina_pagos enable row level security;
create policy consulta_nomina_pagos on public.nomina_pagos for select using (public.ve_finanzas());
revoke all on public.nomina_pagos from public, anon, authenticated;
grant select on public.nomina_pagos to authenticated;

create function public.registrar_pago_nomina(p_concepto text, p_anio integer, p_personal uuid, p_empresa text, p_monto numeric,
  p_fecha date, p_referencia text, p_comprobante text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not coalesce(public.edita_finanzas(), false) then raise exception 'Solo administración registra o anula pagos de nómina.'; end if;
  if p_concepto is distinct from 'aguinaldo' then raise exception 'Por ahora solo se registran pagos de aguinaldo.'; end if;
  if p_anio is null or p_anio < 2020 or p_anio > 2100 then raise exception 'Elige el año del aguinaldo.'; end if;
  if not exists (select 1 from public.personal where id = p_personal) then raise exception 'Elige a la persona de Personal.'; end if;
  if not exists (select 1 from public.razones_sociales where rfc = p_empresa and activa) then raise exception 'Elige la razón social que paga.'; end if;
  if p_monto is null or p_monto = 'NaN'::numeric or p_monto <= 0 or p_monto <> round(p_monto, 2) or p_monto > 9999999 then
    raise exception 'Revisa el monto: mayor que cero y hasta dos decimales.'; end if;
  if p_fecha is null or p_fecha > public.hoy_mx() then raise exception 'La fecha del pago no puede ser futura.'; end if;
  if p_fecha < make_date(p_anio, 1, 1) then raise exception 'La fecha no puede ser anterior al año del aguinaldo.'; end if;
  if length(trim(coalesce(p_referencia, ''))) not between 1 and 80 then raise exception 'Escribe la clave de rastreo o referencia (hasta 80 caracteres).'; end if;
  if p_comprobante is null or p_comprobante !~ ('^aguinaldo/' || p_anio || '/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$') then raise exception 'Adjunta el comprobante (PDF o foto).'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'nomina-comprobantes' and name = p_comprobante) then raise exception 'No se encontró el comprobante subido.'; end if;
  if exists (select 1 from public.nomina_pagos where empresa_rfc = p_empresa and lower(trim(referencia)) = lower(trim(p_referencia)) and anulado_en is null) then
    raise exception 'Esa referencia ya está registrada para esta razón social.'; end if;
  insert into public.nomina_pagos (concepto, anio, personal_id, empresa_rfc, monto, fecha, referencia, comprobante_ruta, creado_por)
    values (p_concepto, p_anio, p_personal, p_empresa, p_monto, p_fecha, trim(p_referencia), p_comprobante, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create function public.anular_pago_nomina(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare v public.nomina_pagos;
begin
  if not coalesce(public.edita_finanzas(), false) then raise exception 'Solo administración registra o anula pagos de nómina.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then raise exception 'Escribe el motivo de anulación.'; end if;
  select * into v from public.nomina_pagos where id = p_id for update;
  if not found then raise exception 'Pago no encontrado.'; end if;
  if v.anulado_en is not null then raise exception 'Ese pago ya está anulado.'; end if;
  update public.nomina_pagos set anulado_en = now(), anulado_por = auth.uid(), motivo_anulacion = trim(p_motivo) where id = p_id;
end $$;

revoke execute on function public.registrar_pago_nomina(text,integer,uuid,text,numeric,date,text,text), public.anular_pago_nomina(uuid,text) from public, anon;
grant execute on function public.registrar_pago_nomina(text,integer,uuid,text,numeric,date,text,text), public.anular_pago_nomina(uuid,text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('nomina-comprobantes', 'nomina-comprobantes', false, 5242880, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy subir_comprobante_nomina on storage.objects for insert to authenticated
  with check (bucket_id = 'nomina-comprobantes' and public.edita_finanzas() and name ~ '^aguinaldo/\d{4}/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$');
create policy ver_comprobante_nomina on storage.objects for select to authenticated
  using (bucket_id = 'nomina-comprobantes' and public.ve_finanzas());
-- Solo se retira un archivo huérfano si falló el registro.
create policy retirar_comprobante_nomina_huerfano on storage.objects for delete to authenticated
  using (bucket_id = 'nomina-comprobantes' and public.edita_finanzas()
    and not exists (select 1 from public.nomina_pagos p where p.comprobante_ruta = name));

commit;
