-- Ejecutar completo después de 20261223200000_proyectos_internos.sql. PRUEBAS OK revierte los datos mediante un ERROR intencional.
do $$
declare a uuid;otro uuid;ap uuid;k uuid;n bigint;m bigint;ok boolean;d jsonb;v record;
begin
 select id into a from public.perfiles where activo and not debe_cambiar_contrasena and rol::text='admin' order by nombre limit 1;
 select id into otro from public.perfiles where activo and not debe_cambiar_contrasena and rol::text not in ('admin','corporativo') order by nombre limit 1;
 select id into ap from public.apertura_proyectos order by objetivo_desde limit 1;
 if a is null or otro is null or ap is null then raise exception 'FALTAN DATOS: un admin, otra persona activa y una apertura.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 k:=public.guardar_proyecto_interno(null,null,'Prueba proyecto interno','Se revierte',a,array[ap]);
 d:=jsonb_build_object('titulo','Prueba de proyecto','asignado_a',otro,'vence',public.hoy_mx()-1,'repite','semanal');
 n:=public.crear_tarea(d||jsonb_build_object('proyecto_interno_id',k,'depende_apertura_id',ap));
 select * into v from public.tareas_visibles(null,null,k);
 if v.numero is distinct from n or v.proyecto_interno<>'Prueba proyecto interno' or v.depende_apertura is null or v.depende_apertura_fecha is null then raise exception 'FALLÓ: la tarea no quedó en el proyecto';end if;
 select * into v from public.proyectos_internos_visibles(k);
 if v.total<>1 or v.vencidas<>1 or jsonb_array_length(v.aperturas)<>1 then raise exception 'FALLÓ: conteos del proyecto';end if;
 -- Editar sin mandar el proyecto no lo quita.
 perform public.actualizar_tarea(n,1,d);
 if (select proyecto_interno_id from public.tareas where numero=n) is distinct from k then raise exception 'FALLÓ: editar sacó la tarea del proyecto';end if;
 -- El correo diario dice el proyecto.
 if public.resumen_diario_datos(public.hoy_mx(),otro)::text not like '%Prueba proyecto interno%' then raise exception 'FALLÓ: el correo diario no trae el proyecto';end if;
 ok:=false;begin perform public.archivar_proyecto_interno(k,1,true);exception when others then ok:=sqlerrm like 'Cierra o saca%';end;
 if not ok then raise exception 'FALLÓ: archivó con tareas abiertas';end if;
 -- Al cerrarla, la siguiente sigue en el proyecto.
 perform public.mover_tarea(n,2,'en_revision','');m:=public.mover_tarea(n,3,'hecho','');
 if m is null or (select proyecto_interno_id from public.tareas where numero=m) is distinct from k then raise exception 'FALLÓ: la siguiente salió del proyecto';end if;
 -- Quien tiene la tarea ve el proyecto, pero no lo edita.
 perform set_config('request.jwt.claims',json_build_object('sub',otro,'role','authenticated')::text,true);
 if not exists(select 1 from public.proyectos_internos_visibles(k)) then raise exception 'FALLÓ: la persona asignada no ve el proyecto';end if;
 ok:=false;begin perform public.guardar_proyecto_interno(k,1,'Otro',null,otro,null);exception when others then ok:=sqlerrm like 'Solo un administrador%';end;
 if not ok then raise exception 'FALLÓ: alguien que no es admin editó el proyecto';end if;
 if has_table_privilege('authenticated','public.proyectos_internos','select') or has_table_privilege('anon','public.proyectos_internos','select')
   or has_function_privilege('anon','public.proyectos_internos_visibles(uuid)','execute') or has_function_privilege('authenticated','public.resumen_diario_datos(date,uuid,uuid)','execute')
   or not has_function_privilege('authenticated','public.tareas_visibles(bigint,uuid,uuid)','execute') then raise exception 'FALLÓ: permisos';end if;
 raise exception 'PRUEBAS OK — proyectos internos';
end $$;
