-- Ejecutar completo después de 20261223180000_resumen_diario.sql. PRUEBAS OK revierte los datos mediante un ERROR intencional.
-- Usa una fecha lejana (2099) para no tocar los envíos de hoy.
do $$
declare a uuid;otro uuid;ext uuid;d uuid;e uuid;j jsonb;n integer;ok boolean;f date:='2099-01-05';
begin
 select p.id into a from public.perfiles p join auth.users u on u.id=p.id where p.activo and not p.debe_cambiar_contrasena and p.rol::text='admin' and u.email is not null order by p.id limit 1;
 select p.id into otro from public.perfiles p where p.activo and p.rol::text not in ('admin','corporativo') order by p.id limit 1;
 if a is null then raise exception 'FALTAN DATOS: un admin activo.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);

 perform public.guardar_resumen_diario(a,null,true,true,null);
 select id into d from public.resumen_diario_destinatarios where perfil_id=a and activo and gerente;
 if d is null then raise exception 'FALLÓ: no se activó al admin';end if;
 update public.resumen_diario_destinatarios set silenciado=false where id=d;
 if otro is not null then
  ok:=false;begin perform public.guardar_resumen_diario(otro,null,true,true,null);exception when others then ok:=sqlerrm like 'La vista de gerente%';end;
  if not ok then raise exception 'FALLÓ: vista de gerente a quien no puede ver todo';end if;
 end if;
 insert into public.apertura_responsables(nombre,externo) values('PRUEBA RESUMEN '||gen_random_uuid(),true) returning id into ext;
 ok:=false;begin perform public.guardar_resumen_diario(null,ext,true,false,null);exception when others then ok:=sqlerrm like 'Escribe el correo%';end;
 if not ok then raise exception 'FALLÓ: externo activo sin correo';end if;
 perform public.guardar_resumen_diario(null,ext,true,false,'prueba@example.com');

 j:=public.resumen_diario_datos(f);
 if not exists(select 1 from jsonb_array_elements(j->'personas') x where (x->>'id')::uuid=d and (x->>'gerente')::boolean and x->>'para' like '%@%') then raise exception 'FALLÓ: falta el admin en los datos';end if;
 if not exists(select 1 from jsonb_array_elements(j->'personas') x where x->>'para'='prueba@example.com' and (x->>'externo')::boolean) then raise exception 'FALLÓ: falta el externo en los datos';end if;
 if jsonb_array_length(j->'proyectos')<>(select count(*) from public.apertura_proyectos) then raise exception 'FALLÓ: proyectos';end if;

 select envio_id into e from public.resumen_diario_tomar(f,jsonb_build_array(jsonb_build_object('id',d,'para','x@example.com','vacio',false)));
 if e is null then raise exception 'FALLÓ: no se apartó el envío';end if;
 select count(*) into n from public.resumen_diario_tomar(f,jsonb_build_array(jsonb_build_object('id',d,'para','x@example.com','vacio',false)));
 if n<>0 then raise exception 'FALLÓ: el mismo correo se apartó dos veces';end if;
 perform public.resumen_diario_resultado(e,false,'rechazado');
 select count(*) into n from public.resumen_diario_tomar(f,jsonb_build_array(jsonb_build_object('id',d,'para','x@example.com','vacio',false)));
 if n<>1 then raise exception 'FALLÓ: lo rechazado no se reintenta';end if;
 perform public.resumen_diario_resultado(e,true,null);
 if (select estado from public.resumen_diario_envios where id=e)<>'enviado' then raise exception 'FALLÓ: resultado';end if;

 perform public.silenciar_resumen_diario(true);
 if exists(select 1 from jsonb_array_elements(public.resumen_diario_datos(f)->'personas') x where (x->>'id')::uuid=d) then raise exception 'FALLÓ: sigue saliendo a quien lo apagó';end if;
 if jsonb_array_length(public.resumen_diario_datos(f,a,null)->'personas')<>1 then raise exception 'FALLÓ: vista previa';end if;

 if has_function_privilege('authenticated','public.resumen_diario_datos(date,uuid,uuid)','execute') or has_function_privilege('anon','public.resumen_diario_datos(date,uuid,uuid)','execute')
  or has_function_privilege('authenticated','public.resumen_diario_tomar(date,jsonb)','execute') or not has_function_privilege('service_role','public.resumen_diario_datos(date,uuid,uuid)','execute') then raise exception 'FALLÓ: permisos';end if;
 if has_table_privilege('authenticated','public.resumen_diario_destinatarios','update') or has_table_privilege('anon','public.resumen_diario_destinatarios','select') then raise exception 'FALLÓ: permisos de tabla';end if;
 raise exception 'PRUEBAS OK — resumen diario por correo';
end $$;
