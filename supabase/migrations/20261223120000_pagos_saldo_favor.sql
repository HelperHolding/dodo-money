-- Compras: anticipos, pagos de más y saldos que reconoce el proveedor. No modifica pagos ni facturas anteriores.
-- Ejecutar completo, una sola vez, en el proyecto de dodo-money. O se guarda todo o no se guarda nada.
--  · Si el SQL Editor pide confirmar porque el script puede ser destructivo, es lo esperado: reemplaza una restricción. No borra datos.
--  · Si aparece «lock timeout», alguien estaba usando esas tablas y no se guardó nada: ejecútalo otra vez.
--  · Si aparece «column "a_favor" of relation "pagos" already exists», ya estaba instalado: sigue con la prueba SQL.
begin;
set local lock_timeout='5s';
alter table public.pagos add column a_favor numeric(14,2) not null default 0,
 add column orden_id uuid references public.ordenes_compra(id),
 add column motivo_anticipo text check(motivo_anticipo is null or length(trim(motivo_anticipo)) between 5 and 500);
alter table public.pagos add constraint pagos_a_favor check(a_favor between 0 and monto);
create index pagos_con_saldo on public.pagos(proveedor_id,rfc_pagador) where a_favor>0 and anulado_en is null;
create index pagos_por_fecha on public.pagos(fecha desc,id);

create table public.proveedor_saldos(
 id uuid primary key,proveedor_id uuid not null references public.proveedores(id),rfc text not null references public.razones_sociales(rfc),
 fecha date not null,monto numeric(14,2) not null check(monto>0),motivo text not null check(length(trim(motivo)) between 5 and 500),
 referencia text not null check(length(trim(referencia)) between 3 and 200),documento_ruta text not null check(trim(documento_ruta)<>''),
 creado_por uuid not null default auth.uid() references public.perfiles(id),creado_en timestamptz not null default now(),
 anulado_por uuid references public.perfiles(id),anulado_en timestamptz,motivo_anulacion text,
 check(anulado_en is null or length(trim(coalesce(motivo_anulacion,'')))>=5));
create unique index proveedor_saldos_referencia on public.proveedor_saldos(proveedor_id,lower(trim(referencia))) where anulado_en is null;

create table public.saldo_aplicaciones(
 id uuid primary key,pago_id uuid references public.pagos(id),saldo_id uuid references public.proveedor_saldos(id),
 factura_id uuid not null references public.facturas(id),monto numeric(14,2) not null check(monto>0),fecha date not null,
 creado_por uuid not null default auth.uid() references public.perfiles(id),creado_en timestamptz not null default now(),
 quitada_por uuid references public.perfiles(id),quitada_en timestamptz,motivo_quitar text,
 check(num_nonnulls(pago_id,saldo_id)=1),check(quitada_en is null or length(trim(coalesce(motivo_quitar,'')))>=5));
create index saldo_aplicaciones_factura on public.saldo_aplicaciones(factura_id);
create index saldo_aplicaciones_pago on public.saldo_aplicaciones(pago_id) where pago_id is not null;
create index saldo_aplicaciones_saldo on public.saldo_aplicaciones(saldo_id) where saldo_id is not null;

alter table public.proveedor_saldos enable row level security;
alter table public.saldo_aplicaciones enable row level security;
create policy proveedor_saldos_consulta on public.proveedor_saldos for select to authenticated using(public.ve_compras());
create policy saldo_aplicaciones_consulta on public.saldo_aplicaciones for select to authenticated using(public.ve_compras());
revoke all on public.proveedor_saldos,public.saldo_aplicaciones from public,anon,authenticated;
grant select on public.proveedor_saldos,public.saldo_aplicaciones to authenticated;

create view public.saldos_favor with(security_invoker=true) as
select x.*,x.original-x.aplicado as disponible from(
 select 'pago'::text as origen,p.id,p.proveedor_id,p.rfc_pagador as rfc,p.fecha,p.a_favor as original,
  coalesce((select sum(s.monto) from public.saldo_aplicaciones s where s.pago_id=p.id and s.quitada_en is null),0) as aplicado,
  p.orden_id,p.motivo_anticipo as motivo,p.referencia,p.a_favor=p.monto as anticipo
 from public.pagos p where p.a_favor>0 and p.anulado_en is null
 union all
 select 'reconocido',r.id,r.proveedor_id,r.rfc,r.fecha,r.monto,
  coalesce((select sum(s.monto) from public.saldo_aplicaciones s where s.saldo_id=r.id and s.quitada_en is null),0),
  null,r.motivo,r.referencia,false
 from public.proveedor_saldos r where r.anulado_en is null) x;
revoke all on public.saldos_favor from public,anon,authenticated;
grant select on public.saldos_favor to authenticated;

-- Lo pagado de una factura: sus pagos vigentes más el saldo a favor aplicado. De aquí salen saldo, estado y candados.
create or replace function public.pagado_factura(p_id uuid) returns numeric
language sql stable security definer set search_path=public as $$
 select case when not ve_compras() then null else
  coalesce((select sum(a.monto) from pago_aplicaciones a join pagos p on p.id=a.pago_id where a.factura_id=p_id and p.anulado_en is null),0)
  +coalesce((select sum(s.monto) from saldo_aplicaciones s where s.factura_id=p_id and s.quitada_en is null),0) end
$$;

create function public.validar_orden_anticipo(p_orden uuid,p_proveedor uuid,p_rfc text) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if p_orden is not null and not exists(select 1 from public.ordenes_compra o where o.id=p_orden and o.proveedor_id=p_proveedor and o.rfc_receptor=p_rfc and o.estado::text in ('confirmada','cerrada')) then
  raise exception 'La orden debe estar confirmada o cerrada y ser del mismo proveedor y razón social.';
 end if;
end$$;

-- Mismas reglas de siempre más lo que queda a favor. registrar_pago conserva su firma y siempre deja cero.
create function public.registrar_pago_favor(p_proveedor uuid,p_fecha date,p_monto numeric,p_forma text,p_cuenta text,p_referencia text,p_comprobante text,p_aplicaciones jsonb,p_motivo_fuera_de_dia text,p_a_favor numeric) returns uuid
language plpgsql security definer set search_path=public as $$
declare a record;f facturas;v_suma numeric:=0;v_id uuid;v_cotejo text;v_favor numeric:=coalesce(p_a_favor,0);
begin
 perform exigir_admin_compras();
 if p_monto is null or p_monto<=0 then raise exception 'Escribe el monto del pago';end if;
 if v_favor<0 or v_favor>p_monto or v_favor<>round(v_favor,2) then raise exception 'Revisa lo que queda a favor.';end if;
 if p_fecha is null or p_fecha>hoy_mx() then raise exception 'La fecha del pago no puede ser futura';end if;
 if not es_dia_de_pago(p_fecha) and coalesce(trim(p_motivo_fuera_de_dia),'')='' then
  raise exception 'El % no es día de pago autorizado: escribe el motivo del pago.',to_char(p_fecha,'DD/MM/YYYY');
 end if;
 if jsonb_array_length(coalesce(p_aplicaciones,'[]'::jsonb))=0 and v_favor<>p_monto then raise exception 'Elige al menos una factura';end if;
 if (select count(*) from jsonb_to_recordset(p_aplicaciones) x(factura_id uuid,monto numeric))
  <>(select count(distinct factura_id) from jsonb_to_recordset(p_aplicaciones) x(factura_id uuid,monto numeric)) then raise exception 'Una factura viene dos veces en el pago';end if;
 for a in select * from jsonb_to_recordset(p_aplicaciones) x(factura_id uuid,monto numeric) order by factura_id loop
  select * into f from facturas where id=a.factura_id for update;
  if not found then raise exception 'Factura no encontrada';end if;
  if f.proveedor_id<>p_proveedor then raise exception 'Todas las facturas del pago deben ser del mismo proveedor';end if;
  if f.tipo<>'ingreso' or f.estado='cancelada' then raise exception 'La factura % no se puede pagar',coalesce(f.serie||'-','')||coalesce(f.folio,f.uuid);end if;
  if a.monto is null or a.monto<=0 then raise exception 'Cada factura del pago debe llevar un monto mayor a cero';end if;
  if a.monto>saldo_factura(f.id)+0.005 then raise exception 'A la factura % se le aplican % pero su saldo es %',coalesce(f.serie||'-','')||coalesce(f.folio,f.uuid),a.monto,saldo_factura(f.id);end if;
  if v_favor>0 and a.monto<saldo_factura(f.id)-0.005 then raise exception 'Para dejar dinero a favor, primero liquida las facturas elegidas.';end if;
  v_cotejo:=cotejo_factura(f.id);
  if v_cotejo not in ('cuadra','sin_orden') and not f.revisada then raise exception 'La factura % no cuadra con su orden: márcala como revisada antes de pagarla',coalesce(f.serie||'-','')||coalesce(f.folio,f.uuid);end if;
  v_suma:=v_suma+a.monto;
 end loop;
 if abs(v_suma+v_favor-p_monto)>0.005 then raise exception 'Lo aplicado (%) no suma el monto del pago (%)',v_suma+v_favor,p_monto;end if;
 insert into pagos(proveedor_id,fecha,monto,forma,cuenta_origen,referencia,comprobante_ruta,motivo_fuera_de_dia,a_favor)
 values(p_proveedor,p_fecha,round(p_monto,2),p_forma::forma_pago,nullif(trim(p_cuenta),''),nullif(trim(p_referencia),''),nullif(p_comprobante,''),nullif(trim(p_motivo_fuera_de_dia),''),v_favor) returning id into v_id;
 insert into pago_aplicaciones(pago_id,factura_id,monto) select v_id,x.factura_id,round(x.monto,2) from jsonb_to_recordset(p_aplicaciones) x(factura_id uuid,monto numeric);
 perform actualizar_estado_factura(x.factura_id) from jsonb_to_recordset(p_aplicaciones) x(factura_id uuid,monto numeric);
 return v_id;
end$$;
create or replace function public.registrar_pago(p_proveedor uuid,p_fecha date,p_monto numeric,p_forma text,p_cuenta text,p_referencia text,p_comprobante text,p_aplicaciones jsonb,p_motivo_fuera_de_dia text default null) returns uuid
language sql security definer set search_path=public as $$
 select registrar_pago_favor(p_proveedor,p_fecha,p_monto,p_forma,p_cuenta,p_referencia,p_comprobante,p_aplicaciones,p_motivo_fuera_de_dia,0)
$$;

create function public.registrar_pago_con_saldo(p_datos jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare v_solicitud uuid:=nullif(p_datos->>'solicitud','')::uuid;v_proveedor uuid:=nullif(p_datos->>'proveedor','')::uuid;v_orden uuid:=nullif(p_datos->>'orden','')::uuid;
 v_rfc text:=upper(trim(coalesce(p_datos->>'empresa','')));v_origen text:=p_datos->>'origen';v_fecha date:=nullif(p_datos->>'fecha','')::date;
 v_monto numeric:=(p_datos->>'monto')::numeric;v_favor numeric:=(p_datos->>'a_favor')::numeric;v_aplicaciones jsonb:=coalesce(p_datos->'aplicaciones','[]'::jsonb);
 v_motivo text:=nullif(trim(coalesce(p_datos->>'motivo_anticipo','')),'');v_ref text:=trim(coalesce(p_datos->>'referencia',''));
 previo public.pagos;razon public.razones_sociales;v_ya date;v_creado timestamptz;v_pago uuid;
begin
 perform public.exigir_admin_compras();
 if v_solicitud is null then raise exception 'Falta solicitud de pago.';end if;
 perform pg_advisory_xact_lock(hashtextextended('pago-origen:'||v_solicitud,0));
 select * into previo from public.pagos where solicitud_id=v_solicitud;
 if found then
  -- Al reintentar se vuelve a subir el comprobante: su ruta cambia, el pago no.
  if previo.solicitud_datos-'comprobante' is distinct from p_datos-'comprobante' then raise exception 'Esta solicitud ya corresponde a otro pago.';end if;
  if previo.anulado_en is not null then raise exception 'Ese pago ya se anuló. Recarga la página para registrar otro.';end if;
  return previo.id;
 end if;
 if v_origen is null or v_origen not in ('transferencia','tarjeta') then raise exception 'El saldo a favor solo se registra por transferencia o tarjeta.';end if;
 if v_monto is null or v_monto<=0 or v_monto>=1e10 or v_monto<>round(v_monto,2) then raise exception 'Monto inválido.';end if;
 if v_favor is null or v_favor<=0 or v_favor>v_monto then raise exception 'Este registro es para pagos con dinero a favor.';end if;
 if jsonb_typeof(v_aplicaciones)<>'array' then raise exception 'Revisa las facturas del pago.';end if;
 if not coalesce((select activo from public.proveedores where id=v_proveedor),false) then raise exception 'Elige un proveedor activo.';end if;
 select * into razon from public.razones_sociales where rfc=v_rfc and activa;
 if not found then raise exception 'Elige la razón social que paga.';end if;
 if razon.cuenta_banco is null or razon.cuenta_terminacion is null then raise exception 'Configura la cuenta de % en Razones sociales antes de pagar por transferencia o tarjeta.',razon.razon_social;end if;
 if nullif(trim(coalesce(p_datos->>'comprobante','')),'') is null then raise exception 'Adjunta el comprobante de la transferencia o del cargo.';end if;
 if length(v_ref) not between 3 and 200 then raise exception 'Escribe la referencia o clave de rastreo.';end if;
 if v_favor=v_monto then
  if coalesce(length(v_motivo),0) not between 5 and 500 then raise exception 'Escribe el motivo del anticipo (5 a 500 caracteres).';end if;
  perform public.validar_orden_anticipo(v_orden,v_proveedor,v_rfc);
 else v_motivo:=null;v_orden:=null;
 end if;
 -- Mismo candado que registrar_pago_simple y categorizar_banca.
 perform pg_advisory_xact_lock(hashtextextended('pago-proveedor:'||v_proveedor,0));
 perform 1 from public.facturas f where f.id in(select x.factura_id from jsonb_to_recordset(v_aplicaciones) x(factura_id uuid)) order by f.id for update;
 if exists(select 1 from jsonb_to_recordset(v_aplicaciones) x(factura_id uuid) left join public.facturas f on f.id=x.factura_id where f.rfc_receptor is distinct from v_rfc) then raise exception 'Las facturas deben ser de la razón social que paga.';end if;
 if exists(select 1 from jsonb_to_recordset(v_aplicaciones) x(factura_id uuid) join public.reservas_boveda_saldo r on r.factura_id=x.factura_id where r.anulado_en is null and r.pendiente>0) then raise exception 'Libera la reserva de bóveda antes de pagar por banco.';end if;
 select p.fecha into v_ya from public.pagos p where p.proveedor_id=v_proveedor and p.anulado_en is null and lower(trim(p.referencia))=lower(v_ref) limit 1;
 if found then raise exception 'Esa referencia ya está en el pago del % a este proveedor.',to_char(v_ya,'DD/MM/YYYY');end if;
 select p.creado_en into v_creado from public.pagos p where p.proveedor_id=v_proveedor and p.anulado_en is null and p.fecha=v_fecha and p.monto=v_monto and p.a_favor=v_favor and p.rfc_pagador=v_rfc and p.creado_en>now()-interval '10 minutes'
  -- Las mismas facturas con los mismos montos (en un anticipo, ninguna): dos pagos iguales a facturas distintas sí se aceptan.
  and (select jsonb_object_agg(a.factura_id,a.monto) from public.pago_aplicaciones a where a.pago_id=p.id)
   is not distinct from (select jsonb_object_agg(x.factura_id,round(x.monto,2)) from jsonb_to_recordset(v_aplicaciones) x(factura_id uuid,monto numeric)) limit 1;
 if found then raise exception 'Ya registraste este pago hace % min. Revisa Pagos realizados antes de repetirlo.',greatest(1,ceil(extract(epoch from now()-v_creado)/60))::int;end if;
 if v_origen='transferencia' then
  select p.fecha into v_ya from public.pagos p join public.banca_conciliaciones c on c.pago_creado_id=p.id and c.anulada_en is null
   where p.proveedor_id=v_proveedor and p.anulado_en is null and p.monto=v_monto and p.rfc_pagador=v_rfc and p.fecha between v_fecha-7 and v_fecha+7 limit 1;
  if found then
   if coalesce(p_datos->>'otro_pago','false')<>'true' then raise exception using message=format('Banca ya registró un pago a este proveedor por el mismo monto, del %s.',to_char(v_ya,'DD/MM/YYYY')),hint='otro_pago';end if;
   if length(trim(coalesce(p_datos->>'nota_otro_pago','')))<5 then raise exception 'Escribe una nota que explique por qué es otro pago.';end if;
  end if;
 end if;
 v_pago:=public.registrar_pago_favor(v_proveedor,v_fecha,v_monto,v_origen,razon.cuenta_banco||' ••'||razon.cuenta_terminacion,v_ref,p_datos->>'comprobante',v_aplicaciones,p_datos->>'motivo',v_favor);
 update public.pagos set origen_fondos=v_origen,rfc_pagador=v_rfc,solicitud_id=v_solicitud,solicitud_datos=p_datos,orden_id=v_orden,motivo_anticipo=v_motivo where id=v_pago;
 return v_pago;
end$$;

create function public.registrar_saldo_reconocido(p_datos jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid:=nullif(p_datos->>'solicitud','')::uuid;v_proveedor uuid:=nullif(p_datos->>'proveedor','')::uuid;v_rfc text:=upper(trim(coalesce(p_datos->>'empresa','')));
 v_fecha date:=nullif(p_datos->>'fecha','')::date;v_monto numeric:=(p_datos->>'monto')::numeric;v_motivo text:=trim(coalesce(p_datos->>'motivo',''));v_ref text:=trim(coalesce(p_datos->>'referencia',''));previo public.proveedor_saldos;
begin
 perform public.exigir_admin_compras();
 if v_id is null then raise exception 'Recarga la página e inténtalo de nuevo.';end if;
 perform pg_advisory_xact_lock(hashtextextended('saldo-reconocido:'||v_id,0));
 select * into previo from public.proveedor_saldos where id=v_id;
 if found then
  if (previo.proveedor_id,previo.rfc,previo.fecha,previo.monto,previo.referencia,previo.motivo) is distinct from (v_proveedor,v_rfc,v_fecha,v_monto,v_ref,v_motivo) then raise exception 'Esta solicitud ya se utilizó con otros datos.';end if;
  if previo.anulado_en is not null then raise exception 'Ese saldo ya se anuló. Recarga la página para registrar otro.';end if;
  return previo.id;
 end if;
 if not exists(select 1 from public.proveedores where id=v_proveedor) then raise exception 'Elige el proveedor.';end if;
 if not exists(select 1 from public.razones_sociales where rfc=v_rfc and activa) then raise exception 'Elige la razón social.';end if;
 if v_monto is null or v_monto<=0 or v_monto>=1e10 or v_monto<>round(v_monto,2) then raise exception 'Monto inválido.';end if;
 if v_fecha is null or v_fecha>public.hoy_mx() then raise exception 'La fecha no puede ser futura.';end if;
 if length(v_motivo) not between 5 and 500 then raise exception 'Escribe el motivo (5 a 500 caracteres).';end if;
 if length(v_ref) not between 3 and 200 then raise exception 'Escribe la referencia del documento.';end if;
 if nullif(trim(coalesce(p_datos->>'documento','')),'') is null then raise exception 'Adjunta el documento del proveedor.';end if;
 perform pg_advisory_xact_lock(hashtextextended('pago-proveedor:'||v_proveedor,0));
 if exists(select 1 from public.proveedor_saldos where proveedor_id=v_proveedor and anulado_en is null and lower(trim(referencia))=lower(v_ref)) then raise exception 'Esa referencia ya está registrada en otro saldo de este proveedor.';end if;
 insert into public.proveedor_saldos(id,proveedor_id,rfc,fecha,monto,motivo,referencia,documento_ruta) values(v_id,v_proveedor,v_rfc,v_fecha,v_monto,v_motivo,v_ref,trim(p_datos->>'documento'));
 return v_id;
end$$;

create function public.aplicar_saldo(p_solicitud uuid,p_origen text,p_id uuid,p_factura uuid,p_monto numeric,p_fecha date) returns uuid language plpgsql security definer set search_path='' as $$
declare previa public.saldo_aplicaciones;f public.facturas;s record;v_debe numeric;v_cotejo text;
begin
 perform public.exigir_admin_compras();
 if p_solicitud is null or p_origen is null or p_origen not in ('pago','reconocido') then raise exception 'Recarga la página e inténtalo de nuevo.';end if;
 perform pg_advisory_xact_lock(hashtextextended('saldo-aplicacion:'||p_solicitud,0));
 select * into previa from public.saldo_aplicaciones where id=p_solicitud;
 if found then
  if (coalesce(previa.pago_id,previa.saldo_id),previa.factura_id,previa.monto,previa.fecha) is distinct from (p_id,p_factura,p_monto,p_fecha) then raise exception 'Esta solicitud ya se utilizó con otros datos.';end if;
  if previa.quitada_en is not null then raise exception 'Esa aplicación ya se quitó. Recarga la página.';end if;
  return previa.id;
 end if;
 -- El renglón del origen es el candado: quien llegue después ve el saldo ya gastado.
 if p_origen='pago' then perform 1 from public.pagos where id=p_id for update;else perform 1 from public.proveedor_saldos where id=p_id for update;end if;
 select * into s from public.saldos_favor x where x.origen=p_origen and x.id=p_id;
 if not found then raise exception 'Ese saldo a favor ya no existe. Recarga la página.';end if;
 select * into f from public.facturas where id=p_factura for update;
 if not found or f.tipo<>'ingreso' or f.estado='cancelada' then raise exception 'Esa factura no se puede pagar.';end if;
 if f.proveedor_id<>s.proveedor_id then raise exception 'La factura es de otro proveedor.';end if;
 if f.rfc_receptor is distinct from s.rfc then raise exception 'La factura es de otra razón social.';end if;
 if p_fecha is null or p_fecha<s.fecha or p_fecha>public.hoy_mx() then raise exception 'La fecha de aplicación va del % a hoy.',to_char(s.fecha,'DD/MM/YYYY');end if;
 if p_monto is null or p_monto<=0 or p_monto<>round(p_monto,2) then raise exception 'Escribe un monto mayor a cero.';end if;
 if p_monto>s.disponible then raise exception 'Este saldo ya solo tiene $% disponibles. Recarga y elige otro monto.',to_char(s.disponible,'FM999,999,999,990.00');end if;
 v_debe:=public.saldo_factura(f.id);
 if p_monto>v_debe then raise exception 'La factura solo debe $%. Recarga y elige otro monto.',to_char(v_debe,'FM999,999,999,990.00');end if;
 v_cotejo:=public.cotejo_factura(f.id);
 if v_cotejo not in ('cuadra','sin_orden') and not f.revisada then raise exception 'La factura no cuadra con su orden: márcala como revisada antes de aplicar el saldo.';end if;
 if exists(select 1 from public.reservas_boveda_saldo r where r.factura_id=f.id and r.anulado_en is null and r.pendiente>0) then raise exception 'Libera la reserva de bóveda de la factura antes de aplicar el saldo.';end if;
 insert into public.saldo_aplicaciones(id,pago_id,saldo_id,factura_id,monto,fecha) values(p_solicitud,case when p_origen='pago' then p_id end,case when p_origen='reconocido' then p_id end,p_factura,p_monto,p_fecha);
 perform public.actualizar_estado_factura(p_factura);
 return p_solicitud;
end$$;

create function public.quitar_saldo_aplicado(p_id uuid,p_motivo text) returns void language plpgsql security definer set search_path='' as $$
declare a public.saldo_aplicaciones;v_motivo text:=trim(coalesce(p_motivo,''));
begin
 perform public.exigir_admin_compras();
 if length(v_motivo) not between 5 and 1000 then raise exception 'Escribe el motivo (5 a 1,000 caracteres).';end if;
 -- Mismo orden de candados que aplicar_saldo: origen, factura, aplicación.
 select * into a from public.saldo_aplicaciones where id=p_id;
 if not found then raise exception 'Esa aplicación no existe.';end if;
 perform 1 from public.pagos where id=a.pago_id for update;perform 1 from public.proveedor_saldos where id=a.saldo_id for update;
 perform 1 from public.facturas where id=a.factura_id for update;
 update public.saldo_aplicaciones set quitada_en=now(),quitada_por=auth.uid(),motivo_quitar=v_motivo where id=p_id and quitada_en is null returning * into a;
 if not found then raise exception 'Esa aplicación ya se quitó.';end if;
 perform public.actualizar_estado_factura(a.factura_id);
end$$;

create function public.anular_saldo_reconocido(p_id uuid,p_motivo text) returns void language plpgsql security definer set search_path='' as $$
declare v_motivo text:=trim(coalesce(p_motivo,''));
begin
 perform public.exigir_admin_compras();
 if length(v_motivo) not between 5 and 1000 then raise exception 'Escribe el motivo de la anulación (5 a 1,000 caracteres).';end if;
 perform 1 from public.proveedor_saldos where id=p_id and anulado_en is null for update;
 if not found then raise exception 'Ese saldo no existe o ya estaba anulado.';end if;
 if exists(select 1 from public.saldo_aplicaciones where saldo_id=p_id and quitada_en is null) then raise exception 'Primero quita este saldo de las facturas donde se aplicó.';end if;
 update public.proveedor_saldos set anulado_en=now(),anulado_por=auth.uid(),motivo_anulacion=v_motivo where id=p_id;
end$$;

create or replace function public.anular_pago(p_id uuid,p_motivo text) returns void language plpgsql security definer set search_path=public as $$
begin
 perform exigir_admin_compras();
 if coalesce(trim(p_motivo),'')='' then raise exception 'Escribe el motivo de la anulación';end if;
 perform 1 from pagos where id=p_id for update;
 if exists(select 1 from banca_conciliacion_documentos z where z.pago_id=p_id and z.activa) then raise exception 'Este pago está ligado a un movimiento bancario. Ábrelo en Banca y usa Deshacer.';end if;
 update pagos set anulado_por=auth.uid(),anulado_en=now(),motivo_anulacion=trim(p_motivo) where id=p_id and anulado_en is null;
 if not found then raise exception 'El pago no existe o ya estaba anulado';end if;
 -- Facturas antes que sus aplicaciones, como sustituir_factura_manual: en el orden contrario se traban entre sí.
 perform 1 from facturas where id in(select a.factura_id from pago_aplicaciones a where a.pago_id=p_id union select s.factura_id from saldo_aplicaciones s where s.pago_id=p_id and s.quitada_en is null) order by id for update;
 update saldo_aplicaciones set quitada_en=now(),quitada_por=auth.uid(),motivo_quitar='Pago anulado: '||trim(p_motivo) where pago_id=p_id and quitada_en is null;
 perform actualizar_estado_factura(x.factura_id) from(select a.factura_id from pago_aplicaciones a where a.pago_id=p_id union select s.factura_id from saldo_aplicaciones s where s.pago_id=p_id) x;
end$$;

-- Lo que sigue es copia de la última definición de cada lector; solo cambia lo que toca al saldo a favor.

create or replace function public.cancelar_factura(p_id uuid,p_motivo text) returns void
language plpgsql security definer set search_path=public as $$
declare f public.facturas;v_ordenes uuid[];
begin
 perform public.exigir_admin_compras();
 if length(trim(coalesce(p_motivo,''))) not between 5 and 1000 then raise exception 'Explica el motivo de la cancelación (5 a 1000 caracteres).';end if;
 select * into f from public.facturas where id=p_id for update;
 if not found or f.estado='cancelada' then raise exception 'La factura no existe o ya estaba cancelada.';end if;
 if exists(select 1 from public.saldo_aplicaciones where factura_id=p_id and quitada_en is null) then raise exception 'La factura tiene saldo aplicado: quítalo antes de cancelarla.';end if;
 if public.pagado_factura(p_id)>0 then raise exception 'La factura tiene pagos: anúlalos antes de cancelarla.';end if;
 -- No se adquiere el bloqueo de caja después del de factura: las reservas bloquean caja primero.
 if exists(select 1 from public.reservas_boveda where factura_id=p_id and anulado_en is null) then raise exception 'Cancela primero las reservas de bóveda de esta factura para liberar el efectivo.';end if;
 select coalesce(array_agg(orden_id order by orden_id),'{}'::uuid[]) into v_ordenes from public.factura_ordenes where factura_id=p_id;
 insert into public.factura_cancelaciones(factura_id,motivo,anterior,ordenes) values(p_id,trim(p_motivo),to_jsonb(f),v_ordenes);
 if f.pago_programado_el is not null or f.pago_programado_forma is not null then
  insert into public.factura_programacion_historial(factura_id,tipo,fecha_anterior,forma_anterior) values(p_id,'pago',f.pago_programado_el,f.pago_programado_forma);
 end if;
 if f.recepcion_programada_el is not null then
  insert into public.factura_programacion_historial(factura_id,tipo,fecha_anterior) values(p_id,'recepcion',f.recepcion_programada_el);
 end if;
 update public.facturas set estado='cancelada',motivo_cancelacion=trim(p_motivo),cancelada_por=auth.uid(),cancelada_en=now(),pago_programado_el=null,pago_programado_forma=null,recepcion_programada_el=null where id=p_id;
 delete from public.factura_ordenes where factura_id=p_id;
 perform public.reabrir_ordenes_incompletas(v_ordenes);
end $$;

create or replace function sustituir_factura_manual(p_cfdi uuid, p_manual uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c facturas; m facturas; v_cuentas integer; v_cuenta text; v_sin boolean;
begin
  perform exigir_admin_compras();
  select * into c from facturas where id = p_cfdi for update;
  if not found then raise exception 'Factura no encontrada'; end if;
  select * into m from facturas where id = p_manual for update;
  if not found then raise exception 'Gasto sin CFDI no encontrado'; end if;
  if c.origen <> 'cfdi' or c.tipo <> 'ingreso' or c.estado = 'cancelada' then raise exception 'Solo una factura con CFDI vigente sustituye a un gasto sin CFDI.'; end if;
  if m.origen <> 'manual' then raise exception 'Solo se sustituye un gasto sin CFDI.'; end if;
  if m.estado = 'cancelada' then raise exception 'Ese gasto sin CFDI ya está cancelado o sustituido.'; end if;
  if m.rfc_receptor is distinct from c.rfc_receptor then raise exception 'No se sustituyen documentos de distintas razones sociales.';end if;
  if m.proveedor_id <> c.proveedor_id then raise exception 'El CFDI es de otro proveedor.'; end if;
  if pagado_factura(p_manual) > saldo_factura(p_cfdi) + 0.005 then
    raise exception 'Lo pagado al gasto (%) pasa el saldo del CFDI (%).', pagado_factura(p_manual), saldo_factura(p_cfdi);
  end if;

  -- Si un mismo pago ya estaba aplicado a los dos, se suma en el CFDI.
  update pago_aplicaciones a set monto = a.monto + b.monto
    from pago_aplicaciones b where a.factura_id = p_cfdi and b.factura_id = p_manual and a.pago_id = b.pago_id;
  delete from pago_aplicaciones b
   where b.factura_id = p_manual and exists (select 1 from pago_aplicaciones a where a.factura_id = p_cfdi and a.pago_id = b.pago_id);
  update pago_aplicaciones set factura_id = p_cfdi where factura_id = p_manual;
  update saldo_aplicaciones set factura_id = p_cfdi where factura_id = p_manual;

  -- Las órdenes ligadas al gasto pasan al CFDI (siguen facturadas).
  insert into factura_ordenes (factura_id, orden_id) select p_cfdi, orden_id from factura_ordenes where factura_id = p_manual on conflict do nothing;
  delete from factura_ordenes where factura_id = p_manual;

  -- Manda la sucursal elegida en el gasto: la del CFDI pudo venir de la sucursal por omisión del proveedor.
  update facturas set sucursal_id = m.sucursal_id where id = p_cfdi;
  -- Y el periodo que cubre: el gasto se capturó con el que realmente cubre (la prefactura de la renta de octubre).
  update facturas set cubre_desde = m.cubre_desde, cubre_hasta = m.cubre_hasta where id = p_cfdi;

  -- Cuenta efectiva de cada renglón del gasto (la suya o la de la factura). Si todos tienen la misma, la toma el CFDI;
  -- si hay varias o alguno sin cuenta, se asignan a mano.
  select count(distinct coalesce(fc.cuenta_pl, m.cuenta_pl)), min(coalesce(fc.cuenta_pl, m.cuenta_pl)), bool_or(coalesce(fc.cuenta_pl, m.cuenta_pl) is null)
    into v_cuentas, v_cuenta, v_sin from factura_conceptos fc where fc.factura_id = p_manual;
  if v_cuentas = 0 then v_cuentas := case when m.cuenta_pl is null then 0 else 1 end; v_cuenta := m.cuenta_pl; v_sin := m.cuenta_pl is null; end if;
  if v_cuentas = 1 and not coalesce(v_sin, false) then
    update factura_conceptos set cuenta_pl = v_cuenta where factura_id = p_cfdi and cuenta_pl is null;
    update facturas set cuenta_pl = v_cuenta where id = p_cfdi;
  end if;

  update facturas set estado = 'cancelada', sustituido_por = p_cfdi, cancelada_por = auth.uid(), cancelada_en = now(),
         motivo_cancelacion = 'Sustituido por CFDI ' || coalesce(c.serie || '-', '') || coalesce(c.folio, c.uuid)
   where id = p_manual;
  perform actualizar_estado_factura(p_cfdi);
  return jsonb_build_object('faltan_cuentas', v_cuentas > 1 or coalesce(v_sin, false),
                            'sucursal_cambio', c.sucursal_id is distinct from m.sucursal_id);
end $$;

create or replace function public.corregir_sucursal_orden(p_solicitud uuid,p_orden uuid,p_anterior uuid,p_nueva uuid,p_motivo text) returns uuid
language plpgsql security definer set search_path='' as $$
declare o public.ordenes_compra; previa public.orden_sucursal_correcciones; f public.facturas;
 ids uuid[]; respaldo jsonb; detalle text; anterior text; nueva text;
begin
 perform public.exigir_admin_compras();
 if p_solicitud is null or p_orden is null or coalesce(length(trim(p_motivo)),0) not between 5 and 1000 then raise exception 'Indica sucursal y un motivo de 5 a 1000 caracteres.';end if;
 perform pg_advisory_xact_lock(hashtextextended('corregir-sucursal-orden:'||p_solicitud::text,0));
 select * into previa from public.orden_sucursal_correcciones where id=p_solicitud;
 if found then
  if previa.orden_id<>p_orden or previa.sucursal_anterior is distinct from p_anterior or previa.sucursal_nueva is distinct from p_nueva or previa.motivo<>trim(p_motivo) or previa.usuario_id<>auth.uid() then raise exception 'La solicitud ya se utilizó con otros datos.';end if;
  return previa.id;
 end if;
 select * into o from public.ordenes_compra where id=p_orden for update;
 if not found or o.estado not in ('confirmada','cerrada') then raise exception 'Solo se corrigen órdenes confirmadas o cerradas.';end if;
 if o.sucursal_id is distinct from p_anterior then raise exception 'La sucursal cambió desde que abriste la orden. Recarga antes de corregir.';end if;
 if p_nueva is not distinct from o.sucursal_id then raise exception 'Elige una sucursal diferente.';end if;
 if p_nueva is not null and not exists(select 1 from public.sucursales where id=p_nueva) then raise exception 'La sucursal no existe.';end if;
 if not public.razon_admite_sucursal(o.rfc_receptor,p_nueva) then raise exception 'La razón social de la orden no corresponde a la sucursal elegida.';end if;
 -- Impide que una importación o una liga se modifique durante la validación y el traslado.
 lock table public.factura_ordenes,public.orden_renglones,public.recepciones_dodo,public.recepciones_app in share row exclusive mode;
 if exists(select 1 from public.recepciones_dodo d join public.orden_renglones r on r.id=d.orden_renglon_id where r.orden_id=o.id)
 or exists(select 1 from public.recepciones_app a join public.orden_renglones r on r.id=a.orden_renglon_id where r.orden_id=o.id and a.conciliada_en is not null) then
  raise exception 'La orden tiene recepciones importadas o conciliadas con Dodo IS. Revisa su vínculo de origen antes de cambiar la sucursal.';
 end if;
 select coalesce(array_agg(x.factura_id order by x.factura_id),'{}'::uuid[]) into ids from public.factura_ordenes x join public.facturas t on t.id=x.factura_id where x.orden_id=o.id and t.estado<>'cancelada';
 for f in select * from public.facturas where id=any(ids) order by id for update loop
  if exists(select 1 from public.factura_ordenes x where x.factura_id=f.id and x.orden_id<>o.id) then raise exception 'Una factura está compartida con otra orden. Revisa sus vínculos antes de corregir.';end if;
  if exists(select 1 from public.saldo_aplicaciones s where s.factura_id=f.id and s.quitada_en is null) then raise exception 'Una factura tiene saldo a favor aplicado. Quítalo antes de cambiar la sucursal.';end if;
  if exists(select 1 from public.pago_aplicaciones a join public.pagos p on p.id=a.pago_id where a.factura_id=f.id and p.anulado_en is null)
  or exists(select 1 from public.reservas_boveda b where b.factura_id=f.id and b.anulado_en is null) then raise exception 'Una factura tiene pagos o reservas vigentes. Revisa su origen antes de cambiar la sucursal.';end if;
  if exists(select 1 from public.factura_recepciones r where r.factura_id=f.id and r.anulada_en is null)
  or f.sustituido_por is not null or exists(select 1 from public.facturas x where x.sustituido_por=f.id or (f.uuid is not null and x.uuid_relacionado=f.uuid) or (f.uuid_relacionado is not null and x.uuid=f.uuid_relacionado))
  or exists(select 1 from public.complemento_facturas c where c.factura_uuid=f.uuid) then raise exception 'Una factura tiene recepción directa, sustitución o CFDI relacionado. Revisa esos vínculos antes de corregir.';end if;
  if not public.razon_admite_sucursal(f.rfc_receptor,p_nueva) then raise exception 'La razón social de una factura no corresponde a la sucursal elegida.';end if;
 end loop;
 select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]'::jsonb) into respaldo from public.recepciones_app a join public.orden_renglones r on r.id=a.orden_renglon_id where r.orden_id=o.id;
 select nombre into anterior from public.sucursales where id=o.sucursal_id;
 select nombre into nueva from public.sucursales where id=p_nueva;
 detalle:=coalesce(anterior,'Oficina')||' → '||coalesce(nueva,'Oficina')||'. Motivo: '||trim(p_motivo)||'. Se conservan cantidades y fechas de recepción.';
 update public.ordenes_compra set sucursal_id=p_nueva where id=o.id;
 update public.facturas set sucursal_id=p_nueva where id=any(ids);
 insert into public.orden_sucursal_correcciones(id,orden_id,sucursal_anterior,sucursal_nueva,motivo,facturas,recepciones,usuario_id)
 values(p_solicitud,o.id,o.sucursal_id,p_nueva,trim(p_motivo),ids,respaldo,auth.uid());
 insert into public.orden_historial(orden_id,evento,nota,usuario) values(o.id,'Sucursal corregida',detalle,auth.uid());
 insert into public.compra_notas(factura_id,texto,usuario_id) select unnest(ids),'Sucursal corregida junto con la orden '||o.folio||': '||detalle,auth.uid();
 return p_solicitud;
end $$;

create or replace view public.capex_resumen with(security_invoker=true) as
with pre as(
 select p.proyecto_id,p.categoria,p.monto from public.capex_presupuestos p
 where p.revision=(select max(x.revision) from public.capex_presupuestos x where x.proyecto_id=p.proyecto_id)
),pag as(
 select x.factura_id,sum(x.monto) pagado from(
  select pa.factura_id,pa.monto from public.pago_aplicaciones pa join public.pagos g on g.id=pa.pago_id where g.anulado_en is null
  union all select s.factura_id,s.monto from public.saldo_aplicaciones s where s.quitada_en is null) x group by x.factura_id
),fac as(
 select a.proyecto_id,a.categoria,
  sum(case when f.tipo='egreso' then -a.monto else a.monto end) facturado,
  sum(case when f.tipo='egreso' then -1 else 1 end*a.monto*f.total/nullif(f.subtotal-f.descuento,0)) facturado_con_iva,
  sum(case when f.tipo='egreso' then 0 else a.monto*coalesce(pag.pagado,0)/nullif(f.subtotal-f.descuento,0) end) pagado_con_iva,
  sum(case when f.tipo='egreso' then 0 else a.monto*coalesce(pag.pagado,0)/nullif(f.total,0) end) pagado
 from public.capex_asignaciones a join public.facturas f on f.id=a.factura_id left join pag on pag.factura_id=f.id
 where f.estado<>'cancelada' group by a.proyecto_id,a.categoria
),ord as(
 select a.proyecto_id,a.categoria,sum(greatest(0,a.monto-coalesce((
  select sum(case when f.tipo='egreso' then -b.monto else b.monto end)
  from public.factura_ordenes fo join public.facturas f on f.id=fo.factura_id and f.estado<>'cancelada'
  join public.capex_asignaciones b on b.factura_id=f.id and b.proyecto_id=a.proyecto_id and b.categoria=a.categoria
  where fo.orden_id=a.orden_id),0))) comprometido
 from public.capex_asignaciones a join public.ordenes_compra o on o.id=a.orden_id
 where o.estado='confirmada' group by a.proyecto_id,a.categoria
),llaves as(
 select proyecto_id,categoria from pre union select proyecto_id,categoria from fac union select proyecto_id,categoria from ord
)
select l.proyecto_id,l.categoria,pre.monto presupuesto,
 round(coalesce(ord.comprometido,0),2) comprometido,
 round(coalesce(fac.facturado,0),2) facturado,
 round(coalesce(fac.pagado,0),2) pagado,
 round(coalesce(fac.pagado_con_iva,0),2) pagado_con_iva,
 round(coalesce(fac.facturado_con_iva,0)-coalesce(fac.pagado_con_iva,0),2) por_pagar_con_iva,
 round(pre.monto-coalesce(ord.comprometido,0)-coalesce(fac.facturado,0),2) por_ejercer,
 round(coalesce(ord.comprometido,0)+coalesce(fac.facturado,0)-pre.monto,2) desviacion
from llaves l
left join pre on pre.proyecto_id=l.proyecto_id and pre.categoria=l.categoria
left join fac on fac.proyecto_id=l.proyecto_id and fac.categoria=l.categoria
left join ord on ord.proyecto_id=l.proyecto_id and ord.categoria=l.categoria;

-- Banca: el anticipo es una categoría más y un pago de factura puede dejar la diferencia a favor.
alter table public.banca_conciliaciones drop constraint banca_conciliaciones_tipo_check,drop constraint banca_conciliaciones_pago_creado;
alter table public.banca_conciliaciones add constraint banca_conciliaciones_tipo_check check(tipo in ('pago_proveedor','cobro_tarjeta','cobro_rappi','nomina','sin_documento','pago_factura','gasto','comision_bancaria','anticipo')),
 add constraint banca_conciliaciones_pago_creado check((tipo in ('pago_factura','gasto','comision_bancaria','anticipo'))=(pago_creado_id is not null));

create or replace function public.categorizar_banca(p_solicitud uuid,p_movimientos uuid[],p_datos jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
<<cat>>
declare previa public.banca_conciliaciones;sol jsonb;categoria text:=p_datos->>'categoria';nota text:=trim(coalesce(p_datos->>'nota',''));
 cta public.banca_cuentas;m public.banca_movimientos;n integer;ncargos integer;ncuentas integer;total numeric;iva numeric:=0;
 proveedor uuid:=nullif(p_datos->>'proveedor','')::uuid;sucursal uuid:=nullif(p_datos->>'sucursal','')::uuid;movimiento_iva uuid:=nullif(p_datos->>'movimiento_iva','')::uuid;
 otro_pago boolean:=coalesce(p_datos->>'otro_pago','false')='true';no_es_factura boolean:=coalesce(p_datos->>'no_es_factura','false')='true';
 cuenta_pl text;concepto text;descripcion text;aplicaciones jsonb;factura uuid;pago uuid;parecido record;referencia text;
 a_favor numeric:=coalesce(nullif(p_datos->>'a_favor','')::numeric,0);orden uuid:=nullif(p_datos->>'orden','')::uuid;motivo_anticipo text:=nullif(trim(coalesce(p_datos->>'motivo_anticipo','')),'');
begin
 if public.mi_rol()::text is distinct from 'admin' then raise exception 'Solo administración categoriza movimientos bancarios.';end if;
 if p_solicitud is null or coalesce(array_length(p_movimientos,1),0) not between 1 and 2 or categoria is null or categoria not in ('pago_factura','gasto','comision_bancaria','anticipo') or length(nota)>800 then raise exception 'Revisa los datos del movimiento.';end if;
 sol:=jsonb_build_object('movimientos',(select jsonb_agg(x order by x) from unnest(p_movimientos) x),'datos',p_datos);
 perform pg_advisory_xact_lock(hashtextextended('banca-conciliacion:'||p_solicitud,0));
 select * into previa from public.banca_conciliaciones where id=p_solicitud;
 if found then
  if previa.creado_por<>auth.uid() or previa.solicitud is distinct from sol then raise exception 'La solicitud ya se utilizó con otros datos.';end if;
  if previa.anulada_en is not null then raise exception 'Ese registro ya se deshizo; vuelve a abrir el movimiento.';end if;
  return previa.id;
 end if;

 -- Sin bloquear la llave: importar_banregio liga renglones a estos movimientos con la cuenta ya tomada.
 perform 1 from public.banca_movimientos b where b.id=any(p_movimientos) order by b.id for no key update;
 select count(*),count(*) filter(where b.cargo>0),count(distinct b.cuenta_id),sum(b.cargo) into n,ncargos,ncuentas,total from public.banca_movimientos b where b.id=any(p_movimientos);
 if n<>array_length(p_movimientos,1) then raise exception 'Algún movimiento no existe o está repetido.';end if;
 if ncargos<>n then raise exception 'Solo cargos se registran como pago o gasto.';end if;
 if ncuentas<>1 or (n>1 and categoria<>'comision_bancaria') then raise exception 'Elige un solo movimiento.';end if;
 if exists(select 1 from public.banca_conciliacion_movimientos x where x.movimiento_id=any(p_movimientos) and x.activa) then raise exception 'El movimiento ya está conciliado. Recarga la lista.';end if;
 select b.* into m from public.banca_movimientos b where b.id=any(p_movimientos) order by (b.id=movimiento_iva) nulls first,b.fila_origen limit 1;
 select b.* into cta from public.banca_cuentas b where b.id=m.cuenta_id for update;
 -- Misma regla que Compras: la principal admite todas y Oficina; las demás, solo sus sucursales.
 if categoria not in ('pago_factura','anticipo') and not public.razon_admite_sucursal(cta.rfc,sucursal) then
  if sucursal is null then raise exception 'Elige la sucursal: esta razón social no registra gastos de Oficina.';end if;
  raise exception 'La sucursal no es de la razón social de la cuenta.';
 end if;

 if categoria='comision_bancaria' then
  if n=2 then
   if movimiento_iva is null or not movimiento_iva=any(p_movimientos) then raise exception 'Indica cuál de los dos movimientos es el IVA.';end if;
   if (select count(distinct b.fecha) from public.banca_movimientos b where b.id=any(p_movimientos))<>1 then raise exception 'La comisión y su IVA deben ser del mismo día.';end if;
   select b.cargo into iva from public.banca_movimientos b where b.id=movimiento_iva;
   if iva>total-iva then raise exception 'El IVA no puede ser mayor que la comisión. Revisa cuál es cuál.';end if;
  elsif movimiento_iva is not null then raise exception 'Falta incluir la comisión junto con su IVA.';
  end if;
  proveedor:=coalesce(proveedor,cta.proveedor_banco_id);
  if proveedor is null then raise exception 'Elige el proveedor del banco en tu catálogo.';end if;
  cuenta_pl:='otros';concepto:='comisiones_bancarias';descripcion:='Comisión bancaria';
 elsif categoria='gasto' then
  iva:=coalesce(nullif(p_datos->>'iva','')::numeric,0);cuenta_pl:=p_datos->>'cuenta_pl';descripcion:=trim(coalesce(p_datos->>'concepto',''));
  if cuenta_pl is null or cuenta_pl not in ('repartidores','marketing_agregadores','marketing','renta','servicios','mantenimiento','consumibles_equipo','otros','insumos','inversiones','regalias') then raise exception 'Elige la cuenta del P&L.';end if;
  if length(descripcion) not between 3 and 300 then raise exception 'Escribe el concepto del gasto (3 a 300 caracteres).';end if;
 end if;
 if proveedor is null then raise exception 'Elige el proveedor.';end if;
 if categoria='anticipo' then
  if coalesce(length(motivo_anticipo),0) not between 5 and 500 then raise exception 'Escribe el motivo del anticipo (5 a 500 caracteres).';end if;
  if not coalesce((select v.activo from public.proveedores v where v.id=cat.proveedor),false) then raise exception 'Elige un proveedor activo.';end if;
  perform public.validar_orden_anticipo(orden,proveedor,cta.rfc);
  a_favor:=total;
 elsif categoria<>'pago_factura' and a_favor<>0 then raise exception 'Solo un pago de factura o un anticipo deja dinero a favor.';
 end if;
 if iva<0 or iva<>round(iva,2) or iva>=total then raise exception 'El IVA debe ser menor que el cargo.';end if;

 -- Mismo candado que registrar_pago_simple: Compras y Banca no registran a la vez pagos de un proveedor.
 perform pg_advisory_xact_lock(hashtextextended('pago-proveedor:'||proveedor,0));
 -- Candados. Una comisión del banco se repite a diario, pero solo choca con un pago que nadie ha conciliado.
 select p.id,p.fecha into parecido from public.pagos p where p.proveedor_id=cat.proveedor and p.anulado_en is null and p.forma='transferencia' and p.monto=cat.total
  and (p.rfc_pagador is null or p.rfc_pagador=cta.rfc) and p.fecha between m.fecha-7 and m.fecha+7
  and not exists(select 1 from public.banca_conciliacion_documentos z where z.pago_id=p.id and z.activa) order by abs(p.fecha-m.fecha) limit 1;
 if found then
  if not otro_pago then raise exception using message=format('Ya hay un pago a este proveedor por el mismo monto, del %s. Empareja ese pago o confirma que es otro.',to_char(parecido.fecha,'DD/MM/YYYY')),hint='otro_pago';end if;
  if length(nota)<5 then raise exception 'Escribe una nota que explique por qué es otro pago.';end if;
  nota:=nota||' · Confirmado: es otro pago.';
 end if;
 if categoria='gasto' then
  select f.id into parecido from public.facturas_saldo f where f.proveedor_id=cat.proveedor and f.rfc_receptor=cta.rfc and f.tipo='ingreso' and f.estado::text in ('por_pagar','parcial') and f.saldo=cat.total limit 1;
  if found then
   if not no_es_factura then raise exception using message='Este proveedor tiene una factura pendiente por el mismo monto. Usa «Pago de factura» o confirma que no es esa.',hint='no_es_factura';end if;
   nota:=concat_ws(' · ',nullif(nota,''),'Confirmado: no es la factura pendiente del mismo monto.');
  end if;
 end if;

 if categoria='pago_factura' then
  aplicaciones:=p_datos->'aplicaciones';
  if jsonb_typeof(aplicaciones) is distinct from 'array' or jsonb_array_length(aplicaciones) not between 1 and 200 then raise exception 'Elige al menos una factura.';end if;
  if exists(select 1 from jsonb_to_recordset(aplicaciones) x(monto numeric) where x.monto<>round(x.monto,2)) then raise exception 'El monto de cada factura lleva hasta dos decimales.';end if;
  -- Se bloquean antes de revisar reservas: reservar_boveda también toma la factura.
  perform 1 from public.facturas f where f.id in (select x.factura_id from jsonb_to_recordset(aplicaciones) x(factura_id uuid)) order by f.id for update;
  if exists(select 1 from jsonb_to_recordset(aplicaciones) x(factura_id uuid) left join public.facturas f on f.id=x.factura_id where f.rfc_receptor is distinct from cta.rfc) then raise exception 'Las facturas deben ser de la razón social de la cuenta.';end if;
  if exists(select 1 from jsonb_to_recordset(aplicaciones) x(factura_id uuid) join public.reservas_boveda_saldo r on r.factura_id=x.factura_id where r.anulado_en is null and r.pendiente>0) then raise exception 'Libera la reserva de bóveda antes de pagar por banco.';end if;
  -- Misma cuenta que usa el P&L: la del renglón mayor o, si no trae, la del encabezado. Igual que cuentaDePago en lib/banca/conciliacion.ts.
  select case coalesce(r.cuenta_pl,f.cuenta_pl) when 'renta' then 'renta' when 'servicios' then 'servicios' when 'marketing' then 'marketing' when 'marketing_agregadores' then 'marketing' when 'inversiones' then 'capex' when 'regalias' then 'regalias' else 'proveedores' end
   into concepto from jsonb_to_recordset(aplicaciones) x(factura_id uuid,monto numeric) join public.facturas f on f.id=x.factura_id
    left join lateral (select q.cuenta_pl from public.factura_conceptos q where q.factura_id=f.id and q.importe>0 order by q.importe desc,q.id limit 1) r on true
   order by x.monto desc,f.id limit 1;
 elsif categoria='anticipo' then
  aplicaciones:='[]'::jsonb;
  select case v.cuenta_pl when 'renta' then 'renta' when 'servicios' then 'servicios' when 'marketing' then 'marketing' when 'marketing_agregadores' then 'marketing' when 'inversiones' then 'capex' when 'regalias' then 'regalias' else 'proveedores' end
   into concepto from public.proveedores v where v.id=cat.proveedor;
 else
  factura:=public.registrar_gasto_manual(jsonb_build_object('rfc_receptor',cta.rfc,'proveedor_id',proveedor,'folio',format('BANCO %s-%s',to_char(m.fecha,'YYYYMMDD'),m.fila_origen),
   'fecha',m.fecha,'vence_el',m.fecha,'subtotal',total-iva,'iva',iva,'retencion_iva',0,'retencion_isr',0,'total',total,'sucursal_id',sucursal,
   'renglones',jsonb_build_array(jsonb_build_object('descripcion',descripcion,'importe',total-iva,'cuenta_pl',cuenta_pl))));
  -- La comisión es del mes en que se cobró, aunque las facturas de ese proveedor cubran otro mes.
  if categoria='comision_bancaria' then update public.facturas set cubre_desde=date_trunc('month',m.fecha)::date,cubre_hasta=(date_trunc('month',m.fecha)+interval '1 month - 1 day')::date where id=factura;end if;
  aplicaciones:=jsonb_build_array(jsonb_build_object('factura_id',factura,'monto',total));
  concepto:=coalesce(concepto,case cuenta_pl when 'renta' then 'renta' when 'servicios' then 'servicios' when 'marketing' then 'marketing' when 'marketing_agregadores' then 'marketing' when 'inversiones' then 'capex' when 'regalias' then 'regalias' else 'proveedores' end);
 end if;

 referencia:=case when length(trim(m.referencia))>=3 then trim(m.referencia) else format('Banregio %s · fila %s',to_char(m.fecha,'DD/MM/YYYY'),m.fila_origen) end;
 pago:=public.registrar_pago_favor(proveedor,m.fecha,total,'transferencia','Banregio ••'||right(cta.numero,4),referencia,null,aplicaciones,
  case when not public.es_dia_de_pago(m.fecha) then 'Movimiento bancario del '||to_char(m.fecha,'DD/MM/YYYY') end,a_favor);
 update public.pagos set origen_fondos='transferencia',rfc_pagador=cta.rfc,solicitud_id=p_solicitud,solicitud_datos=sol,orden_id=case when categoria='anticipo' then cat.orden end,motivo_anticipo=case when categoria='anticipo' then cat.motivo_anticipo end where id=pago;
 insert into public.banca_conciliaciones(id,cuenta_id,tipo,concepto,nota,monto_movimientos,monto_documentos,diferencia,solicitud,creado_por,pago_creado_id,factura_creada_id)
  values(p_solicitud,cta.id,categoria,concepto,nota,-total,-total,0,sol,auth.uid(),pago,factura);
 insert into public.banca_conciliacion_movimientos(conciliacion_id,movimiento_id) select p_solicitud,x from unnest(p_movimientos) x;
 insert into public.banca_conciliacion_documentos(conciliacion_id,tipo_documento,pago_id,monto) values(p_solicitud,'pago',pago,-total);
 if categoria='comision_bancaria' then update public.banca_cuentas set proveedor_banco_id=proveedor where id=cta.id and proveedor_banco_id is distinct from proveedor;end if;
 return p_solicitud;
end$$;

-- Búsqueda de Pagos realizados: el texto se compara literal y el monto, completo.
create function public.buscar_pagos(p_filtros jsonb,p_pagina integer) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_q text:=translate(lower(trim(coalesce(p_filtros->>'q',''))),'áéíóúüñ','aeiouun');v_num text:=replace(replace(replace(v_q,'$',''),',',''),' ','');v_monto numeric;
 v_estado text:=coalesce(p_filtros->>'estado','');v_total integer;v_suma numeric;v_pagina integer;v_filas jsonb;v_por constant integer:=50;v_ids uuid[];
begin
 if not public.ve_compras() then raise exception 'Sin permiso para consultar pagos.';end if;
 if v_num ~ '^\d{1,12}(\.\d{1,2})?$' then v_monto:=v_num::numeric;end if;
 with banco as(select c.rfc,min(m.fecha) as desde from public.banca_cuentas c join public.banca_movimientos m on m.cuenta_id=c.id group by c.rfc)
 select array_agg(p.id order by p.fecha desc,p.creado_en desc,p.id),count(*),coalesce(sum(p.monto) filter(where p.anulado_en is null),0) into v_ids,v_total,v_suma
 from public.pagos p join public.proveedores v on v.id=p.proveedor_id left join banco b on b.rfc=p.rfc_pagador
 where (nullif(p_filtros->>'desde','') is null or p.fecha>=(p_filtros->>'desde')::date) and (nullif(p_filtros->>'hasta','') is null or p.fecha<=(p_filtros->>'hasta')::date)
  and (nullif(p_filtros->>'proveedor','') is null or p.proveedor_id=(p_filtros->>'proveedor')::uuid)
  and (nullif(p_filtros->>'empresa','') is null or p.rfc_pagador=p_filtros->>'empresa') and (nullif(p_filtros->>'forma','') is null or p.forma::text=p_filtros->>'forma')
  and (v_estado<>'anulados' or p.anulado_en is not null)
  and (v_estado<>'saldo' or exists(select 1 from public.saldos_favor s where s.origen='pago' and s.id=p.id and s.disponible>0))
  and (v_estado<>'sin_emparejar' or (p.anulado_en is null and p.forma='transferencia' and p.fecha>=b.desde and not exists(select 1 from public.banca_conciliacion_documentos z where z.pago_id=p.id and z.activa)))
  and (v_q='' or p.monto=v_monto
   or strpos(translate(lower(v.razon_social||' '||coalesce(v.nombre_comercial,'')||' '||coalesce(p.referencia,'')),'áéíóúüñ','aeiouun'),v_q)>0
   or exists(select 1 from public.pago_aplicaciones a join public.facturas f on f.id=a.factura_id where a.pago_id=p.id and strpos(translate(lower(coalesce(f.serie,'')||coalesce(f.folio,'')),'áéíóúüñ','aeiouun'),v_q)>0)
   or exists(select 1 from public.saldo_aplicaciones s join public.facturas f on f.id=s.factura_id where s.pago_id=p.id and s.quitada_en is null and strpos(translate(lower(coalesce(f.serie,'')||coalesce(f.folio,'')),'áéíóúüñ','aeiouun'),v_q)>0));
 v_pagina:=least(greatest(coalesce(p_pagina,1),1),greatest(1,ceil(v_total::numeric/v_por)::integer));
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'fecha',p.fecha,'proveedor',coalesce(nullif(v.nombre_comercial,''),v.razon_social),'referencia',p.referencia,'forma',p.forma,'monto',p.monto,'a_favor',p.a_favor,
   'disponible',coalesce((select s.disponible from public.saldos_favor s where s.origen='pago' and s.id=p.id),0),'anulado',p.anulado_en is not null,
   'emparejado',case when p.anulado_en is null and p.forma='transferencia' and exists(select 1 from public.banca_cuentas c join public.banca_movimientos m on m.cuenta_id=c.id where c.rfc=p.rfc_pagador and m.fecha<=p.fecha)
     then exists(select 1 from public.banca_conciliacion_documentos z where z.pago_id=p.id and z.activa) end,
   'facturas',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'serie',f.serie,'folio',f.folio,'uuid',f.uuid) order by f.fecha_emision,f.id) from public.facturas f
     where f.id in(select a.factura_id from public.pago_aplicaciones a where a.pago_id=p.id union select s.factura_id from public.saldo_aplicaciones s where s.pago_id=p.id and s.quitada_en is null)),'[]'::jsonb)) order by i.n),'[]'::jsonb) into v_filas
 from unnest(v_ids[(v_pagina-1)*v_por+1:v_pagina*v_por]) with ordinality i(id,n) join public.pagos p on p.id=i.id join public.proveedores v on v.id=p.proveedor_id;
 return jsonb_build_object('total',v_total,'suma',v_suma,'pagina',v_pagina,'filas',v_filas);
end$$;
revoke all on function public.buscar_pagos(jsonb,integer) from public,anon;
grant execute on function public.buscar_pagos(jsonb,integer) to authenticated;

revoke all on function public.registrar_pago_favor(uuid,date,numeric,text,text,text,text,jsonb,text,numeric),public.registrar_pago(uuid,date,numeric,text,text,text,text,jsonb,text),public.validar_orden_anticipo(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.registrar_pago_con_saldo(jsonb),public.registrar_saldo_reconocido(jsonb),public.aplicar_saldo(uuid,text,uuid,uuid,numeric,date),public.quitar_saldo_aplicado(uuid,text),public.anular_saldo_reconocido(uuid,text) from public,anon;
grant execute on function public.registrar_pago_con_saldo(jsonb),public.registrar_saldo_reconocido(jsonb),public.aplicar_saldo(uuid,text,uuid,uuid,numeric,date),public.quitar_saldo_aplicado(uuid,text),public.anular_saldo_reconocido(uuid,text) to authenticated;
commit;
