-- HD-34: quien administra una tarea puede reabrirla si se canceló por error. Vuelve a «Por hacer».
-- El motivo de cancelación se quita de la tarea; ya quedó como comentario en el seguimiento. Una tarea hecha sigue cerrada.
-- Única diferencia con 20261102120000_tareas.sql: el paso cancelada>por_hacer, el motivo y el aviso de duplicada.
-- create or replace conserva los permisos de la función.
begin;
set local lock_timeout='5s';
create or replace function public.mover_tarea(p_numero bigint,p_revision integer,p_estado text,p_comentario text) returns void
language plpgsql security definer set search_path='' as $$
declare t public.tareas;paso text;manda boolean;nota text:=trim(coalesce(p_comentario,''));
begin
 t:=public.tarea_para_escribir(p_numero,p_revision);
 if p_revision is null then raise exception 'La tarea cambió mientras la veías. Recarga e intenta de nuevo.';end if;
 if p_estado is null or p_estado not in ('por_hacer','en_curso','en_revision','hecho','cancelada') then raise exception 'No puedes hacer ese cambio de estado.';end if;
 paso:=t.estado::text||'>'||coalesce(p_estado,'');
 manda:=public.administra_tarea(t);
 if not ((paso in ('por_hacer>en_curso','por_hacer>en_revision','en_curso>en_revision') and (manda or t.asignado_a=auth.uid()))
   or (manda and (paso in ('en_revision>hecho','en_revision>en_curso','cancelada>por_hacer') or (p_estado='cancelada' and t.estado::text not in ('hecho','cancelada'))))) then
  raise exception 'No puedes hacer ese cambio de estado.';
 end if;
 if paso='en_revision>en_curso' and length(nota)<5 then raise exception 'Para regresar la tarea escribe qué falta (al menos 5 caracteres).';end if;
 if p_estado='cancelada' and length(nota)<5 then raise exception 'Escribe el motivo de la cancelación (al menos 5 caracteres).';end if;
 if length(nota)>4000 then raise exception 'El comentario es demasiado largo (máximo 4000 caracteres).';end if;
 if p_estado='cancelada' and length(nota)>1000 then raise exception 'El motivo de cancelación es demasiado largo (máximo 1000 caracteres).';end if;
 begin
  update public.tareas set estado=p_estado::public.estado_tarea,revision=revision+1,actualizada_en=now(),
   cerrada_en=case when p_estado in ('hecho','cancelada') then now() end,
   motivo_cierre=case when p_estado='cancelada' then nota when paso='cancelada>por_hacer' then null else motivo_cierre end
  where id=t.id;
 exception when unique_violation then
  -- tareas_regla_documento_abierta: solo una tarea automática abierta por regla y documento.
  raise exception 'Ya hay otra tarea abierta de este mismo pendiente.';
 end;
 if nota<>'' then insert into public.tarea_comentarios(tarea_id,autor_id,texto) values(t.id,auth.uid(),nota);end if;
end $$;
commit;
