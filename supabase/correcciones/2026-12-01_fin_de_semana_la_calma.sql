-- Corrección del fin de semana 28–29/11 en Zapopan-1 La Calma. Correr completo en el SQL Editor de Supabase.
-- Lote FINDE-LA-CALMA-20261128: el turno del sábado no se cerró en la noche y el domingo se trabajó como "traspasos"
-- dentro de él; se cerró hasta el lunes 30 a las 8:55 a.m. El cierre semanal tomaba para el sábado ese cierre ($2,287)
-- y el domingo salía "Sin arqueos". El efectivo del sábado ($4,964) nunca pasó a la bóveda en la app.
--  · Sábado: su arqueo de las 11:05 p.m. pasa a ser su cierre (efectivo $4,964, tarjeta $3,340); el turno cierra a esa hora.
--  · Retiro a bóveda de $4,964 del sábado (está en físico), con la hora de ese cierre.
--  · Domingo: turno nuevo con los arqueos de las 3:59 p.m. y 11:15 p.m.; el de las 11:15 p.m. es su cierre
--    (efectivo $1,787, tarjeta $11,302, Rappi $4,265.80).
--  · El cierre del lunes 30 a las 8:55 a.m. ($2,787 contados) se anula: repite el cajón del domingo con $500 de más.
--    Su retiro automático pasa al turno del domingo y de $2,287 a $1,787.
-- Efecto: la bóveda en la app pasa de $23,241.50 a $27,705.50 (+$4,964 −$500).
-- Repetible: si el turno del domingo ya existe, no hace nada. Si algo no coincide, no guarda nada.
do $aplicar$
declare
 v_lote constant text:='FINDE-LA-CALMA-20261128';
 v_s constant uuid:='260324e5-6f5a-44d8-9a75-f4a4ba3ed10e';
 autor uuid; t28 public.turnos; t29 uuid; a_sab public.arqueos; a_dom1 public.arqueos; a_dom public.arqueos; a_lun public.arqueos;
 r_lun public.movimientos; c_venta uuid; c_boveda uuid; v_saldo numeric; n int;
begin
 if exists(select 1 from public.turnos where sucursal_id=v_s and fecha='2026-11-29') then
  raise notice 'Ya existe el turno del domingo 29. Nada cambió.'; return;
 end if;
 select p.id into strict autor from public.perfiles p join auth.users u on u.id=p.id
 where lower(u.email)='scervera@dodopizza.mx' and p.rol::text='admin' and p.activo;
 select * into strict t28 from public.turnos where sucursal_id=v_s and fecha='2026-11-28';
 -- Los cuatro arqueos que se mueven o cambian, identificados por su hora y su conteo.
 select * into strict a_sab from public.arqueos where turno_id=t28.id and anulado_en is null and momento='traspaso'
  and total_contado=5464.00 and creado_en between '2026-11-29 05:05:00+00' and '2026-11-29 05:06:00+00';
 select * into strict a_dom1 from public.arqueos where turno_id=t28.id and anulado_en is null and momento='traspaso'
  and total_contado=1335.00 and creado_en between '2026-11-29 21:58:00+00' and '2026-11-29 22:00:00+00';
 select * into strict a_dom from public.arqueos where turno_id=t28.id and anulado_en is null and momento='traspaso'
  and total_contado=2287.00 and creado_en between '2026-11-30 05:15:00+00' and '2026-11-30 05:16:00+00';
 select * into strict a_lun from public.arqueos where turno_id=t28.id and anulado_en is null and momento='cierre' and total_contado=2787.00;
 if a_sab.ventas_efectivo+a_sab.diferencia<>4964.00 or a_dom.ventas_efectivo+a_dom.diferencia<>1787.00 or a_dom.tarjeta_real<>11302.00 then
  raise exception 'Los arqueos del sábado y domingo no tienen las cifras esperadas. Nada se guardó.';
 end if;
 select * into strict r_lun from public.movimientos where turno_id=t28.id and tipo='retiro_boveda' and estado='confirmado' and monto=2287.00;
 select count(*) into n from public.movimientos where turno_id=t28.id and tipo='retiro_boveda' and estado<>'rechazado';
 if n<>1 then raise exception 'El turno del sábado tiene % retiros a bóveda y se esperaba 1. Nada se guardó.',n;end if;
 if exists(select 1 from public.cierres_dia where sucursal_id=v_s and fecha>='2026-11-28') then
  raise exception 'Ya hay un cierre del día del 28 o posterior. Nada se guardó.';
 end if;
 select saldo into strict v_saldo from public.saldos_cajas where sucursal_id=v_s and tipo='boveda';
 if v_saldo<>23241.50 then raise exception 'La bóveda en la app tiene $% y no $23,241.50: algo cambió. Nada se guardó.',v_saldo;end if;
 select id into strict c_venta from public.cajas where sucursal_id=v_s and tipo='venta';
 select id into strict c_boveda from public.cajas where sucursal_id=v_s and tipo='boveda';

 -- Sábado: cierre a las 11:05 p.m.
 update public.arqueos set momento='cierre' where id=a_sab.id;
 update public.turnos set cerrado_en=a_sab.creado_en where id=t28.id;
 insert into public.movimientos(sucursal_id,turno_id,tipo,caja_origen_id,caja_destino_id,monto,nota,estado,registrado_por,creado_en,confirmado_en)
 values(v_s,t28.id,'retiro_boveda',c_venta,c_boveda,4964.00,
  v_lote||' · Corrección: retiro al cierre del sábado 28/11 (el turno quedó abierto hasta el lunes; el efectivo sí está en la bóveda).',
  'confirmado',autor,a_sab.creado_en,a_sab.creado_en);

 -- Domingo: turno propio, cierre a las 11:15 p.m.
 insert into public.turnos(sucursal_id,fecha,tipo,encargado_id,abierto_en,cerrado_en)
 values(v_s,'2026-11-29',t28.tipo,t28.encargado_id,a_sab.creado_en,a_dom.creado_en) returning id into t29;
 update public.arqueos set turno_id=t29 where id in (a_dom1.id,a_dom.id,a_lun.id);
 update public.arqueos set momento='cierre',rappi_real=4265.80 where id=a_dom.id;
 update public.arqueos set anulado_en=now(),anulado_por=autor,
  motivo_anulacion=v_lote||': cierre tardío del lunes 30/11 8:55 a.m.; repite el cajón del domingo con $500 de más. El cierre del domingo es el de las 11:15 p.m.'
  where id=a_lun.id;
 update public.movimientos set turno_id=t29,monto=1787.00,
  nota=nota||' · '||v_lote||': pasa al turno del domingo 29/11 y de $2,287 a $1,787 (efectivo del domingo).'
  where id=r_lun.id;

 select saldo into strict v_saldo from public.saldos_cajas where sucursal_id=v_s and tipo='boveda';
 if v_saldo<>27705.50 then raise exception 'La bóveda quedaría en $% y no en $27,705.50. Nada se guardó.',v_saldo;end if;
 raise notice '% OK · sábado $4,964, domingo $1,787 y bóveda en $27,705.50',v_lote;
end
$aplicar$;
select 'FIN DE SEMANA LA CALMA OK' as resultado, t.fecha, a.momento::text as momento, a.ventas_efectivo+a.diferencia as efectivo,
       a.tarjeta_real, a.rappi_real, a.anulado_en is not null as anulado,
       (select saldo from public.saldos_cajas where sucursal_id='260324e5-6f5a-44d8-9a75-f4a4ba3ed10e' and tipo='boveda') as boveda_app
  from public.arqueos a join public.turnos t on t.id=a.turno_id
 where t.sucursal_id='260324e5-6f5a-44d8-9a75-f4a4ba3ed10e' and t.fecha in ('2026-11-28','2026-11-29')
 order by a.creado_en;
