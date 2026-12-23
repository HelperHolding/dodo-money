-- Pagos a prueba de errores: cada razón social paga desde su cuenta y un pago no mezcla razones sociales.
-- La cuenta (banco + últimos 4 dígitos) se captura en Compras → Razones sociales; aquí queda vacía.
-- registrar_pago_simple conserva su firma: la versión anterior pasa a registrar_pago_simple_base (solo la llama el envoltorio).
begin;
set local lock_timeout='5s';

alter table public.razones_sociales
 add column cuenta_banco text check (cuenta_banco is null or length(trim(cuenta_banco)) between 2 and 60),
 add column cuenta_terminacion text check (cuenta_terminacion is null or cuenta_terminacion ~ '^[0-9]{4}$');
alter table public.pagos add column rfc_pagador text references public.razones_sociales(rfc);
create index pagos_rfc_pagador on public.pagos(rfc_pagador);

-- Pagos anteriores: la razón social de sus facturas cuando todas coinciden. Los mezclados quedan en null (los lista la prueba).
update public.pagos p set rfc_pagador=x.rfc
from (select a.pago_id,min(f.rfc_receptor) rfc from public.pago_aplicaciones a join public.facturas f on f.id=a.factura_id
      group by a.pago_id having count(distinct f.rfc_receptor)=1) x
where x.pago_id=p.id and p.rfc_pagador is null and exists(select 1 from public.razones_sociales r where r.rfc=x.rfc);

create function public.editar_cuenta_razon_social(p_rfc text,p_banco text,p_terminacion text,p_motivo text) returns void
language plpgsql security definer set search_path='' as $$
declare receptor text:=upper(trim(p_rfc));e public.razones_sociales;
begin
 perform public.exigir_admin_compras();
 if coalesce(length(trim(p_banco)),0) not between 2 and 60 or coalesce(trim(p_terminacion),'') !~ '^[0-9]{4}$' then
  raise exception 'Escribe el banco y los últimos 4 dígitos de la cuenta.';
 end if;
 if coalesce(length(trim(p_motivo)),0) not between 5 and 500 then raise exception 'Escribe el motivo del cambio (mínimo 5 caracteres).';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('razon-social:'||receptor,0));
 select * into e from public.razones_sociales where rfc=receptor;
 if not found then raise exception 'La razón social % no está registrada.',receptor;end if;
 if not e.activa then raise exception 'La razón social está inactiva.';end if;
 update public.razones_sociales set cuenta_banco=trim(p_banco),cuenta_terminacion=trim(p_terminacion) where rfc=receptor;
 insert into public.razones_sociales_historial(rfc,datos,usuario_id)
 values(receptor,jsonb_build_object('evento','cuenta',
  'antes',jsonb_build_object('banco',e.cuenta_banco,'terminacion',e.cuenta_terminacion),
  'despues',jsonb_build_object('banco',trim(p_banco),'terminacion',trim(p_terminacion)),
  'motivo',trim(p_motivo)),auth.uid());
end $$;
revoke all on function public.editar_cuenta_razon_social(text,text,text,text) from public,anon;
grant execute on function public.editar_cuenta_razon_social(text,text,text,text) to authenticated;

alter function public.registrar_pago_simple(jsonb) rename to registrar_pago_simple_base;
revoke all on function public.registrar_pago_simple_base(jsonb) from public,anon,authenticated;

create function public.registrar_pago_simple(p_datos jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_normal boolean:=coalesce(p_datos->>'historico','false')='false' and p_datos->>'origen' in ('transferencia','tarjeta');
 v_solicitud uuid:=nullif(p_datos->>'solicitud','')::uuid;
 v_datos jsonb:=p_datos;v_n int;v_rfc text;v_ids uuid[];v_razon public.razones_sociales;v_fecha date;v_creado timestamptz;v_pago uuid;
begin
 perform public.exigir_admin_compras();
 if jsonb_typeof(p_datos->'aplicaciones') is distinct from 'array' or jsonb_array_length(p_datos->'aplicaciones')=0 then raise exception 'Elige el documento a pagar.';end if;
 select count(distinct f.rfc_receptor),min(f.rfc_receptor),array_agg(f.id order by f.id) into v_n,v_rfc,v_ids
 from jsonb_to_recordset(p_datos->'aplicaciones') x(factura_id uuid) join public.facturas f on f.id=x.factura_id;
 if v_n>1 then raise exception 'Un pago solo puede llevar facturas de una misma razón social.';end if;
 -- Histórico por banco: la cuenta sale de la razón social cuando está configurada; si no, queda lo capturado.
 if not v_normal and p_datos->>'historico'='true' and p_datos->>'origen' in ('transferencia','tarjeta') then
  select * into v_razon from public.razones_sociales where rfc=v_rfc;
  if v_razon.cuenta_banco is not null and v_razon.cuenta_terminacion is not null then
   v_datos:=jsonb_set(v_datos,'{cuenta}',to_jsonb(v_razon.cuenta_banco||' ••'||v_razon.cuenta_terminacion));
  end if;
 end if;
 if v_normal then
  select * into v_razon from public.razones_sociales where rfc=v_rfc;
  if v_razon.cuenta_banco is null or v_razon.cuenta_terminacion is null then
   raise exception 'Configura la cuenta de % en Razones sociales antes de pagar por transferencia o tarjeta.',coalesce(v_razon.razon_social,v_rfc);
  end if;
  v_datos:=jsonb_set(v_datos,'{cuenta}',to_jsonb(v_razon.cuenta_banco||' ••'||v_razon.cuenta_terminacion));
  if nullif(trim(coalesce(p_datos->>'comprobante','')),'') is null then raise exception 'Adjunta el comprobante de la transferencia o del cargo.';end if;
  if length(trim(coalesce(p_datos->>'referencia',''))) not between 3 and 200 then raise exception 'Escribe la referencia o clave de rastreo.';end if;
  select p.fecha into v_fecha from public.pagos p
  where p.proveedor_id=(p_datos->>'proveedor')::uuid and p.anulado_en is null and p.solicitud_id is distinct from v_solicitud
    and lower(trim(p.referencia))=lower(trim(p_datos->>'referencia')) limit 1;
  if found then raise exception 'Esa referencia ya está en el pago del % a este proveedor.',to_char(v_fecha,'DD/MM/YYYY');end if;
 end if;
 select p.creado_en into v_creado from public.pagos p
 where p.proveedor_id=(p_datos->>'proveedor')::uuid and p.anulado_en is null and p.solicitud_id is distinct from v_solicitud
   and p.fecha=(p_datos->>'fecha')::date and p.monto=(p_datos->>'monto')::numeric and p.creado_en>now()-interval '10 minutes'
   and (select array_agg(a.factura_id order by a.factura_id) from public.pago_aplicaciones a where a.pago_id=p.id)=v_ids
 limit 1;
 if found then
  raise exception 'Ya registraste este pago hace % min. Revisa Pagos de este mes antes de repetirlo.',greatest(1,ceil(extract(epoch from now()-v_creado)/60))::int;
 end if;
 v_pago:=public.registrar_pago_simple_base(v_datos);
 update public.pagos set rfc_pagador=v_rfc where id=v_pago and rfc_pagador is null;
 return v_pago;
end $$;
revoke all on function public.registrar_pago_simple(jsonb) from public,anon;
grant execute on function public.registrar_pago_simple(jsonb) to authenticated;

-- Las funciones internas solo las llama registrar_pago_simple (security definer): un admin no puede saltarse las revisiones nuevas llamándolas directo.
revoke all on function public.registrar_pago(uuid,date,numeric,text,text,text,text,jsonb,text) from public,anon,authenticated;
revoke all on function public.registrar_pago_con_origen(jsonb) from public,anon,authenticated;
revoke all on function public.registrar_pago_boveda_acumulado(jsonb) from public,anon,authenticated;
revoke all on function public.registrar_pago_ventas(jsonb) from public,anon,authenticated;

commit;
