-- Zapopan-1 La Calma: cancela la recolección de $36,932 (14–20/12), sube los fondos a $5,000 y registra la de $30,329.50.
-- Autorizado por Sebastián el 22/12/2026. Correr completo en el SQL Editor de producción. Si algo no coincide, no guarda nada.
--  · La entrega de $36,932 (folio 012 repetido, recogida por Julio, sin recibir en corporativo) queda Rechazada, con motivo.
--  · Fondo de bóveda $4,500 → $5,000 y fondo autorizado de caja chica $3,000 → $5,000, solo en La Calma. No mueve dinero.
--  · Nueva entrega folio 014 por $30,329.50, con la función del botón "Preparar recolección". Queda Por recoger.
-- $36,932 − $2,203.50 de gastos − $4,399 de gasolinas = $30,329.50. Repetible: si ya se aplicó, no hace nada.
do $aplicar$
declare
 v_vieja constant uuid:='f037ecac-c65f-40e7-9473-d77163851f4e';
 v_nueva constant uuid:='7d0a5b1e-1422-4b3c-8e14-202612200014';
 v_s constant uuid:='260324e5-6f5a-44d8-9a75-f4a4ba3ed10e';
 autor uuid; m public.movimientos; v_antes numeric; v_despues numeric;
begin
 if to_regprocedure('public.registrar_recoleccion(uuid,uuid,date,date,numeric,text,text,boolean,boolean)') is null then
  raise exception 'Este no es el proyecto de dodo-money.';
 end if;
 if exists(select 1 from public.movimientos where id=v_nueva) then raise notice 'Ya estaba aplicado. Nada cambió.'; return; end if;
 select p.id into strict autor from public.perfiles p join auth.users u on u.id=p.id
 where lower(u.email)='scervera@dodopizza.mx' and p.rol::text='admin' and p.activo;
 perform set_config('request.jwt.claims',json_build_object('sub',autor,'role','authenticated')::text,true);
 perform 1 from public.cajas where sucursal_id=v_s and tipo='boveda' for update;
 select * into strict m from public.movimientos where id=v_vieja for update;
 if m.sucursal_id<>v_s or m.tipo<>'salida_corporativo' or m.monto<>36932.00 or m.estado<>'confirmado' then
  raise exception 'La salida de $36,932 cambió (monto $%, estado %). Nada se guardó.',m.monto,m.estado;
 end if;
 if m.recepcion is not null then raise exception 'Corporativo ya respondió esta entrega (%). Nada se guardó.',m.recepcion; end if;
 if exists(select 1 from public.movimientos where sucursal_id=v_s and tipo='salida_corporativo' and folio='014' and estado<>'rechazado') then
  raise exception 'Ya existe otra salida con folio 014. Nada se guardó.';
 end if;
 select saldo into strict v_antes from public.saldos_cajas where sucursal_id=v_s and tipo='boveda';
 update public.movimientos set estado='rechazado',
  nota=coalesce(nullif(trim(nota),'')||' · ','')||'Cancelada el 22/12/2026 por Sebastián: el importe correcto es $30,329.50 (folio 014).'
  where id=v_vieja;
 update public.recoleccion_cierres set liberado_en=now() where recoleccion_id=v_vieja and liberado_en is null;
 select saldo into strict v_despues from public.saldos_cajas where sucursal_id=v_s and tipo='boveda';
 if v_despues-v_antes<>36932.00 then raise exception 'La bóveda subiría $% y no $36,932. Nada se guardó.',v_despues-v_antes; end if;
 update public.sucursales set fondo_boveda=5000,fondo_caja_chica=5000 where id=v_s;
 perform public.registrar_recoleccion(v_nueva,v_s,'2026-12-14'::date,'2026-12-20'::date,30329.50,'014',
  'Recolección semana 14 – 20 dic, sin cierres del día; efectivo contado en bóveda. $36,932 de ventas menos $2,203.50 de gastos y $4,399 de gasolinas. Sustituye a la entrega de $36,932. La caja se queda en $5,000.',
  false,true);
end
$aplicar$;
select 'RECOLECCION 014 OK' as resultado, m.folio, m.monto, m.estado::text as estado, r.desde, r.hasta,
       s.fondo_boveda, s.fondo_caja_chica,
       (select saldo from public.saldos_cajas where sucursal_id=s.id and tipo='boveda') as boveda_app
  from public.movimientos m join public.recolecciones_corporativo r on r.id=m.id join public.sucursales s on s.id=m.sucursal_id
 where m.id in ('f037ecac-c65f-40e7-9473-d77163851f4e','7d0a5b1e-1422-4b3c-8e14-202612200014') order by m.creado_en;
