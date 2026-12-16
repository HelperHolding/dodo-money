-- Al ligar una factura con sus órdenes, la factura que está en Oficina toma la sucursal de ellas.
-- Solo si todas sus órdenes son de la misma sucursal y la razón social de la factura la admite (0068).
-- Nunca cambia una sucursal ya elegida. Va en la tabla, no en ligar_factura_ordenes, para cubrir también la sustitución de CFDI.
begin;
set local lock_timeout='5s';

create function public.factura_toma_sucursal_orden() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.facturas f set sucursal_id=x.sucursal
 from (select fo.factura_id,(array_agg(o.sucursal_id))[1] sucursal
       from public.factura_ordenes fo join public.ordenes_compra o on o.id=fo.orden_id
       where fo.factura_id in (select n.factura_id from nuevas n)
       group by fo.factura_id
       having count(distinct o.sucursal_id)=1 and count(*)=count(o.sucursal_id)) x
 where f.id=x.factura_id and f.sucursal_id is null and f.estado<>'cancelada'
  and public.razon_admite_sucursal(f.rfc_receptor,x.sucursal);
 return null;
end $$;
revoke all on function public.factura_toma_sucursal_orden() from public,anon,authenticated;
create trigger factura_toma_sucursal after insert on public.factura_ordenes
 referencing new table as nuevas for each statement execute function public.factura_toma_sucursal_orden();

-- CEGONZZ G131816 (1 dic 2026, $8,092.00): quedó en Oficina y su orden OC-0158 es de Zapopan-1 La Calma.
update public.facturas f set sucursal_id=o.sucursal_id
from public.factura_ordenes fo join public.ordenes_compra o on o.id=fo.orden_id
where f.id='63deafeb-3c9c-4254-8d34-48a7a6a4bca5' and fo.factura_id=f.id and o.folio='OC-0158'
 and f.sucursal_id is null and f.estado<>'cancelada' and o.sucursal_id is not null;
commit;
