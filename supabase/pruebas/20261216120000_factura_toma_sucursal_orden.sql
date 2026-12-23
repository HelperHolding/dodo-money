-- Prueba de 20261216120000_factura_toma_sucursal_orden con datos reales. Todo se revierte: termina en «PRUEBAS OK».
do $$
declare f uuid; o uuid; s uuid; d uuid; g text; pendientes text;
begin
 if not exists(select 1 from pg_trigger where tgrelid='public.factura_ordenes'::regclass and tgname='factura_toma_sucursal' and tgenabled<>'D') then raise exception 'FALLÓ: falta el trigger factura_toma_sucursal';end if;
 if has_function_privilege('authenticated','public.factura_toma_sucursal_orden()','execute') then raise exception 'FALLÓ: la función quedó abierta a authenticated';end if;

 select coalesce(s1.nombre,'Oficina') into g from public.facturas x left join public.sucursales s1 on s1.id=x.sucursal_id where x.id='63deafeb-3c9c-4254-8d34-48a7a6a4bca5';
 if g is distinct from 'Zapopan-1 La Calma' then raise exception 'FALLÓ: G131816 está en %',coalesce(g,'(no existe)');end if;

 -- Una factura real con una sola orden: se suelta, se manda a Oficina y se vuelve a ligar.
 select x.id,oc.id,oc.sucursal_id into f,o,s from public.facturas x
  join public.factura_ordenes fo on fo.factura_id=x.id join public.ordenes_compra oc on oc.id=fo.orden_id
  where x.tipo='ingreso' and x.estado<>'cancelada' and x.sucursal_id=oc.sucursal_id and x.rfc_receptor=oc.rfc_receptor
   and (select count(*) from public.factura_ordenes y where y.factura_id=x.id)=1
   and public.razon_admite_sucursal(x.rfc_receptor,oc.sucursal_id) and public.razon_admite_sucursal(x.rfc_receptor,null)
   and not exists(select 1 from public.factura_recepciones r where r.factura_id=x.id and r.anulada_en is null)
  order by x.creado_en desc limit 1;
 if f is null then raise exception 'FALTAN DATOS: una factura con una sola orden de sucursal.';end if;
 delete from public.factura_ordenes where factura_id=f;
 update public.facturas set sucursal_id=null where id=f;
 insert into public.factura_ordenes(factura_id,orden_id) values(f,o);
 select sucursal_id into d from public.facturas where id=f;
 if d is distinct from s then raise exception 'FALLÓ: al ligar la orden la factura no tomó su sucursal';end if;

 select string_agg(distinct coalesce(x.serie,'')||coalesce(x.folio,'sin folio'),', ') into pendientes
  from public.facturas x join public.factura_ordenes fo on fo.factura_id=x.id join public.ordenes_compra oc on oc.id=fo.orden_id
  where x.sucursal_id is null and oc.sucursal_id is not null and x.estado<>'cancelada';
 raise exception 'PRUEBAS OK — la factura toma la sucursal de su orden · G131816 en La Calma · siguen en Oficina con orden de sucursal: %',coalesce(pendientes,'ninguna');
end $$;
