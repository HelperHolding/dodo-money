-- Prueba de 20261211120000_pagos_razon_social con datos reales. Todo se revierte: termina en «PRUEBAS OK».
do $$
declare a uuid; f1 uuid; f2 uuid; p uuid; mezclados int; sin_cuenta text;
begin
 select id into a from public.perfiles where activo and rol='admin' order by nombre limit 1;
 if a is null then raise exception 'FALTAN DATOS: un admin activo.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);

 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='razones_sociales' and column_name='cuenta_terminacion') then raise exception 'FALLÓ: falta razones_sociales.cuenta_terminacion';end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='pagos' and column_name='rfc_pagador') then raise exception 'FALLÓ: falta pagos.rfc_pagador';end if;
 if has_function_privilege('authenticated','public.registrar_pago_simple_base(jsonb)','execute') then raise exception 'FALLÓ: la versión base sigue abierta a authenticated';end if;
 if has_function_privilege('authenticated','public.registrar_pago(uuid,date,numeric,text,text,text,text,jsonb,text)','execute')
  or has_function_privilege('authenticated','public.registrar_pago_con_origen(jsonb)','execute')
  or has_function_privilege('authenticated','public.registrar_pago_boveda_acumulado(jsonb)','execute')
  or has_function_privilege('authenticated','public.registrar_pago_ventas(jsonb)','execute') then raise exception 'FALLÓ: una función interna de pagos sigue abierta a authenticated';end if;

 -- Dos facturas abiertas de razones sociales distintas: el pago mixto se rechaza antes de crear nada.
 select f.id,f.proveedor_id into f1,p from public.facturas_saldo f where f.saldo>0 and f.tipo='ingreso' order by f.vence_el limit 1;
 select f.id into f2 from public.facturas_saldo f where f.saldo>0 and f.tipo='ingreso' and f.rfc_receptor<>(select rfc_receptor from public.facturas where id=f1) limit 1;
 if f1 is not null and f2 is not null then
  begin
   perform public.registrar_pago_simple(jsonb_build_object('historico','false','origen','transferencia','solicitud',gen_random_uuid(),'proveedor',p,
    'fecha',public.hoy_mx(),'monto',2,'referencia','PRUEBA','comprobante','pagos/prueba.pdf',
    'aplicaciones',jsonb_build_array(jsonb_build_object('factura_id',f1,'monto',1),jsonb_build_object('factura_id',f2,'monto',1))));
   raise exception 'FALLÓ: se aceptó un pago con dos razones sociales';
  exception when others then
   if sqlerrm not like 'Un pago solo puede llevar facturas de una misma razón social%' then raise exception 'FALLÓ: mensaje inesperado en pago mixto: %',sqlerrm;end if;
  end;
 end if;

 -- Sin cuenta capturada (recién migrado) la transferencia se rechaza con el nombre de la razón social.
 select r.razon_social into sin_cuenta from public.razones_sociales r join public.facturas f on f.rfc_receptor=r.rfc where f.id=f1 and r.cuenta_terminacion is null;
 if sin_cuenta is not null then
  begin
   perform public.registrar_pago_simple(jsonb_build_object('historico','false','origen','transferencia','solicitud',gen_random_uuid(),'proveedor',p,
    'fecha',public.hoy_mx(),'monto',1,'referencia','PRUEBA','comprobante','pagos/prueba.pdf','aplicaciones',jsonb_build_array(jsonb_build_object('factura_id',f1,'monto',1))));
   raise exception 'FALLÓ: se aceptó una transferencia sin cuenta configurada';
  exception when others then
   if sqlerrm not like 'Configura la cuenta de %' then raise exception 'FALLÓ: mensaje inesperado sin cuenta: %',sqlerrm;end if;
  end;
 end if;

 select count(*) into mezclados from public.pagos where rfc_pagador is null and anulado_en is null;
 raise exception 'PRUEBAS OK — pago mixto rechazado · sin cuenta se rechaza · % pagos activos sin razón social (mezclados o sin facturas) para revisar',mezclados;
end $$;
