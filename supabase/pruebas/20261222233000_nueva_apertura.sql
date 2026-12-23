-- Ejecutar completo después de 20261222233000_nueva_apertura.sql. PRUEBAS OK revierte los datos mediante un ERROR intencional.
do $$
declare a uuid;s uuid;p uuid;n integer;ok boolean;
begin
 select id into a from public.perfiles where activo and not debe_cambiar_contrasena and rol::text='admin' order by id limit 1;
 select x.id into s from public.sucursales x where not exists(select 1 from public.apertura_proyectos y where y.sucursal_id=x.id) order by x.nombre limit 1;
 if a is null or s is null then raise exception 'FALTAN DATOS: un admin y una sucursal sin apertura.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 p:=public.crear_apertura_proyecto(s,'Prueba','2027-02-01','2027-02-05',null,true);
 select count(*) into n from public.apertura_items where proyecto_id=p;
 if n<100 then raise exception 'FALLÓ: la lista base trajo % registros',n;end if;
 if exists(select 1 from public.apertura_items where proyecto_id=p and (tipo not in ('actividad','tecnico') or estado<>'pendiente' or inicio is not null or fin is not null
  or responsable is not null or responsable_id is not null or precio is not null or evidencia is not null or notas is not null)) then raise exception 'FALLÓ: copió datos de la otra apertura';end if;
 if (select count(*) from public.apertura_historial h join public.apertura_items i on i.id=h.item_id where i.proyecto_id=p)<>n
  or (select count(*) from public.apertura_proyecto_historial where proyecto_id=p and usuario_id=a)<>1 then raise exception 'FALLÓ: historial';end if;
 ok:=false;begin perform public.crear_apertura_proyecto(s,'Prueba','2027-02-01','2027-02-05',null,false);exception when others then ok:=sqlerrm like 'Esa sucursal ya tiene%';end;
 if not ok then raise exception 'FALLÓ: permitió dos proyectos';end if;
 if has_function_privilege('anon','public.crear_apertura_proyecto(uuid,text,date,date,numeric,boolean)','execute') then raise exception 'FALLÓ: anon puede crear';end if;
 if not has_function_privilege('authenticated','public.crear_apertura_proyecto(uuid,text,date,date,numeric,boolean)','execute') then raise exception 'FALLÓ: los usuarios no pueden crear';end if;
 raise exception 'PRUEBAS OK — nueva apertura con % registros de lista base',n;
end $$;
