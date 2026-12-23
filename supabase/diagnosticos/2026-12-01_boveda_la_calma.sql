-- Diagnóstico (solo lectura): bóveda de Zapopan-1 La Calma desde la salida del 24/11.
-- Correr completo en el SQL Editor de Supabase. No modifica nada.

with s as (select id from sucursales where nombre ilike 'Zapopan-1%' limit 1),
     b as (select c.id from cajas c, s where c.sucursal_id = s.id and c.tipo = 'boveda')

select '0 saldo app' as revisar, now() as cuando, 'bóveda' as tipo, '' as estado,
       (select saldo from saldos_cajas sc, s where sc.sucursal_id = s.id and sc.tipo = 'boveda') as monto, '' as nota

union all
select '1 movimiento', m.creado_en, m.tipo::text, m.estado::text,
       case when m.caja_destino_id = b.id then m.monto else -m.monto end, coalesce(m.folio, '') || ' ' || coalesce(m.nota, '')
  from movimientos m, s, b
 where m.sucursal_id = s.id and (m.caja_destino_id = b.id or m.caja_origen_id = b.id)
   and m.tipo <> 'cambio_morralla' and m.creado_en >= '2026-11-24 20:00+00'

union all
select '2 gasto bóveda', g.creado_en, g.concepto, case when g.anulado_en is not null then 'anulado' when g.informativo then 'informativo' else '' end,
       -g.monto, coalesce(g.proveedor, '')
  from gastos_caja_chica g, s
 where g.sucursal_id = s.id and g.origen = 'boveda' and g.creado_en >= '2026-11-24 20:00+00'

union all
select '3 pago bóveda', e.creado_en, e.tipo, '', -e.importe, e.fecha_operativa::text
  from pagos_boveda_eventos e, s
 where e.sucursal_id = s.id and e.creado_en >= '2026-11-24 20:00+00'

union all
select '4 ajuste', a.creado_en, 'ajuste', '', -a.importe, left(a.motivo, 120)
  from ajustes_boveda a, s
 where a.sucursal_id = s.id and a.creado_en >= '2026-11-24 20:00+00'

union all
select '5 cierre del día', c.cerrado_en, c.fecha::text, '', c.boveda_contado, 'esperado ' || c.boveda_esperado
  from cierres_dia c, s
 where c.sucursal_id = s.id and c.fecha >= '2026-11-24'

order by 1, 2;
