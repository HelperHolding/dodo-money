-- Zapopan-1 La Calma: sobrante de bóveda de $144.84 contra el conteo del 22/12. Lote SOBRANTE-BOVEDA-LA-CALMA-20261222.
-- Conteo de Sebastián tras entregar la recolección 014: $5,000 de fondo + $1,825 del efectivo del 21/12 = $6,825.
-- La app marca $6,680.16. Se registra un ajuste de conciliación: no crea venta, retiro ni gasto.
-- ANTES: Julio debe confirmar en la app la salida 014 de $30,329.50. Correr completo en el SQL Editor de producción.
-- Los retiros de turnos del 22/12 en adelante no estorban: se descuentan de la comparación.
-- Si algo no coincide, no guarda nada. Repetible.
do $aplicar$
declare
 v_lote constant text:='SOBRANTE-BOVEDA-LA-CALMA-20261222';
 v_s constant uuid:='260324e5-6f5a-44d8-9a75-f4a4ba3ed10e';
 autor uuid; v_estado text; v_antes numeric; v_nuevos numeric; v_despues numeric;
begin
 if to_regprocedure('public.registrar_recoleccion(uuid,uuid,date,date,numeric,text,text,boolean,boolean)') is null then
  raise exception 'Este no es el proyecto de dodo-money.';
 end if;
 if exists(select 1 from public.ajustes_boveda where solicitud=v_lote) then
  raise notice '% ya estaba aplicado. Nada cambió.',v_lote; return;
 end if;
 select p.id into strict autor from public.perfiles p join auth.users u on u.id=p.id
 where lower(u.email)='scervera@dodopizza.mx' and p.rol::text='admin' and p.activo;
 perform 1 from public.cajas where sucursal_id=v_s and tipo='boveda' for update;
 select estado::text into v_estado from public.movimientos where id='7d0a5b1e-1422-4b3c-8e14-202612200014' and monto=30329.50;
 if v_estado is distinct from 'confirmado' then
  raise exception 'Julio todavía no confirma en la app la salida 014 (estado: %). Nada se guardó.',coalesce(v_estado,'no encontrada');
 end if;
 select saldo into strict v_antes from public.saldos_cajas where sucursal_id=v_s and tipo='boveda';
 select coalesce(sum(m.monto),0) into v_nuevos from public.movimientos m join public.turnos t on t.id=m.turno_id
  where m.sucursal_id=v_s and m.tipo='retiro_boveda' and m.estado='confirmado' and t.fecha>='2026-12-22';
 if v_antes-v_nuevos<>6680.16 then
  raise exception 'La bóveda tiene $% ($% sin los retiros nuevos) y se esperaban $6,680.16: algo más cambió. Nada se guardó.',v_antes,v_antes-v_nuevos;
 end if;
 insert into public.ajustes_boveda(sucursal_id,solicitud,importe,saldo_antes,saldo_despues,motivo,autor_id)
 values(v_s,v_lote,-144.84,v_antes,v_antes+144.84,
  'Sobrante de bóveda sin causa identificada, autorizado por Sebastián el 22/12/2026. Conteo físico tras la recolección 014: '
  ||'$5,000 de fondo + $1,825 del efectivo del 21/12 = $6,825 contra $6,680.16 en Dodo MX. Posible origen, sin confirmar: '
  ||'reposición del faltante de $460.60 del 17/12 menos el faltante de $315.52 de la semana del 7 al 13/12. No crea venta, retiro ni gasto.',autor);
 select saldo into strict v_despues from public.saldos_cajas where sucursal_id=v_s and tipo='boveda';
 if v_despues-v_antes<>144.84 then raise exception 'La bóveda subiría $% y no $144.84. Nada se guardó.',v_despues-v_antes; end if;
end
$aplicar$;
select 'SOBRANTE BOVEDA OK' as resultado, a.importe, a.saldo_antes, a.saldo_despues,
       (select saldo from public.saldos_cajas where sucursal_id=a.sucursal_id and tipo='boveda') as boveda_app
  from public.ajustes_boveda a where a.solicitud='SOBRANTE-BOVEDA-LA-CALMA-20261222';
