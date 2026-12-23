-- Ejecutar completo después de 20261222230000_tareas_sucursal.sql. PRUEBAS OK revierte los datos mediante un ERROR intencional.
do $$
declare a uuid;s uuid;n bigint;ok boolean;d jsonb;ajena uuid;
begin
 if (select count(*) from public.sucursales where nombre in ('Guadalajara-4 Rubén Darío','Guadalajara-5 Oblatos'))<>2 then raise exception 'FALLÓ: faltan sucursales';end if;
 select id into a from public.perfiles where activo and not debe_cambiar_contrasena and rol::text='admin' order by nombre limit 1;
 select id into s from public.sucursales where nombre='Guadalajara-5 Oblatos';
 select id into ajena from public.perfiles where activo and rol::text not in ('admin','corporativo') and sucursal_id is distinct from s limit 1;
 if a is null or ajena is null then raise exception 'FALTAN DATOS: un admin y una persona de otra sucursal.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 n:=public.crear_tarea(jsonb_build_object('titulo','Prueba de sucursal','asignado_a',a));
 d:=jsonb_build_object('titulo','Prueba de sucursal','asignado_a',a);
 perform public.actualizar_tarea(n,1,d||jsonb_build_object('sucursal_id',s));
 if (select sucursal_id from public.tareas where numero=n) is distinct from s then raise exception 'FALLÓ: no cambió la sucursal';end if;
 if not exists(select 1 from public.hilo_tarea(n) h where h.campo='sucursal_id' and h.antes is null and h.despues='Guadalajara-5 Oblatos') then raise exception 'FALLÓ: seguimiento';end if;
 perform public.actualizar_tarea(n,2,d);
 if (select sucursal_id from public.tareas where numero=n) is distinct from s then raise exception 'FALLÓ: editar sin sucursal la movió';end if;
 ok:=false;begin perform public.actualizar_tarea(n,3,d||jsonb_build_object('asignado_a',ajena));exception when others then ok:=sqlerrm like 'Esa persona no puede recibir%';end;
 if not ok then raise exception 'FALLÓ: aceptó a alguien de otra sucursal';end if;
 perform public.actualizar_tarea(n,3,d||jsonb_build_object('sucursal_id',''));
 if (select sucursal_id from public.tareas where numero=n) is not null then raise exception 'FALLÓ: no regresó a Oficina';end if;
 if (select count(*) from pg_proc where proname in ('actualizar_tarea','hilo_tarea','registrar_historial_tarea') and pronamespace='public'::regnamespace)<>3 then raise exception 'FALLÓ: función duplicada';end if;
 if has_function_privilege('anon','public.actualizar_tarea(bigint,integer,jsonb)','execute') then raise exception 'FALLÓ: anon puede editar';end if;
 if not has_function_privilege('authenticated','public.actualizar_tarea(bigint,integer,jsonb)','execute') then raise exception 'FALLÓ: los usuarios no pueden editar';end if;
 raise exception 'PRUEBAS OK — sucursal de tareas y altas';
end $$;
