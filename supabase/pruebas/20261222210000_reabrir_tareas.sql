-- Ejecutar completo después de 20261222210000_reabrir_tareas.sql. PRUEBAS OK revierte los datos mediante un ERROR intencional.
-- Consume un número de tarea (la secuencia no es transaccional): deja un hueco inofensivo.
do $$
declare a uuid;n bigint;ok boolean;t public.tareas;
begin
 select id into a from public.perfiles where activo and not debe_cambiar_contrasena and rol::text='admin' order by nombre limit 1;
 if a is null then raise exception 'FALTAN DATOS: un admin activo.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 n:=public.crear_tarea(jsonb_build_object('titulo','Prueba de reabrir','asignado_a',a));
 perform public.mover_tarea(n,1,'cancelada','Cancelada por error');
 ok:=false;begin perform public.mover_tarea(n,2,'en_curso','');exception when others then ok:=sqlerrm like 'No puedes hacer%';end;
 if not ok then raise exception 'FALLÓ: una cancelada pasó directo a En curso';end if;
 perform public.mover_tarea(n,2,'por_hacer','');
 select * into t from public.tareas where numero=n;
 if t.estado::text<>'por_hacer' or t.cerrada_en is not null or t.motivo_cierre is not null then raise exception 'FALLÓ: no se reabrió bien';end if;
 if not exists(select 1 from public.hilo_tarea(n) h where h.tipo='comentario' and h.texto='Cancelada por error') then raise exception 'FALLÓ: se perdió el motivo';end if;
 perform public.mover_tarea(n,3,'en_revision','');
 perform public.mover_tarea(n,4,'hecho','');
 ok:=false;begin perform public.mover_tarea(n,5,'por_hacer','');exception when others then ok:=sqlerrm like 'No puedes hacer%';end;
 if not ok then raise exception 'FALLÓ: se reabrió una tarea hecha';end if;
 if (select count(*) from pg_proc where proname='mover_tarea' and pronamespace='public'::regnamespace)<>1 then raise exception 'FALLÓ: hay más de una mover_tarea';end if;
 if has_function_privilege('anon','public.mover_tarea(bigint,integer,text,text,boolean)','execute') then raise exception 'FALLÓ: anon puede mover tareas';end if;
 if not has_function_privilege('authenticated','public.mover_tarea(bigint,integer,text,text,boolean)','execute') then raise exception 'FALLÓ: los usuarios no pueden mover tareas';end if;
 raise exception 'PRUEBAS OK — cancelar, reabrir y seguimiento';
end $$;
