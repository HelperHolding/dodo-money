-- Diagnóstico (solo lectura): sábado 28 y domingo 29 de noviembre en Zapopan-1 La Calma.
-- El cierre semanal toma como efectivo del día ventas_efectivo + diferencia del arqueo de cierre (o del último traspaso).
-- Correr completo en el SQL Editor de Supabase. No modifica nada.

with s as (select id from sucursales where nombre ilike 'Zapopan-1%' limit 1)

-- 1) Turnos y todos sus arqueos (incluidos anulados)
select '1 arqueo' as revisar, t.fecha, t.tipo::text as turno, a.momento::text as momento,
       a.creado_en, a.anulado_en is not null as anulado,
       a.total_contado, a.fondo_inicial, a.ventas_efectivo, a.retiros_boveda, a.pagos_ventas, a.diferencia,
       a.ventas_efectivo + a.diferencia as efectivo_cierre_semanal, a.tarjeta_real, a.rappi_real,
       t.abierto_en::text || ' → ' || coalesce(t.cerrado_en::text, 'ABIERTO') as nota
  from turnos t cross join s left join arqueos a on a.turno_id = t.id
 where t.sucursal_id = s.id and t.fecha between '2026-11-28' and '2026-11-30'

union all
-- 2) Movimientos de efectivo ligados a esos turnos o registrados esos días
select '2 movimiento', (m.creado_en at time zone 'America/Mexico_City')::date, coalesce(t.tipo::text, 'sin turno'), m.tipo::text,
       m.creado_en, m.estado = 'rechazado', m.monto, null, null, null, null, null, null, null, null,
       m.estado::text || ' · ' || coalesce(m.nota, '')
  from movimientos m cross join s left join turnos t on t.id = m.turno_id
 where m.sucursal_id = s.id and m.tipo in ('retiro_boveda', 'apertura')
   and m.creado_en >= '2026-11-28 06:00+00' and m.creado_en < '2026-12-01 10:00+00'

union all
-- 3) Venta de Dodo IS por día
select '3 dodo is', v.fecha, null, null, null, null, v.total, null, v.efectivo, null, null, null, null, v.tarjeta, null,
       v.pedidos || ' pedidos'
  from ventas_dia v cross join s
 where v.sucursal_id = s.id and v.fecha between '2026-11-28' and '2026-11-30'

order by 2, 1, 5;
