-- Otra liga de invitación pedida por la propia persona. Requiere 0058. No cambia tablas ni datos.
begin;
set local lock_timeout='5s';
-- Solo la llama el servidor. Devuelve null, sin decir por qué, si no hay invitación pendiente o se pasó del límite:
-- un envío por minuto y cinco peticiones propias en 24 horas.
create or replace function public.reservar_reenvio_invitacion(p_correo text,p_envio uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v public.usuarios_invitaciones;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Solo el servidor reserva el reenvío.';end if;
 if p_envio is null then raise exception 'Identificador de envío requerido.';end if;
 select * into v from public.usuarios_invitaciones where correo=lower(trim(p_correo)) for update;
 if not found or v.estado='aceptada' or v.usuario_id is null or coalesce(v.reservado_hasta>now(),false) then return null;end if;
 if not exists(select 1 from public.perfiles where id=v.usuario_id and activo and debe_cambiar_contrasena) then return null;end if;
 if (select count(*) from public.usuarios_invitaciones_historial where invitacion_id=v.id and evento='La persona pidió otra liga' and creado_en>now()-interval '24 hours')>=5 then return null;end if;
 update public.usuarios_invitaciones set envio_id=p_envio,envio_por=v.usuario_id,reservado_hasta=now()+interval '1 minute' where id=v.id;
 insert into public.usuarios_invitaciones_historial(invitacion_id,autor_id,evento) values(v.id,v.usuario_id,'La persona pidió otra liga');
 return jsonb_build_object('id',v.id,'correo',v.correo,'usuario_id',v.usuario_id);
end $$;
revoke all on function public.reservar_reenvio_invitacion(text,uuid) from public,anon,authenticated;
grant execute on function public.reservar_reenvio_invitacion(text,uuid) to service_role;
commit;
