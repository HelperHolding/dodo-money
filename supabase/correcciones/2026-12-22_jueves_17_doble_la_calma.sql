-- Zapopan-1 La Calma, jueves 17/12: quita el efectivo contado dos veces. Lote JUEVES-LA-CALMA-20261217.
-- El turno matutino cerró con $12,937 y el vespertino capturó la venta de TODO el día ($14,447.60, igual que Dodo IS),
-- así que los $12,937 pasaron dos veces a la bóveda y la semana marca $12,937 de más en efectivo.
--  · Se anula el arqueo de cierre del matutino y se rechaza su retiro de $12,937. El vespertino queda como el del día.
-- Efecto: la bóveda en la app baja $12,937. Correr completo en producción, después de la recolección 014.
-- Si algo no coincide, no guarda nada. Repetible.
do $aplicar$
declare
 v_lote constant text:='JUEVES-LA-CALMA-20261217';
 v_s constant uuid:='260324e5-6f5a-44d8-9a75-f4a4ba3ed10e';
 autor uuid; t_m public.turnos; t_v public.turnos; a_m public.arqueos; a_v public.arqueos; r public.movimientos;
 v_dodo numeric; v_antes numeric; v_despues numeric;
begin
 if to_regprocedure('public.registrar_recoleccion(uuid,uuid,date,date,numeric,text,text,boolean,boolean)') is null then
  raise exception 'Este no es el proyecto de dodo-money.';
 end if;
 if exists(select 1 from public.movimientos where sucursal_id=v_s and tipo='retiro_boveda' and nota like '%'||v_lote||'%') then
  raise notice '% ya estaba aplicado. Nada cambió.',v_lote; return;
 end if;
 select p.id into strict autor from public.perfiles p join auth.users u on u.id=p.id
 where lower(u.email)='scervera@dodopizza.mx' and p.rol::text='admin' and p.activo;
 perform set_config('request.jwt.claims',json_build_object('sub',autor,'role','authenticated')::text,true);
 select * into strict t_m from public.turnos where sucursal_id=v_s and fecha='2026-12-17' and tipo='matutino';
 select * into strict t_v from public.turnos where sucursal_id=v_s and fecha='2026-12-17' and tipo='vespertino';
 select * into strict a_m from public.arqueos where turno_id=t_m.id and momento='cierre' and anulado_en is null;
 select * into strict a_v from public.arqueos where turno_id=t_v.id and momento='cierre' and anulado_en is null;
 select * into strict r from public.movimientos where turno_id=t_m.id and tipo='retiro_boveda' and estado='confirmado';
 select efectivo into strict v_dodo from public.ventas_dia where sucursal_id=v_s and fecha='2026-12-17';
 if a_m.total_contado<>13437.00 or r.monto<>12937.00 then raise exception 'El cierre matutino no tiene las cifras esperadas. Nada se guardó.'; end if;
 if a_v.ventas_efectivo<>v_dodo or v_dodo<>14447.60 then
  raise exception 'El vespertino ($%) no es la venta completa de Dodo IS ($%). Nada se guardó.',a_v.ventas_efectivo,v_dodo;
 end if;
 select saldo into strict v_antes from public.saldos_cajas where sucursal_id=v_s and tipo='boveda';
 update public.arqueos set anulado_en=now(),anulado_por=autor,
  motivo_anulacion=v_lote||': el cierre vespertino capturó la venta de todo el día; este conteo la repetía.' where id=a_m.id;
 update public.movimientos set estado='rechazado',
  nota=coalesce(nullif(trim(nota),'')||' · ','')||v_lote||': retiro repetido; el efectivo ya va en el del turno vespertino.' where id=r.id;
 select saldo into strict v_despues from public.saldos_cajas where sucursal_id=v_s and tipo='boveda';
 if v_antes-v_despues<>12937.00 then raise exception 'La bóveda bajaría $% y no $12,937. Nada se guardó.',v_antes-v_despues; end if;
end
$aplicar$;
select 'JUEVES 17 OK' as resultado, t.tipo::text as turno, a.ventas_efectivo, a.tarjeta_real, a.diferencia, a.anulado_en is not null as anulado,
       (select saldo from public.saldos_cajas where sucursal_id=t.sucursal_id and tipo='boveda') as boveda_app
  from public.arqueos a join public.turnos t on t.id=a.turno_id
 where t.sucursal_id='260324e5-6f5a-44d8-9a75-f4a4ba3ed10e' and t.fecha='2026-12-17' and a.momento='cierre' order by t.abierto_en;
