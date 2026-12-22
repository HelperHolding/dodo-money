-- Zapopan-1 La Calma: gastos y gasolinas que se pagaron con efectivo de la bóveda.
-- Confirmado por Sebastián el 22/12/2026. Lote GASTOS-BOVEDA-LA-CALMA-20261222. Correr completo en el SQL Editor de
-- producción, DESPUÉS de la recolección 014 y de quitar el retiro doble del jueves 17.
--  · Rechaza la reposición de caja chica pendiente de $3,120.50 (con la función del botón Rechazar): incluye estos gastos.
--  · 5 gastos de caja chica pasan a bóveda: $14, $28, $30, $42 y $2,089.50. Total $2,203.50.
--  · 6 gasolinas pagadas por un empleado (compras del 19/11 al 21/12, registradas el 22/12) pasan a bóveda, porque ya se le regresó el dinero. Total $4,398.36.
-- Efecto: bóveda −$6,601.86 y caja chica +$2,203.50. No cambia montos, fechas ni P&L.
-- Usa la función de "Administrar gasto" (queda en historial). Si algo no coincide, no guarda nada. Repetible.
do $aplicar$
declare
 v_lote constant text:='GASTOS-BOVEDA-LA-CALMA-20261222';
 v_s constant uuid:='260324e5-6f5a-44d8-9a75-f4a4ba3ed10e';
 autor uuid; v_repo uuid; g public.gastos_caja_chica;
 n_c int:=0; t_c numeric:=0; n_e int:=0; t_e numeric:=0; b0 numeric; b1 numeric; c0 numeric; c1 numeric;
begin
 if to_regprocedure('public.editar_anular_gasto_admin(uuid,uuid,bigint,text,jsonb,text)') is null then
  raise exception 'Este no es el proyecto de dodo-money.';
 end if;
 if exists(select 1 from public.gastos_historial where motivo like v_lote||'%') then
  raise notice '% ya estaba aplicado. Nada cambió.',v_lote; return;
 end if;
 if not exists(select 1 from public.movimientos where id='7d0a5b1e-1422-4b3c-8e14-202612200014' and estado<>'rechazado')
  or not exists(select 1 from public.movimientos where sucursal_id=v_s and tipo='retiro_boveda' and estado='rechazado' and nota like '%JUEVES-LA-CALMA-20261217%') then
  raise exception 'Corre primero la recolección 014 y la corrección del jueves 17. Nada se guardó.';
 end if;
 select p.id into strict autor from public.perfiles p join auth.users u on u.id=p.id
 where lower(u.email)='scervera@dodopizza.mx' and p.rol::text='admin' and p.activo;
 perform set_config('request.jwt.claims',json_build_object('sub',autor,'role','authenticated')::text,true);
 select saldo into strict b0 from public.saldos_cajas where sucursal_id=v_s and tipo='boveda';
 select saldo into strict c0 from public.saldos_cajas where sucursal_id=v_s and tipo='caja_chica';
 -- Si ya la rechazaste en la app, sigue; si se confirmó, la función del gasto lo detiene.
 select id into v_repo from public.movimientos
  where sucursal_id=v_s and tipo='reposicion_caja_chica' and estado='pendiente' and monto=3120.50;
 if v_repo is not null then perform public.confirmar_movimiento(v_repo,false); end if;
 for g in
  select * from public.gastos_caja_chica
   where sucursal_id=v_s and anulado_en is null and not informativo
     and ((origen='caja_chica' and fecha between '2026-12-14' and '2026-12-22' and monto in (14.00,28.00,30.00,42.00,2089.50))
       or (origen='empleado' and repuesto_en is null and concepto ilike 'Gasolina%' and (fecha,monto) in (('2026-11-19',753.50),('2026-11-26',719.70),
         ('2026-12-02',775.72),('2026-12-09',752.57),('2026-12-15',666.73),('2026-12-21',730.14))))
   order by creado_en,id
 loop
  if g.origen='empleado' then n_e:=n_e+1; t_e:=t_e+g.monto; else n_c:=n_c+1; t_c:=t_c+g.monto; end if;
  perform public.editar_anular_gasto_admin(gen_random_uuid(),g.id,g.version,'editar',
   jsonb_build_object('fecha',g.fecha,'monto',g.monto,'origen','boveda','comprobante',g.comprobante,'uuid_cfdi',g.uuid_cfdi,
    'cuenta_pl',g.cuenta_pl,'concepto',g.concepto,'proveedor',g.proveedor,'pagado_por',null),
   v_lote||case when g.origen='empleado' then ': gasolina ya repuesta al empleado con efectivo de la bóveda.' else ': se pagó con efectivo de la bóveda, no de caja chica.' end);
 end loop;
 if n_c<>5 or t_c<>2203.50 then raise exception 'Caja chica: se encontraron % gastos por $% y se esperaban 5 por $2,203.50. Nada se guardó.',n_c,t_c; end if;
 if n_e<>6 or t_e<>4398.36 then raise exception 'Gasolinas: se encontraron % por $% y se esperaban 6 por $4,398.36. Nada se guardó.',n_e,t_e; end if;
 select saldo into strict b1 from public.saldos_cajas where sucursal_id=v_s and tipo='boveda';
 select saldo into strict c1 from public.saldos_cajas where sucursal_id=v_s and tipo='caja_chica';
 if b0-b1<>6601.86 or c1-c0<>2203.50 then raise exception 'Los saldos no cambiarían lo esperado (bóveda −$%, caja chica +$%). Nada se guardó.',b0-b1,c1-c0; end if;
end
$aplicar$;
select 'GASTOS Y GASOLINAS OK' as resultado, g.fecha, g.concepto, g.monto, g.origen::text as origen,
       (select saldo from public.saldos_cajas where sucursal_id=g.sucursal_id and tipo='boveda') as boveda_app,
       (select sum(monto) from public.movimientos where sucursal_id=g.sucursal_id and tipo='salida_corporativo' and estado='pendiente') as salida_por_recoger,
       (select saldo from public.saldos_cajas where sucursal_id=g.sucursal_id and tipo='caja_chica') as caja_chica_app
  from public.gastos_caja_chica g
 where g.id in (select gasto_id from public.gastos_historial where motivo like 'GASTOS-BOVEDA-LA-CALMA-20261222%')
 order by g.fecha, g.creado_en;
