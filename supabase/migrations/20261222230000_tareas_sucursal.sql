-- HD-25: un administrador puede cambiar la sucursal de una tarea ya creada, y se dan de alta Rubén Darío y Oblatos.
-- Parte de 20261102120000_tareas.sql (hilo_tarea) y 20261102220000_tareas_recurrentes.sql (historial y actualizar_tarea).
-- create or replace conserva los permisos. Se puede volver a ejecutar.
begin;
set local lock_timeout='5s';
-- Con los fondos predeterminados; sin medidas ni Dodo IS, que se ponen al abrir.
insert into public.sucursales(id,nombre)
 select gen_random_uuid(),v.nombre from (values('Guadalajara-4 Rubén Darío'),('Guadalajara-5 Oblatos')) v(nombre)
 where not exists(select 1 from public.sucursales s where s.nombre=v.nombre);

-- El seguimiento también anota el cambio de sucursal.
create or replace function public.registrar_historial_tarea() returns trigger
language plpgsql security definer set search_path='' as $$
declare c text;a text;d text;
begin
 if tg_op='INSERT' then
  insert into public.tarea_historial(tarea_id,usuario_id,campo,antes,despues) values(new.id,auth.uid(),'creada',null,new.estado::text);
  return new;
 end if;
 foreach c in array array['estado','prioridad','vence','asignado_a','titulo','descripcion','repite','sucursal_id'] loop
  a:=to_jsonb(old)->>c;d:=to_jsonb(new)->>c;
  if a is distinct from d then insert into public.tarea_historial(tarea_id,usuario_id,campo,antes,despues) values(new.id,auth.uid(),c,a,d);end if;
 end loop;
 return new;
end $$;

create or replace function public.hilo_tarea(p_numero bigint)
returns table(tipo text,autor text,texto text,campo text,antes text,despues text,fecha timestamptz)
language sql stable security definer set search_path='' as $$
 with t as (select x.id from public.tareas x where x.numero=p_numero and public.puede_ver_tarea(x.asignado_a,x.creado_por,x.sucursal_id))
 select u.tipo,u.autor,u.texto,u.campo,u.antes,u.despues,u.fecha from (
  select 'comentario'::text tipo,p.nombre autor,c.texto,null::text campo,null::text antes,null::text despues,c.fecha,c.id
  from public.tarea_comentarios c join t on t.id=c.tarea_id join public.perfiles p on p.id=c.autor_id
  union all
  select 'cambio',p.nombre,null,h.campo,
   case when h.campo='asignado_a' then (select y.nombre from public.perfiles y where y.id=h.antes::uuid)
    when h.campo='sucursal_id' then (select s.nombre from public.sucursales s where s.id=h.antes::uuid) else h.antes end,
   case when h.campo='asignado_a' then (select y.nombre from public.perfiles y where y.id=h.despues::uuid)
    when h.campo='sucursal_id' then (select s.nombre from public.sucursales s where s.id=h.despues::uuid) else h.despues end,h.fecha,h.id
  from public.tarea_historial h join t on t.id=h.tarea_id left join public.perfiles p on p.id=h.usuario_id
 ) u order by u.fecha,u.tipo,u.id
$$;

-- Reemplaza titulo, descripcion, prioridad, vence, asignado_a y repite (los ausentes se borran). sucursal_id es opcional.
create or replace function public.actualizar_tarea(p_numero bigint,p_revision integer,p_datos jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare t public.tareas;msg text;rep text:=nullif(p_datos->>'repite','');suc uuid;
begin
 t:=public.tarea_para_escribir(p_numero,p_revision);
 if p_revision is null then raise exception 'La tarea cambió mientras la veías. Recarga e intenta de nuevo.';end if;
 if not public.administra_tarea(t) then raise exception 'Solo quien creó la tarea, su gerente o un admin pueden editarla.';end if;
 if t.estado::text in ('hecho','cancelada') then raise exception 'La tarea ya está cerrada.';end if;
 msg:=public.error_datos_tarea(p_datos,array['titulo','descripcion','prioridad','vence','asignado_a','repite','sucursal_id']);
 if msg is not null then raise exception '%',msg;end if;
 if rep is not null and t.origen<>'manual' then raise exception 'Las tareas automáticas no se repiten.';end if;
 -- Sin la clave sucursal_id la tarea se queda donde está; vacía es «Oficina / Extra». El documento ligado no se mueve.
 suc:=case when p_datos ? 'sucursal_id' then nullif(p_datos->>'sucursal_id','')::uuid else t.sucursal_id end;
 if suc is distinct from t.sucursal_id then
  if public.mi_rol()::text<>'admin' then raise exception 'Solo un administrador puede cambiar la sucursal de una tarea.';end if;
  if suc is not null and not exists(select 1 from public.sucursales x where x.id=suc) then raise exception 'Sucursal inválida.';end if;
 end if;
 if ((p_datos->>'asignado_a')::uuid<>t.asignado_a or suc is distinct from t.sucursal_id)
   and not exists(select 1 from public.personas_asignables(suc) x where x.id=(p_datos->>'asignado_a')::uuid) then
  raise exception 'Esa persona no puede recibir tareas de esa sucursal. Elige a otra.';
 end if;
 update public.tareas set titulo=trim(p_datos->>'titulo'),descripcion=nullif(trim(coalesce(p_datos->>'descripcion','')),''),
  prioridad=coalesce(nullif(p_datos->>'prioridad',''),'media')::public.prioridad_tarea,vence=nullif(p_datos->>'vence','')::date,
  asignado_a=(p_datos->>'asignado_a')::uuid,sucursal_id=suc,repite=rep,repite_dia=case when rep='mensual' then extract(day from (p_datos->>'vence')::date)::smallint end,
  revision=revision+1,actualizada_en=now()
 where id=t.id;
end $$;
commit;
