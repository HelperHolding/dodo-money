-- Ensayo reversible de facturas en moneda extranjera con datos reales: PRUEBAS OK revierte todo el bloque.
do $$
declare a uuid; r public.razones_sociales; p public.proveedores; f uuid; m uuid; v record; base jsonb;
begin
 select id into a from public.perfiles where activo and rol='admin' order by nombre limit 1;
 select * into r from public.razones_sociales where activa order by principal desc, rfc limit 1;
 select * into p from public.proveedores where rfc is not null order by razon_social limit 1;
 if a is null or r.rfc is null or p.id is null then raise exception 'FALTAN DATOS: un admin activo, una razón social activa y un proveedor con RFC.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);

 -- Como la LSM 9122 de LOSEMEX: USD 967.44 con TC 19.915800 = $19,267.34.
 base:=jsonb_build_object('uuid','00000000-0000-4000-8000-0000000d9122','version','4.0','tipo','ingreso','serie','PRUEBA','folio','USD',
  'fecha',public.hoy_mx(),'rfc_emisor',p.rfc,'nombre_emisor',p.razon_social,'regimen_emisor','601','rfc_receptor',r.rfc,
  'metodo_pago','PPD','forma_pago','99','moneda','USD','tipo_cambio',19.9158,'total_moneda',967.44,
  'subtotal',16609.78,'descuento',0,'iva',2657.56,'retenciones',0,'retencion_iva',0,'retencion_isr',0,'total',19267.34,
  'uuids_relacionados','[]'::jsonb,'conceptos',jsonb_build_array(jsonb_build_object('descripcion','MANGUERA GAS (prueba)','cantidad',4,'unidad','H87','valor_unitario',4152.44,'importe',16609.78)));

 -- Sin tipo de cambio, o con un total en pesos que no cuadra, se rechaza.
 begin
  perform public.registrar_factura(base-'tipo_cambio',false,'pruebas/usd.xml',null);
  raise exception 'FALLÓ: se registró una factura en USD sin tipo de cambio';
 exception when others then
  if sqlerrm not like 'La factura está en USD y no trae tipo de cambio%' then raise exception 'FALLÓ: mensaje inesperado sin TC: %',sqlerrm;end if;
 end;
 begin
  perform public.registrar_factura(base||jsonb_build_object('total',967.44),false,'pruebas/usd.xml',null);
  raise exception 'FALLÓ: se registró una factura en USD con el total sin convertir';
 exception when others then
  if sqlerrm not like 'El total en pesos%' then raise exception 'FALLÓ: mensaje inesperado con total sin convertir: %',sqlerrm;end if;
 end;

 f:=public.registrar_factura(base,false,'pruebas/usd.xml',null);
 select moneda,tipo_cambio,total_moneda,total,subtotal,iva,saldo,estado into v from public.facturas_saldo where id=f;
 if v.moneda<>'USD' or v.tipo_cambio<>19.9158 or v.total_moneda<>967.44 then raise exception 'FALLÓ: no guardó moneda, TC y total original: %',row_to_json(v);end if;
 if v.total<>19267.34 or v.subtotal<>16609.78 or v.iva<>2657.56 or v.saldo<>19267.34 or v.estado<>'por_pagar' then raise exception 'FALLÓ: importes o saldo en pesos: %',row_to_json(v);end if;
 if (select sum(importe) from public.factura_conceptos where factura_id=f)<>16609.78 then raise exception 'FALLÓ: conceptos en pesos';end if;

 -- Una factura en pesos queda igual que antes: TC 1 y sin total en otra moneda.
 m:=public.registrar_factura(base-'tipo_cambio'-'total_moneda'||jsonb_build_object('uuid','00000000-0000-4000-8000-0000000d9123','moneda','MXN','total',100,'subtotal',100,'iva',0),false,'pruebas/mxn.xml',null);
 select moneda,tipo_cambio,total_moneda,total into v from public.facturas_saldo where id=m;
 if v.moneda<>'MXN' or v.tipo_cambio<>1 or v.total_moneda is not null or v.total<>100 then raise exception 'FALLÓ: factura en pesos: %',row_to_json(v);end if;

 -- La tabla no acepta otra moneda sin total original ni MXN con TC distinto de 1.
 begin update public.facturas set total_moneda=null where id=f; raise exception 'FALLÓ: USD sin total original';
 exception when check_violation then null; end;
 begin update public.facturas set tipo_cambio=18 where id=m; raise exception 'FALLÓ: MXN con TC 18';
 exception when check_violation then null; end;

 raise exception 'PRUEBAS OK — USD 967.44 × 19.9158 = $19,267.34 con saldo en pesos · sin TC o total sin convertir se rechaza · MXN sin cambios';
end $$;
