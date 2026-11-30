-- Después de 20261130120000_aperturas_visitas.sql. PRUEBAS OK revierte todo: no deja horas, visitas ni tokens.
do $$
declare a uuid;p uuid;r uuid;i uuid;v uuid;t text;d jsonb;rev integer;
begin
 select id into a from public.perfiles where activo and not debe_cambiar_contrasena and rol::text='admin' order by id limit 1;
 select proyecto_id into p from public.apertura_items order by proyecto_id,clave limit 1;
 if a is null or p is null then raise exception 'FALTAN DATOS: admin activo y una apertura con registros.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 r:=public.guardar_responsable_apertura(null,'Prueba visitas '||left(gen_random_uuid()::text,8),null,true,true);
 i:=public.crear_apertura_item_completo(p,'actividad','P1',null,'Registro con hora',null,r,current_date,current_date,'12:30','14:00');
 if (select hora_fin from public.apertura_items where id=i)<>'14:00'::time then raise exception 'FALLÓ: alta con hora';end if;
 select revision into rev from public.apertura_items where id=i;
 begin perform public.actualizar_apertura_item(i,rev,'{"hora_inicio":"15:00","hora_fin":"14:00"}'::jsonb);raise exception 'FALLÓ: aceptó fin antes de inicio';
 exception when others then if sqlerrm not like '%después de la de inicio%' then raise;end if;end;
 v:=public.guardar_visita_apertura(null,p,r,1::smallint,'12:30','14:00',null,null,true);
 begin perform public.guardar_visita_apertura(null,p,r,1::smallint,'13:00','15:00',null,null,true);raise exception 'FALLÓ: aceptó visita encimada';
 exception when others then if sqlerrm not like '%Ya existe una visita%' then raise;end if;end;
 t:=public.enlace_calendario_responsable(r);
 if t !~ '^[0-9a-f]{64}$' then raise exception 'FALLÓ: token';end if;
 d:=public.calendario_ics_datos(t);
 if jsonb_array_length(d->'visitas')<>1 or jsonb_array_length(d->'items')<>1 or d::text like '%precio%' then raise exception 'FALLÓ: datos del calendario %',d;end if;
 if public.enlace_calendario_responsable(r,true)=t then raise exception 'FALLÓ: regenerar';end if;
 perform public.borrar_visita_apertura(v);
 if has_function_privilege('anon','public.calendario_ics_datos(text)','execute') then raise exception 'FALLÓ: anon puede ejecutar calendario_ics_datos';end if;
 if has_function_privilege('authenticated','public.calendario_ics_datos(text)','execute') then raise exception 'FALLÓ: authenticated puede ejecutar calendario_ics_datos';end if;
 if has_table_privilege('authenticated','public.apertura_calendario_tokens','select') then raise exception 'FALLÓ: authenticated lee apertura_calendario_tokens';end if;
 if has_table_privilege('anon','public.apertura_calendario_tokens','select') then raise exception 'FALLÓ: anon lee apertura_calendario_tokens';end if;
 if has_table_privilege('anon','public.apertura_visitas','select') then raise exception 'FALLÓ: anon lee apertura_visitas';end if;
 raise exception 'PRUEBAS OK — horas en alta y edición · visita con validación de encime · enlace regenerable · datos .ics sin dinero';
end $$;
