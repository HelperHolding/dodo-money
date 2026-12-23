-- HD-28: el complemento de pago se sube y se consulta desde la factura. Guarda además su PDF y, por factura amparada,
-- el saldo insoluto, la fecha y la forma del pago. Parte de registrar_complemento de 0068 (misma firma).
-- Los complementos ya registrados quedan con esos datos vacíos. Se puede volver a ejecutar.
begin;
set local lock_timeout='5s';
alter table public.complementos_pago add column if not exists pdf_ruta text,add column if not exists pdf_por uuid references public.perfiles(id),add column if not exists pdf_en timestamptz;
alter table public.complemento_facturas add column if not exists saldo_insoluto numeric(14,2),add column if not exists fecha_pago date,add column if not exists forma_pago text;
create index if not exists complemento_facturas_complemento on public.complemento_facturas(complemento_id);
grant select on public.complementos_pago,public.complemento_facturas to authenticated;

create or replace function public.registrar_complemento(p_complemento jsonb,p_xml text) returns uuid
language plpgsql security definer set search_path='' as $$
declare e public.razones_sociales;v_id uuid;v_previo public.complementos_pago;v_uuid text:=upper(p_complemento->>'uuid');v_pdf text:=nullif(p_complemento->>'pdf_ruta','');
begin
 perform public.exigir_admin_compras();
 select * into e from public.razones_sociales where rfc=upper(p_complemento->>'rfc_receptor') and activa;
 if not found then raise exception 'El RFC receptor del complemento no es de una razón social activa.';end if;
 select * into v_previo from public.complementos_pago where uuid=v_uuid;
 if found then raise exception 'Este complemento ya se registró el %.',to_char(v_previo.creado_en at time zone 'America/Mexico_City','DD/MM/YYYY');end if;
 if v_pdf is not null and v_pdf not like 'complementos/'||v_uuid||'/%.pdf' then raise exception 'El PDF no corresponde a este complemento.';end if;
 insert into public.complementos_pago(uuid,fecha,rfc_emisor,nombre_emisor,proveedor_id,monto,xml_ruta,rfc_receptor,pdf_ruta,pdf_por,pdf_en)
 values(v_uuid,(p_complemento->>'fecha')::date,upper(p_complemento->>'rfc_emisor'),coalesce(p_complemento->>'nombre_emisor',''),
  (select id from public.proveedores where rfc=upper(p_complemento->>'rfc_emisor')),coalesce((p_complemento->>'monto')::numeric,0),p_xml,e.rfc,
  v_pdf,case when v_pdf is not null then auth.uid() end,case when v_pdf is not null then now() end) returning id into v_id;
 insert into public.complemento_facturas(complemento_id,factura_uuid,monto_pagado,parcialidad,saldo_insoluto,fecha_pago,forma_pago)
 select v_id,upper(d.uuid),coalesce(d.monto_pagado,0),d.parcialidad,d.saldo_insoluto,d.fecha_pago,d.forma_pago
  from jsonb_to_recordset(coalesce(p_complemento->'documentos','[]'::jsonb)) d(uuid text,monto_pagado numeric,parcialidad integer,saldo_insoluto numeric,fecha_pago date,forma_pago text);
 return v_id;
end $$;
revoke all on function public.registrar_complemento(jsonb,text) from public,anon;
grant execute on function public.registrar_complemento(jsonb,text) to authenticated;

-- El PDF puede llegar después del XML o cambiarse si se subió otro por error.
create or replace function public.adjuntar_pdf_complemento(p_id uuid,p_pdf text) returns void
language plpgsql security definer set search_path='' as $$
declare v_uuid text;
begin
 perform public.exigir_admin_compras();
 select uuid into v_uuid from public.complementos_pago where id=p_id for update;
 if not found then raise exception 'El complemento no existe.';end if;
 if p_pdf is null or p_pdf not like 'complementos/'||v_uuid||'/%.pdf' then raise exception 'El PDF no corresponde a este complemento.';end if;
 update public.complementos_pago set pdf_ruta=p_pdf,pdf_por=auth.uid(),pdf_en=now() where id=p_id;
end $$;
revoke all on function public.adjuntar_pdf_complemento(uuid,text) from public,anon;
grant execute on function public.adjuntar_pdf_complemento(uuid,text) to authenticated;
commit;
