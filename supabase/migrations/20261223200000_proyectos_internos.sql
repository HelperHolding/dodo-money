-- HD-30: proyectos internos (RH, Marketing…). Un proyecto agrupa tareas DODO y puede depender de una o varias aperturas; una tarea
-- también puede depender de una apertura, para avisar si vence después de abrir.
-- Requiere 20261102220000_tareas_recurrentes, 20261222230000_tareas_sucursal y 20261223180000_resumen_diario.
-- Lo que se reemplaza parte de la última versión de cada función.
begin;
set local lock_timeout='5s';
create table public.proyectos_internos(
 id uuid primary key default gen_random_uuid(),
 nombre text not null check(length(trim(nombre)) between 2 and 80),
 descripcion text check(length(descripcion)<=2000),
 responsable_id uuid not null references public.perfiles(id),
 archivado boolean not null default false,
 revision integer not null default 1,
 creado_por uuid references public.perfiles(id),
 creado_en timestamptz not null default now(),
 actualizado_en timestamptz not null default now()
);
create unique index proyectos_internos_nombre on public.proyectos_internos(lower(trim(nombre))) where not archivado;
create table public.proyecto_interno_aperturas(
 proyecto_id uuid not null references public.proyectos_internos(id) on delete cascade,
 apertura_id uuid not null references public.apertura_proyectos(id) on delete cascade,
 primary key(proyecto_id,apertura_id)
);
create index proyecto_interno_aperturas_apertura on public.proyecto_interno_aperturas(apertura_id);
-- Sin políticas ni permisos directos: se leen y escriben solo con las funciones de abajo.
alter table public.proyectos_internos enable row level security;
alter table public.proyecto_interno_aperturas enable row level security;
revoke all on public.proyectos_internos,public.proyecto_interno_aperturas from public,anon,authenticated;

alter table public.tareas
 add column proyecto_interno_id uuid references public.proyectos_internos(id),
 add column depende_apertura_id uuid references public.apertura_proyectos(id) on delete set null;
create index tareas_proyecto_interno on public.tareas(proyecto_interno_id) where proyecto_interno_id is not null;
create index tareas_depende_apertura on public.tareas(depende_apertura_id) where depende_apertura_id is not null;

-- Solo un admin pone o quita proyecto y apertura; lo que no cambió no se vuelve a revisar.
create function public.validar_proyecto_tarea(p_proyecto uuid,p_apertura uuid,p_proyecto_antes uuid,p_apertura_antes uuid) returns void
language plpgsql stable security definer set search_path='' as $$
begin
 if p_proyecto is not distinct from p_proyecto_antes and p_apertura is not distinct from p_apertura_antes then return;end if;
 if coalesce(public.mi_rol()::text,'')<>'admin' then raise exception 'Solo un administrador puede cambiar el proyecto o la apertura de una tarea.';end if;
 if p_proyecto is distinct from p_proyecto_antes and p_proyecto is not null
   and not exists(select 1 from public.proyectos_internos i where i.id=p_proyecto and not i.archivado) then raise exception 'El proyecto no existe o está archivado.';end if;
 if p_apertura is distinct from p_apertura_antes and p_apertura is not null
   and not exists(select 1 from public.apertura_proyectos a where a.id=p_apertura) then raise exception 'La apertura no existe.';end if;
end $$;

create function public.guardar_proyecto_interno(p_id uuid,p_revision integer,p_nombre text,p_descripcion text,p_responsable uuid,p_aperturas uuid[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare v public.proyectos_internos;n text:=trim(coalesce(p_nombre,''));d text:=nullif(trim(coalesce(p_descripcion,'')),'');k uuid;
begin
 if coalesce(public.mi_rol()::text,'')<>'admin' then raise exception 'Solo un administrador puede crear o editar proyectos.';end if;
 if length(n) not between 2 and 80 then raise exception 'El nombre debe tener de 2 a 80 caracteres.';end if;
 if length(d)>2000 then raise exception 'La descripción es demasiado larga (máximo 2000 caracteres).';end if;
 if exists(select 1 from unnest(p_aperturas) x where not exists(select 1 from public.apertura_proyectos a where a.id=x)) then raise exception 'Una de las aperturas ya no existe.';end if;
 if p_id is not null then
  select * into v from public.proyectos_internos where id=p_id for update;
  if not found then raise exception 'El proyecto no existe.';end if;
  if v.revision is distinct from p_revision then raise exception 'El proyecto cambió mientras lo veías. Recarga e intenta de nuevo.';end if;
  if v.archivado then raise exception 'El proyecto está archivado. Reactívalo para editarlo.';end if;
 end if;
 if v.responsable_id is distinct from p_responsable
   and not exists(select 1 from public.perfiles p where p.id=p_responsable and p.activo and p.rol::text<>'corporativo') then raise exception 'Elige a un responsable activo.';end if;
 if exists(select 1 from public.proyectos_internos i where not i.archivado and i.id is distinct from p_id and lower(trim(i.nombre))=lower(n)) then raise exception 'Ya hay un proyecto con ese nombre.';end if;
 if p_id is null then
  insert into public.proyectos_internos(nombre,descripcion,responsable_id,creado_por) values(n,d,p_responsable,auth.uid()) returning id into k;
 else
  update public.proyectos_internos set nombre=n,descripcion=d,responsable_id=p_responsable,revision=revision+1,actualizado_en=now() where id=p_id;
  k:=p_id;
 end if;
 delete from public.proyecto_interno_aperturas where proyecto_id=k and apertura_id<>all(coalesce(p_aperturas,'{}'));
 insert into public.proyecto_interno_aperturas(proyecto_id,apertura_id) select distinct k,x from unnest(p_aperturas) x on conflict do nothing;
 return k;
end $$;

-- Archivar no borra nada: el proyecto sale de la portada y sus tareas cerradas se conservan.
create function public.archivar_proyecto_interno(p_id uuid,p_revision integer,p_archivado boolean) returns void
language plpgsql security definer set search_path='' as $$
declare v public.proyectos_internos;n integer;
begin
 if coalesce(public.mi_rol()::text,'')<>'admin' then raise exception 'Solo un administrador puede archivar proyectos.';end if;
 select * into v from public.proyectos_internos where id=p_id for update;
 if not found then raise exception 'El proyecto no existe.';end if;
 if v.revision is distinct from p_revision then raise exception 'El proyecto cambió mientras lo veías. Recarga e intenta de nuevo.';end if;
 if p_archivado then
  select count(*) into n from public.tareas t where t.proyecto_interno_id=p_id and t.estado::text not in ('hecho','cancelada');
  if n>0 then raise exception 'Cierra o saca del proyecto sus tareas abiertas (%) antes de archivarlo.',n;end if;
 elsif exists(select 1 from public.proyectos_internos i where not i.archivado and i.id<>p_id and lower(trim(i.nombre))=lower(trim(v.nombre))) then
  raise exception 'Ya hay un proyecto activo con ese nombre.';
 end if;
 update public.proyectos_internos set archivado=coalesce(p_archivado,false),revision=revision+1,actualizado_en=now() where id=p_id;
end $$;

-- Admin y corporativo ven todos; los demás, los que llevan o donde tienen alguna tarea. Los conteos son de las tareas que ve quien consulta.
create function public.proyectos_internos_visibles(p_id uuid default null)
returns table(id uuid,nombre text,descripcion text,responsable_id uuid,responsable text,archivado boolean,revision integer,
 total bigint,hechas bigint,vencidas bigint,proxima date,aperturas jsonb)
language sql stable security definer set search_path='' as $$
 select i.id,i.nombre,i.descripcion,i.responsable_id,r.nombre,i.archivado,i.revision,c.total,c.hechas,c.vencidas,c.proxima,
  coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'nombre',s.nombre,'desde',a.objetivo_desde,'hasta',a.objetivo_hasta) order by a.objetivo_desde,s.nombre)
   from public.proyecto_interno_aperturas l join public.apertura_proyectos a on a.id=l.apertura_id join public.sucursales s on s.id=a.sucursal_id where l.proyecto_id=i.id),'[]'::jsonb)
 from public.proyectos_internos i join public.perfiles r on r.id=i.responsable_id
 cross join lateral (select count(*) filter(where t.estado::text<>'cancelada') total,count(*) filter(where t.estado::text='hecho') hechas,
   count(*) filter(where t.estado::text not in ('hecho','cancelada') and t.vence<public.hoy_mx()) vencidas,
   min(t.vence) filter(where t.estado::text not in ('hecho','cancelada') and t.vence>=public.hoy_mx()) proxima,count(*) vistas
  from public.tareas t where t.proyecto_interno_id=i.id and public.puede_ver_tarea(t.asignado_a,t.creado_por,t.sucursal_id)) c
 where (p_id is null or i.id=p_id)
  and coalesce(public.mi_rol()::text in ('admin','corporativo') or (public.mi_rol() is not null and (i.responsable_id=auth.uid() or c.vistas>0)),false)
 order by i.archivado,i.nombre
$$;

-- El seguimiento también anota los cambios de proyecto y de apertura.
create or replace function public.registrar_historial_tarea() returns trigger
language plpgsql security definer set search_path='' as $$
declare c text;a text;d text;
begin
 if tg_op='INSERT' then
  insert into public.tarea_historial(tarea_id,usuario_id,campo,antes,despues) values(new.id,auth.uid(),'creada',null,new.estado::text);
  return new;
 end if;
 foreach c in array array['estado','prioridad','vence','asignado_a','titulo','descripcion','repite','sucursal_id','proyecto_interno_id','depende_apertura_id'] loop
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
    when h.campo='sucursal_id' then (select s.nombre from public.sucursales s where s.id=h.antes::uuid)
    when h.campo='proyecto_interno_id' then (select i.nombre from public.proyectos_internos i where i.id=h.antes::uuid)
    when h.campo='depende_apertura_id' then (select s.nombre from public.apertura_proyectos q join public.sucursales s on s.id=q.sucursal_id where q.id=h.antes::uuid) else h.antes end,
   case when h.campo='asignado_a' then (select y.nombre from public.perfiles y where y.id=h.despues::uuid)
    when h.campo='sucursal_id' then (select s.nombre from public.sucursales s where s.id=h.despues::uuid)
    when h.campo='proyecto_interno_id' then (select i.nombre from public.proyectos_internos i where i.id=h.despues::uuid)
    when h.campo='depende_apertura_id' then (select s.nombre from public.apertura_proyectos q join public.sucursales s on s.id=q.sucursal_id where q.id=h.despues::uuid) else h.despues end,h.fecha,h.id
  from public.tarea_historial h join t on t.id=h.tarea_id left join public.perfiles p on p.id=h.usuario_id
 ) u order by u.fecha,u.tipo,u.id
$$;

-- La siguiente de una serie sigue en su proyecto.
create or replace function public.crear_siguiente_tarea() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.tareas(titulo,descripcion,prioridad,vence,asignado_a,creado_por,sucursal_id,repite,repite_dia,anterior_id,proyecto_interno_id,depende_apertura_id)
 values(new.titulo,new.descripcion,new.prioridad,public.siguiente_vence(new.vence,new.repite,new.repite_dia,public.hoy_mx()),
  new.asignado_a,new.creado_por,new.sucursal_id,new.repite,new.repite_dia,new.id,new.proyecto_interno_id,new.depende_apertura_id)
 on conflict (anterior_id) where anterior_id is not null do nothing;
 return null;
end $$;

create or replace function public.error_datos_tarea(p_datos jsonb,p_permitidas text[]) returns text
language sql immutable set search_path='' as $$
 select case
  when jsonb_typeof(p_datos) is distinct from 'object' or exists(select 1 from jsonb_object_keys(p_datos) k where k<>all(p_permitidas)) then 'Datos de tarea inválidos.'
  when length(trim(coalesce(p_datos->>'titulo',''))) not between 3 and 200 then 'El título debe tener de 3 a 200 caracteres.'
  when length(coalesce(p_datos->>'descripcion',''))>4000 then 'La descripción es demasiado larga (máximo 4000 caracteres).'
  when coalesce(nullif(p_datos->>'prioridad',''),'media') not in ('alta','media','baja') then 'Prioridad inválida.'
  when coalesce(p_datos->>'vence','')<>'' and not public.es_fecha_iso(p_datos->>'vence') then 'La fecha de vencimiento no es válida.'
  when coalesce(p_datos->>'repite','') not in ('','semanal','mensual') then 'Repetición inválida.'
  when coalesce(p_datos->>'repite','')<>'' and coalesce(p_datos->>'vence','')='' then 'Para que se repita, ponle fecha de vencimiento.'
  when coalesce(p_datos->>'documento_id','')<>'' and p_datos->>'documento_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then 'El documento ligado está incompleto.'
  when coalesce(p_datos->>'sucursal_id','')<>'' and p_datos->>'sucursal_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then 'Sucursal inválida.'
  when coalesce(p_datos->>'proyecto_interno_id','')<>'' and p_datos->>'proyecto_interno_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then 'Proyecto inválido.'
  when coalesce(p_datos->>'depende_apertura_id','')<>'' and p_datos->>'depende_apertura_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then 'Apertura inválida.'
  when coalesce(p_datos->>'asignado_a','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then 'Esa persona no puede recibir esta tarea.'
 end
$$;

create or replace function public.crear_tarea(p_datos jsonb) returns bigint
language plpgsql security definer set search_path='' as $$
declare r text:=public.mi_rol()::text;tipo text;doc uuid;d record;vs uuid;vf date;txt text;s uuid;asignado uuid;n bigint;msg text;rep text;proy uuid;dep uuid;
begin
 if r is null then raise exception 'Tu usuario no está activo.';end if;
 if r='corporativo' then raise exception 'Corporativo solo puede consultar.';end if;
 if r not in ('admin','gerente','encargado') then raise exception 'Tu puesto no puede crear tareas.';end if;
 msg:=public.error_datos_tarea(p_datos,array['titulo','descripcion','prioridad','vence','asignado_a','sucursal_id','documento_tipo','documento_id','repite','proyecto_interno_id','depende_apertura_id']);
 if msg is not null then raise exception '%',msg;end if;
 tipo:=nullif(p_datos->>'documento_tipo','');
 if (tipo is null)<>(nullif(p_datos->>'documento_id','') is null) then raise exception 'Documento incompleto.';end if;
 if tipo is not null then
  if tipo not in ('orden','factura','ventas_dia','apertura_proyecto','apertura_item') then raise exception 'Tipo de documento inválido.';end if;
  doc:=(p_datos->>'documento_id')::uuid;
  select * into d from public.documento_tarea(tipo,doc);
  if not found then raise exception 'El documento no existe.';end if;
  if not public.puede_ligar_documento(tipo,d.sucursal_id) then raise exception 'No puedes ligar tareas a este documento.';end if;
  s:=d.sucursal_id;txt:=d.texto;
  if tipo='ventas_dia' then select v.sucursal_id,v.fecha into vs,vf from public.ventas_dia v where v.id=doc;end if;
 elsif r='admin' then
  s:=nullif(p_datos->>'sucursal_id','')::uuid;
  if s is not null and not exists(select 1 from public.sucursales x where x.id=s) then raise exception 'Sucursal inválida.';end if;
 else s:=public.mi_sucursal();
 end if;
 asignado:=(p_datos->>'asignado_a')::uuid;
 if not exists(select 1 from public.personas_asignables(s) x where x.id=asignado) then raise exception 'Esa persona no puede recibir esta tarea.';end if;
 rep:=nullif(p_datos->>'repite','');
 proy:=nullif(p_datos->>'proyecto_interno_id','')::uuid;dep:=nullif(p_datos->>'depende_apertura_id','')::uuid;
 perform public.validar_proyecto_tarea(proy,dep,null,null);
 insert into public.tareas(titulo,descripcion,prioridad,vence,asignado_a,creado_por,sucursal_id,
   orden_id,factura_id,ventas_sucursal_id,ventas_fecha,apertura_proyecto_id,apertura_item_id,documento_texto,repite,repite_dia,proyecto_interno_id,depende_apertura_id)
 values(trim(p_datos->>'titulo'),nullif(trim(coalesce(p_datos->>'descripcion','')),''),coalesce(nullif(p_datos->>'prioridad',''),'media')::public.prioridad_tarea,
   nullif(p_datos->>'vence','')::date,asignado,auth.uid(),s,
   case when tipo='orden' then doc end,case when tipo='factura' then doc end,vs,vf,
   case when tipo='apertura_proyecto' then doc end,case when tipo='apertura_item' then doc end,txt,
   rep,case when rep='mensual' then extract(day from (p_datos->>'vence')::date)::smallint end,proy,dep)
 returning numero into n;
 return n;
end $$;

create or replace function public.actualizar_tarea(p_numero bigint,p_revision integer,p_datos jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare t public.tareas;msg text;rep text:=nullif(p_datos->>'repite','');suc uuid;proy uuid;dep uuid;
begin
 t:=public.tarea_para_escribir(p_numero,p_revision);
 if p_revision is null then raise exception 'La tarea cambió mientras la veías. Recarga e intenta de nuevo.';end if;
 if not public.administra_tarea(t) then raise exception 'Solo quien creó la tarea, su gerente o un admin pueden editarla.';end if;
 if t.estado::text in ('hecho','cancelada') then raise exception 'La tarea ya está cerrada.';end if;
 msg:=public.error_datos_tarea(p_datos,array['titulo','descripcion','prioridad','vence','asignado_a','repite','sucursal_id','proyecto_interno_id','depende_apertura_id']);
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
 -- Igual que la sucursal: sin la clave, el proyecto y la apertura se quedan como están.
 proy:=case when p_datos ? 'proyecto_interno_id' then nullif(p_datos->>'proyecto_interno_id','')::uuid else t.proyecto_interno_id end;
 dep:=case when p_datos ? 'depende_apertura_id' then nullif(p_datos->>'depende_apertura_id','')::uuid else t.depende_apertura_id end;
 perform public.validar_proyecto_tarea(proy,dep,t.proyecto_interno_id,t.depende_apertura_id);
 update public.tareas set titulo=trim(p_datos->>'titulo'),descripcion=nullif(trim(coalesce(p_datos->>'descripcion','')),''),
  prioridad=coalesce(nullif(p_datos->>'prioridad',''),'media')::public.prioridad_tarea,vence=nullif(p_datos->>'vence','')::date,
  asignado_a=(p_datos->>'asignado_a')::uuid,sucursal_id=suc,proyecto_interno_id=proy,depende_apertura_id=dep,repite=rep,repite_dia=case when rep='mensual' then extract(day from (p_datos->>'vence')::date)::smallint end,
  revision=revision+1,actualizada_en=now()
 where id=t.id;
end $$;

-- Igual que antes, más el proyecto y la apertura de la que depende. Con p_proyecto salen todas sus tareas, también las cerradas hace más de 30 días.
drop function public.tareas_visibles(bigint,uuid);
create function public.tareas_visibles(p_numero bigint default null,p_documento uuid default null,p_proyecto uuid default null)
returns table(id uuid,numero bigint,titulo text,descripcion text,estado text,prioridad text,vence date,
 asignado_a uuid,asignado text,asignado_activo boolean,creado_por uuid,creador text,sucursal_id uuid,sucursal text,origen text,
 documento_tipo text,documento_id uuid,documento_texto text,documento_ruta text,documento_anulado boolean,
 motivo_cierre text,revision integer,creada_en timestamptz,actualizada_en timestamptz,cerrada_en timestamptz,
 repite text,anterior_numero bigint,siguiente_numero bigint,
 proyecto_interno_id uuid,proyecto_interno text,depende_apertura_id uuid,depende_apertura text,depende_apertura_fecha date)
language sql stable security definer set search_path='' as $$
 select t.id,t.numero,t.titulo,t.descripcion,t.estado::text,t.prioridad::text,t.vence,
  t.asignado_a,a.nombre,a.activo,t.creado_por,c.nombre,t.sucursal_id,s.nombre,t.origen,
  x.tipo,x.doc,t.documento_texto,d.ruta,coalesce(d.anulado,false),
  t.motivo_cierre,t.revision,t.creada_en,t.actualizada_en,t.cerrada_en,
  t.repite,(select p.numero from public.tareas p where p.id=t.anterior_id),(select n.numero from public.tareas n where n.anterior_id=t.id),
  t.proyecto_interno_id,i.nombre,t.depende_apertura_id,sa.nombre,da.objetivo_desde
 from public.tareas t
 join public.perfiles a on a.id=t.asignado_a
 left join public.perfiles c on c.id=t.creado_por
 left join public.sucursales s on s.id=t.sucursal_id
 left join public.proyectos_internos i on i.id=t.proyecto_interno_id
 left join public.apertura_proyectos da on da.id=t.depende_apertura_id
 left join public.sucursales sa on sa.id=da.sucursal_id
 cross join lateral (select case when t.orden_id is not null then 'orden' when t.factura_id is not null then 'factura'
   when t.ventas_fecha is not null then 'ventas_dia' when t.apertura_proyecto_id is not null then 'apertura_proyecto'
   when t.apertura_item_id is not null then 'apertura_item' end tipo,
   coalesce(t.orden_id,t.factura_id,(select v.id from public.ventas_dia v where v.sucursal_id=t.ventas_sucursal_id and v.fecha=t.ventas_fecha),t.apertura_proyecto_id,t.apertura_item_id) doc) x
 left join lateral public.documento_tarea(x.tipo,x.doc) d on true
 where public.puede_ver_tarea(t.asignado_a,t.creado_por,t.sucursal_id)
  and (p_numero is null or t.numero=p_numero)
  and (p_documento is null or x.doc=p_documento or t.depende_apertura_id=p_documento)
  and (p_proyecto is null or t.proyecto_interno_id=p_proyecto)
  and (p_numero is not null or p_documento is not null or p_proyecto is not null or t.cerrada_en is null or t.cerrada_en>now()-interval '30 days')
 order by t.numero desc
$$;

-- El correo diario dice de qué proyecto es cada tarea.
create or replace function public.resumen_diario_datos(p_fecha date,p_perfil uuid default null,p_responsable uuid default null) returns jsonb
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
    'tareas',coalesce((select jsonb_agg(jsonb_build_object('numero',t.numero,'titulo',t.titulo,'estado',t.estado,'vence',t.vence,'sucursal',s.nombre,'proyecto',pi.nombre) order by t.vence,t.numero)
      from public.tareas t left join public.sucursales s on s.id=t.sucursal_id left join public.proyectos_internos pi on pi.id=t.proyecto_interno_id
      where t.asignado_a=x.perfil_id and t.estado::text not in ('hecho','cancelada') and t.vence<=p_fecha+2),'[]'::jsonb)) order by x.nombre)
   from personas x),'[]'::jsonb))
$$;

revoke all on function public.validar_proyecto_tarea(uuid,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.guardar_proyecto_interno(uuid,integer,text,text,uuid,uuid[]),public.archivar_proyecto_interno(uuid,integer,boolean),
 public.proyectos_internos_visibles(uuid),public.tareas_visibles(bigint,uuid,uuid) from public,anon;
grant execute on function public.guardar_proyecto_interno(uuid,integer,text,text,uuid,uuid[]),public.archivar_proyecto_interno(uuid,integer,boolean),
 public.proyectos_internos_visibles(uuid),public.tareas_visibles(bigint,uuid,uuid) to authenticated;
commit;
