-- Ejecutar completo después de 20261223130000_complemento_en_factura.sql. PRUEBAS OK revierte los datos mediante un ERROR intencional.
do $$
declare a uuid;f record;c uuid;u text:=upper(gen_random_uuid()::text);antes numeric;ok boolean;d jsonb;
begin
 select id into a from public.perfiles where activo and not debe_cambiar_contrasena and rol::text='admin' order by id limit 1;
 select x.uuid,x.id,x.rfc_receptor,x.rfc_emisor into f from public.facturas x join public.razones_sociales r on r.rfc=x.rfc_receptor and r.activa
  where x.metodo_pago='PPD' and x.uuid is not null and x.tipo::text='ingreso' and x.estado::text<>'cancelada' order by x.id limit 1;
 if a is null or f.uuid is null then raise exception 'FALTAN DATOS: un admin y una factura PPD vigente.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 antes:=public.cubierto_por_complementos(f.id);
 d:=jsonb_build_object('uuid',u,'fecha','2026-12-11','rfc_emisor',f.rfc_emisor,'nombre_emisor','Prueba','rfc_receptor',f.rfc_receptor,'monto',10,
  'documentos',jsonb_build_array(jsonb_build_object('uuid',f.uuid,'monto_pagado',10,'parcialidad',1,'saldo_insoluto',5,'fecha_pago','2026-12-11','forma_pago','03')));
 ok:=false;begin perform public.registrar_complemento(d||jsonb_build_object('pdf_ruta','otra/ruta.pdf'),'complementos/x.xml');exception when others then ok:=sqlerrm like 'El PDF no corresponde%';end;
 if not ok then raise exception 'FALLÓ: aceptó un PDF ajeno';end if;
 c:=public.registrar_complemento(d,'complementos/'||u||'.xml');
 if public.cubierto_por_complementos(f.id)<>antes+10 then raise exception 'FALLÓ: la factura no quedó amparada';end if;
 if not exists(select 1 from public.complemento_facturas where complemento_id=c and saldo_insoluto=5 and fecha_pago='2026-12-11' and forma_pago='03') then raise exception 'FALLÓ: datos del pago';end if;
 perform public.adjuntar_pdf_complemento(c,'complementos/'||u||'/prueba.pdf');
 if (select pdf_por from public.complementos_pago where id=c) is distinct from a then raise exception 'FALLÓ: PDF';end if;
 ok:=false;begin perform public.registrar_complemento(d,'complementos/'||u||'.xml');exception when others then ok:=sqlerrm like 'Este complemento ya se registró%';end;
 if not ok then raise exception 'FALLÓ: complemento repetido';end if;
 if (select count(*) from pg_proc where proname='registrar_complemento' and pronamespace='public'::regnamespace)<>1 then raise exception 'FALLÓ: función duplicada';end if;
 if has_function_privilege('anon','public.registrar_complemento(jsonb,text)','execute') or has_function_privilege('anon','public.adjuntar_pdf_complemento(uuid,text)','execute') then raise exception 'FALLÓ: anon puede subir';end if;
 if not has_table_privilege('authenticated','public.complemento_facturas','select') or has_table_privilege('anon','public.complemento_facturas','insert') and not (select relrowsecurity from pg_class where oid='public.complemento_facturas'::regclass) then raise exception 'FALLÓ: permisos de lectura';end if;
 raise exception 'PRUEBAS OK — complemento de pago en la factura';
end $$;
