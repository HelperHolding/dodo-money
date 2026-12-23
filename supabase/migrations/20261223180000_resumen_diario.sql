-- HD-26: resumen diario por correo (7:30) con las tareas y actividades de apertura de cada quien.
-- Quién lo recibe (nace vacío: nadie), registro de envíos para no mandar dos veces y las funciones que usan la app y n8n.
begin;
set local lock_timeout='5s';

-- Un usuario de Dodo MX (su correo es el de su cuenta) o un responsable externo de aperturas con correo propio.
create table public.resumen_diario_destinatarios(
 id uuid primary key default gen_random_uuid(),
 perfil_id uuid unique references public.perfiles(id) on delete cascade,
 responsable_id uuid unique references public.apertura_responsables(id) on delete cascade,
 correo text check(length(correo)<=254 and correo ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
 activo boolean not null default false,
 gerente boolean not null default false,
 -- Lo apaga la propia persona desde su cuenta; un admin no lo puede volver a prender por ella.
 silenciado boolean not null default false,
 actualizado_por uuid references public.perfiles(id),
 actualizado_en timestamptz not null default now(),
 check(num_nonnulls(perfil_id,responsable_id)=1),
 check(perfil_id is null or correo is null),
 check(responsable_id is null or not gerente),
 check(responsable_id is null or not activo or correo is not null)
);
create table public.resumen_diario_envios(
 id uuid primary key default gen_random_uuid(),
 destinatario_id uuid not null references public.resumen_diario_destinatarios(id) on delete cascade,
 fecha date not null,
 estado text not null check(estado in ('enviando','enviado','fallido','vacio')),
 para text not null,
 intentos integer not null default 0,
 tomado_en timestamptz not null default now(),
 error text check(length(error)<=1500),
 unique(destinatario_id,fecha)
);
alter table public.resumen_diario_destinatarios enable row level security;
alter table public.resumen_diario_envios enable row level security;
create policy ver_resumen_diario on public.resumen_diario_destinatarios for select to authenticated
 using(perfil_id=(select auth.uid()) or (select public.mi_rol())::text='admin');
create policy ver_resumen_envios on public.resumen_diario_envios for select to authenticated using((select public.mi_rol())::text='admin');
revoke all on public.resumen_diario_destinatarios,public.resumen_diario_envios from public,anon,authenticated;
grant select on public.resumen_diario_destinatarios,public.resumen_diario_envios to authenticated;

create function public.guardar_resumen_diario(p_perfil uuid,p_responsable uuid,p_activo boolean,p_gerente boolean,p_correo text) returns void
language plpgsql security definer set search_path='' as $$
declare v_correo text:=nullif(lower(btrim(coalesce(p_correo,''))),'');v_rol text;
begin
 if coalesce(public.mi_rol()::text,'')<>'admin' then raise exception 'Solo un administrador configura el resumen diario.';end if;
 if num_nonnulls(p_perfil,p_responsable)<>1 then raise exception 'Elige a una persona.';end if;
 if p_perfil is not null then
  select rol::text into v_rol from public.perfiles where id=p_perfil and activo;
  if not found then raise exception 'Ese usuario no existe o está inactivo.';end if;
  if coalesce(p_gerente,false) and v_rol not in ('admin','corporativo') then raise exception 'La vista de gerente es solo para administradores y corporativo.';end if;
  insert into public.resumen_diario_destinatarios(perfil_id,activo,gerente,actualizado_por) values(p_perfil,coalesce(p_activo,false),coalesce(p_gerente,false),auth.uid())
  on conflict(perfil_id) do update set activo=excluded.activo,gerente=excluded.gerente,actualizado_por=excluded.actualizado_por,actualizado_en=now();
 else
  if not exists(select 1 from public.apertura_responsables where id=p_responsable and perfil_id is null and activo) then raise exception 'Ese responsable no es externo o está inactivo.';end if;
  if v_correo is not null and v_correo !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Revisa el correo.';end if;
  if coalesce(p_activo,false) and v_correo is null then raise exception 'Escribe el correo de esta persona para activarlo.';end if;
  insert into public.resumen_diario_destinatarios(responsable_id,activo,correo,actualizado_por) values(p_responsable,coalesce(p_activo,false),v_correo,auth.uid())
  on conflict(responsable_id) do update set activo=excluded.activo,correo=excluded.correo,actualizado_por=excluded.actualizado_por,actualizado_en=now();
 end if;
end $$;

create function public.silenciar_resumen_diario(p_silenciado boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if public.mi_rol() is null then raise exception 'Inicia sesión.';end if;
 update public.resumen_diario_destinatarios set silenciado=coalesce(p_silenciado,true),actualizado_por=auth.uid(),actualizado_en=now() where perfil_id=auth.uid() and activo;
 if not found then raise exception 'No tienes activado el resumen diario.';end if;
end $$;

-- Todo lo que necesita el correo. Sin persona: los activos de hoy. Con persona: solo ella, aunque esté apagada (vista previa).
create function public.resumen_diario_datos(p_fecha date,p_perfil uuid default null,p_responsable uuid default null) returns jsonb
language sql stable security definer set search_path='' as $$
 with quienes as (
  select d.id,d.perfil_id,d.responsable_id,d.gerente,d.correo from public.resumen_diario_destinatarios d
   where p_perfil is null and p_responsable is null and d.activo and not d.silenciado
  union all
  select d.id,p_perfil,p_responsable,coalesce(d.gerente,false),d.correo from (select 1) x
   left join public.resumen_diario_destinatarios d on d.perfil_id=p_perfil or d.responsable_id=p_responsable
   where num_nonnulls(p_perfil,p_responsable)=1
 ), personas as (
  select q.id,q.perfil_id,coalesce(p.nombre,r.nombre) nombre,case when q.perfil_id is null then q.correo else u.email end para,
   q.perfil_id is null externo,q.gerente and p.rol::text in ('admin','corporativo') gerente,r.id responsable
  from quienes q
  left join public.perfiles p on p.id=q.perfil_id
  left join auth.users u on u.id=q.perfil_id
  left join public.apertura_responsables r on r.activo and ((q.perfil_id is not null and r.perfil_id=q.perfil_id) or (r.id=q.responsable_id and r.perfil_id is null))
  where (q.perfil_id is not null and p.activo) or (q.perfil_id is null and r.id is not null)
 ), abiertos as (
  select i.id,i.proyecto_id,i.clave,i.nombre,i.tipo,i.estado,i.inicio,i.fin,to_char(i.hora_inicio,'HH24:MI') hora_inicio,to_char(i.hora_fin,'HH24:MI') hora_fin,
   i.responsable,i.responsable_id,coalesce(i.fin,i.inicio) limite
  from public.apertura_items i where i.estado not in ('completado','verificado','no_aplica')
 )
 select jsonb_build_object(
  'proyectos',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'sucursal',s.nombre,'desde',a.objetivo_desde,'hasta',a.objetivo_hasta,
    'total',(select count(*) from public.apertura_items i where i.proyecto_id=a.id and i.estado<>'no_aplica'),
    'terminados',(select count(*) from public.apertura_items i where i.proyecto_id=a.id and i.estado in ('completado','verificado'))) order by a.objetivo_desde,s.nombre)
   from public.apertura_proyectos a join public.sucursales s on s.id=a.sucursal_id),'[]'::jsonb),
  'gerencia',case when exists(select 1 from personas where gerente) then coalesce((select jsonb_agg(to_jsonb(i)-'responsable_id' order by i.limite,i.nombre)
   from abiertos i where i.estado='bloqueado' or i.limite<p_fecha),'[]'::jsonb) else '[]'::jsonb end,
  'personas',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'nombre',x.nombre,'para',x.para,'externo',x.externo,'gerente',x.gerente,
    'proyectos',coalesce((select jsonb_agg(distinct z.proyecto_id) from (
      select i.proyecto_id from abiertos i where i.responsable_id=x.responsable
      union select v.proyecto_id from public.apertura_visitas v where v.responsable_id=x.responsable and v.activo and (v.hasta is null or v.hasta>=p_fecha)) z),'[]'::jsonb),
    'items',coalesce((select jsonb_agg(to_jsonb(i)-'responsable_id'-'responsable' order by i.limite,i.nombre) from abiertos i
      where i.responsable_id=x.responsable and (i.limite<=p_fecha+2 or i.inicio<=p_fecha+2)),'[]'::jsonb),
    'visitas',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'proyecto_id',v.proyecto_id,'responsable_id',v.responsable_id,'dia_semana',v.dia_semana,'activo',v.activo,
       'hora_inicio',to_char(v.hora_inicio,'HH24:MI'),'hora_fin',to_char(v.hora_fin,'HH24:MI'),'desde',v.desde,'hasta',v.hasta) order by v.hora_inicio)
      from public.apertura_visitas v where v.responsable_id=x.responsable and v.activo),'[]'::jsonb),
    'tareas',coalesce((select jsonb_agg(jsonb_build_object('numero',t.numero,'titulo',t.titulo,'estado',t.estado,'vence',t.vence,'sucursal',s.nombre) order by t.vence,t.numero)
      from public.tareas t left join public.sucursales s on s.id=t.sucursal_id
      where t.asignado_a=x.perfil_id and t.estado::text not in ('hecho','cancelada') and t.vence<=p_fecha+2),'[]'::jsonb)) order by x.nombre)
   from personas x),'[]'::jsonb))
$$;

-- Aparta los correos de hoy ya armados: [{id,para,vacio}]. Devuelve solo los que toca mandar. Uno enviado o en camino no se repite;
-- uno que el servidor de correo rechazó se reintenta hasta 3 veces.
create function public.resumen_diario_tomar(p_fecha date,p_filas jsonb) returns table(envio_id uuid,destinatario_id uuid)
language sql volatile security definer set search_path='' as $$
 insert into public.resumen_diario_envios as e(destinatario_id,fecha,estado,para,intentos)
 select f.id,p_fecha,case when f.vacio then 'vacio' else 'enviando' end,f.para,case when f.vacio then 0 else 1 end
  from jsonb_to_recordset(p_filas) f(id uuid,para text,vacio boolean)
  join public.resumen_diario_destinatarios d on d.id=f.id and d.activo and not d.silenciado
 on conflict on constraint resumen_diario_envios_destinatario_id_fecha_key do update
  set estado=excluded.estado,para=excluded.para,intentos=e.intentos+excluded.intentos,tomado_en=now(),error=null
  where e.estado='vacio' or (e.estado='fallido' and e.intentos<3)
 returning case when e.estado='enviando' then e.id end,e.destinatario_id
$$;

create function public.resumen_diario_resultado(p_envio uuid,p_ok boolean,p_error text) returns void
language plpgsql security definer set search_path='' as $$
begin
 update public.resumen_diario_envios set estado=case when p_ok then 'enviado' else 'fallido' end,
  error=case when p_ok then null else left(coalesce(p_error,'Sin detalle'),1500) end where id=p_envio and estado='enviando';
end $$;

revoke all on function public.guardar_resumen_diario(uuid,uuid,boolean,boolean,text),public.silenciar_resumen_diario(boolean),public.resumen_diario_datos(date,uuid,uuid),
 public.resumen_diario_tomar(date,jsonb),public.resumen_diario_resultado(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.guardar_resumen_diario(uuid,uuid,boolean,boolean,text),public.silenciar_resumen_diario(boolean) to authenticated;
grant execute on function public.resumen_diario_datos(date,uuid,uuid),public.resumen_diario_tomar(date,jsonb),public.resumen_diario_resultado(uuid,boolean,text) to service_role;
commit;
