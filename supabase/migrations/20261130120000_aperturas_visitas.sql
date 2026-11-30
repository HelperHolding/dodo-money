-- HD-20: hora en los registros de apertura, visitas recurrentes por responsable y obra, y enlace .ics por responsable.
-- Después de 20261127160000_aperturas_responsables.sql. Spec: docs/superpowers/specs/2026-11-30-aperturas-visitas-horario-design.md
begin;
set local lock_timeout='5s';

-- <horas>
alter table public.apertura_items add column hora_inicio time, add column hora_fin time;
alter table public.apertura_items add constraint apertura_items_horas check(
 (hora_inicio is null and hora_fin is null)
 or (hora_inicio is not null and hora_fin is not null and hora_fin>hora_inicio and (inicio is not null or fin is not null)));
-- </horas>

-- <visitas>
create table public.apertura_visitas(
 id uuid primary key default gen_random_uuid(),
 proyecto_id uuid not null references public.apertura_proyectos(id) on delete cascade,
 responsable_id uuid not null references public.apertura_responsables(id) on delete cascade,
 dia_semana smallint not null check(dia_semana between 1 and 7),
 hora_inicio time not null,hora_fin time not null,check(hora_fin>hora_inicio),
 desde date,hasta date,check(hasta is null or desde is null or hasta>=desde),
 activo boolean not null default true,
 creado_en timestamptz not null default now(),creado_por uuid default auth.uid(),
 unique(proyecto_id,responsable_id,dia_semana,hora_inicio));
create index apertura_visitas_responsable on public.apertura_visitas(responsable_id);
alter table public.apertura_visitas enable row level security;
create policy ver_apertura_visitas on public.apertura_visitas for select using(public.ve_compras() or responsable_id=public.mi_responsable_id());
revoke all on public.apertura_visitas from public,anon,authenticated;
grant select on public.apertura_visitas to authenticated;
-- </visitas>

-- <token>
-- Tabla aparte y cerrada: apertura_responsables es legible por todo usuario autenticado y el token es un secreto.
create table public.apertura_calendario_tokens(
 responsable_id uuid primary key references public.apertura_responsables(id) on delete cascade,
 token text not null unique check(token ~ '^[0-9a-f]{64}$'),
 creado timestamptz not null default now());
alter table public.apertura_calendario_tokens enable row level security;
revoke all on public.apertura_calendario_tokens from public,anon,authenticated;
-- </token>

-- <edicion>
-- Reemplaza 20261125120000_aperturas_por_cerrar.sql. Cambios:
--  * Una clave ausente conserva el valor actual (antes quedaba vacía, salvo categoría). Las pantallas actuales mandan todas.
--  * Admin: además nombre (1–300), descripción (hasta 4000) y responsable_id (fila activa del catálogo; vacío lo quita).
--  * El texto «responsable» solo se respeta en registros sin responsable_id (legado); con responsable_id lo pone el disparador.
--  * Quien no es admin pero es responsable del registro: solo estado, inicio, fin, hora_inicio, hora_fin, notas, evidencia y recibido (la recepción;
--    la cantidad necesaria y el precio siguen siendo de administración).
-- Se conservan la revisión, las validaciones de estado, evidencia, cantidades, orden y factura, y el historial.
create or replace function public.actualizar_apertura_item(p_item uuid,p_revision integer,p_datos jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare antes public.apertura_items;despues public.apertura_items;s uuid;v_estado text;v_admin boolean:=public.edita_compras();v_mio uuid;
 v_prohibidas text;v_nombre text;v_desc text;v_resp uuid;v_texto text;v_evidencia text;v_h1 time;v_h2 time;
begin
 if not v_admin then
  v_mio:=public.mi_responsable_id();
  if v_mio is null or not exists(select 1 from public.apertura_items where id=p_item and responsable_id=v_mio) then raise exception 'Solo administración puede editar aperturas.';end if;
 end if;
 select * into antes from public.apertura_items where id=p_item for update;
 if not found then raise exception 'El registro no existe.';end if;
 if not v_admin and antes.responsable_id is distinct from v_mio then raise exception 'Solo administración puede editar aperturas.';end if;
 if antes.revision is distinct from p_revision then raise exception 'El registro cambió. Recarga antes de guardar.';end if;
 if jsonb_typeof(p_datos) is distinct from 'object' or exists(select 1 from jsonb_object_keys(p_datos) k where k not in ('estado','responsable','responsable_id','nombre','descripcion','inicio','fin','cantidad','recibido','precio','evidencia','notas','orden_id','factura_id','categoria','hora_inicio','hora_fin')) then raise exception 'Datos de apertura inválidos.';end if;
 if not v_admin then
  select string_agg(k,', ' order by k) into v_prohibidas from jsonb_object_keys(p_datos) k where k not in ('estado','inicio','fin','notas','evidencia','recibido','hora_inicio','hora_fin');
  if v_prohibidas is not null then raise exception 'Solo administración puede cambiar %.',v_prohibidas;end if;
 end if;
 v_estado:=case when p_datos?'estado' then p_datos->>'estado' else antes.estado end;
 if v_estado is null or (antes.tipo in ('actividad','tecnico') and v_estado not in ('pendiente','por_validar','en_curso','por_cerrar','bloqueado','completado','no_aplica'))
 or (antes.tipo in ('equipo','referencia') and v_estado not in ('por_validar','por_cotizar','cotizado','aprobado','pedido','recibido_parcial','recibido','instalado','verificado','bloqueado','no_aplica')) then raise exception 'Estado inválido para este registro.';end if;
 if length(coalesce(p_datos->>'responsable',''))>200 or length(coalesce(p_datos->>'evidencia',''))>4000 or length(coalesce(p_datos->>'notas',''))>4000 or length(coalesce(p_datos->>'descripcion',''))>4000 then raise exception 'Texto demasiado largo.';end if;
 v_evidencia:=case when p_datos?'evidencia' then nullif(trim(p_datos->>'evidencia'),'') else antes.evidencia end;
 if v_estado in ('completado','verificado','no_aplica') and length(coalesce(v_evidencia,''))<5 then raise exception 'Registra evidencia o el motivo de no aplicar.';end if;
 -- Nombre: se compara sin espacios de los extremos; si no cambió se conserva tal cual (un registro de legado puede pasar de 300
 -- o traer espacios) y solo se valida el largo cuando de verdad cambia.
 v_nombre:=antes.nombre;
 if p_datos?'nombre' and btrim(p_datos->>'nombre') is distinct from btrim(antes.nombre) then
  v_nombre:=btrim(p_datos->>'nombre');
  if v_nombre is null or length(v_nombre) not between 1 and 300 then raise exception 'Escribe un nombre de 1 a 300 caracteres.';end if;
 end if;
 v_desc:=case when p_datos?'descripcion' then nullif(trim(p_datos->>'descripcion'),'') else antes.descripcion end;
 v_resp:=antes.responsable_id;
 if p_datos?'responsable_id' then
  v_resp:=nullif(p_datos->>'responsable_id','')::uuid;
  if v_resp is distinct from antes.responsable_id and v_resp is not null and not exists(select 1 from public.apertura_responsables where id=v_resp and activo) then raise exception 'El responsable no existe o está inactivo.';end if;
 end if;
 v_texto:=antes.responsable;
 if p_datos?'responsable' and antes.responsable_id is null and v_resp is null then v_texto:=nullif(trim(p_datos->>'responsable'),'');end if;
 select sucursal_id into s from public.apertura_proyectos where id=antes.proyecto_id;
 if nullif(p_datos->>'orden_id','') is not null and not exists(select 1 from public.ordenes_compra where id=(p_datos->>'orden_id')::uuid and sucursal_id=s) then raise exception 'La orden debe pertenecer a la sucursal del proyecto.';end if;
 if nullif(p_datos->>'factura_id','') is not null and not exists(select 1 from public.facturas where id=(p_datos->>'factura_id')::uuid and sucursal_id=s) then raise exception 'La factura debe pertenecer a la sucursal del proyecto.';end if;
 v_h1:=case when p_datos?'hora_inicio' then nullif(p_datos->>'hora_inicio','')::time else antes.hora_inicio end;
 v_h2:=case when p_datos?'hora_fin' then nullif(p_datos->>'hora_fin','')::time else antes.hora_fin end;
 if (v_h1 is null)<>(v_h2 is null) then raise exception 'Pon las dos horas o ninguna.';end if;
 if v_h1 is not null and v_h2<=v_h1 then raise exception 'La hora de fin debe ser después de la de inicio.';end if;
 if v_h1 is not null and (case when p_datos?'inicio' then nullif(p_datos->>'inicio','') else antes.inicio::text end) is null
  and (case when p_datos?'fin' then nullif(p_datos->>'fin','') else antes.fin::text end) is null then raise exception 'Para poner hora, el registro necesita fecha.';end if;
 -- responsable_id siempre va en el set: el disparador sincroniza el texto con el catálogo cuando hay responsable_id.
 update public.apertura_items set estado=v_estado,nombre=v_nombre,descripcion=v_desc,responsable_id=v_resp,responsable=v_texto,
 inicio=case when p_datos?'inicio' then nullif(p_datos->>'inicio','')::date else inicio end,
 fin=case when p_datos?'fin' then nullif(p_datos->>'fin','')::date else fin end,
 hora_inicio=v_h1,hora_fin=v_h2,
 cantidad=case when p_datos?'cantidad' then nullif(p_datos->>'cantidad','')::numeric else cantidad end,
 recibido=case when p_datos?'recibido' then coalesce(nullif(p_datos->>'recibido','')::numeric,0) else recibido end,
 precio=case when p_datos?'precio' then nullif(p_datos->>'precio','')::numeric else precio end,
 evidencia=v_evidencia,
 notas=case when p_datos?'notas' then nullif(trim(p_datos->>'notas'),'') else notas end,
 orden_id=case when p_datos?'orden_id' then nullif(p_datos->>'orden_id','')::uuid else orden_id end,
 factura_id=case when p_datos?'factura_id' then nullif(p_datos->>'factura_id','')::uuid else factura_id end,
 categoria=case when p_datos?'categoria' then nullif(p_datos->>'categoria','') else categoria end,
 revision=revision+1,actualizado_en=now() where id=p_item returning * into despues;
 if v_estado in ('recibido','instalado','verificado') and (despues.cantidad is null or despues.recibido<despues.cantidad) then raise exception 'Confirma la cantidad necesaria y la recepción completa.';end if;
 if v_estado='recibido_parcial' and (despues.cantidad is null or despues.recibido<=0 or despues.recibido>=despues.cantidad) then raise exception 'La recepción parcial debe ser mayor que cero y menor a la cantidad necesaria.';end if;
 insert into public.apertura_historial(item_id,anterior,nuevo,usuario_id) values(p_item,to_jsonb(antes),to_jsonb(despues),auth.uid());
end $$;
-- </edicion>

-- <alta-completa>
drop function public.crear_apertura_item_completo(uuid,text,text,text,text,text,uuid,date,date);
-- Alta en un paso. Misma clave (MAN-uuid), fuente y estado inicial que agregar_apertura_item. Solo administración.
create function public.crear_apertura_item_completo(p_proyecto uuid,p_tipo text,p_etapa text,p_categoria text,p_nombre text,p_descripcion text,p_responsable uuid,p_inicio date,p_fin date,p_hora_inicio time default null,p_hora_fin time default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare resultado uuid;v_nombre text:=trim(p_nombre);
begin
 if not public.edita_compras() then raise exception 'Solo administración puede editar aperturas.';end if;
 if not exists(select 1 from public.apertura_proyectos where id=p_proyecto) then raise exception 'La apertura no existe.';end if;
 if p_tipo is null or p_tipo not in ('actividad','equipo','tecnico') or p_etapa is null or p_etapa not in ('P1','P2','P3','P4','P5','P6','P7') then raise exception 'Datos del nuevo registro inválidos.';end if;
 if v_nombre is null or length(v_nombre) not between 1 and 300 then raise exception 'Escribe un nombre de 1 a 300 caracteres.';end if;
 if length(coalesce(p_descripcion,''))>4000 then raise exception 'Texto demasiado largo.';end if;
 if p_responsable is not null and not exists(select 1 from public.apertura_responsables where id=p_responsable and activo) then raise exception 'El responsable no existe o está inactivo.';end if;
 if p_fin<p_inicio then raise exception 'La fecha de fin no puede ser anterior al inicio.';end if;
 if (p_hora_inicio is null)<>(p_hora_fin is null) then raise exception 'Pon las dos horas o ninguna.';end if;
 if p_hora_inicio is not null and p_hora_fin<=p_hora_inicio then raise exception 'La hora de fin debe ser después de la de inicio.';end if;
 if p_hora_inicio is not null and p_inicio is null and p_fin is null then raise exception 'Para poner hora, el registro necesita fecha.';end if;
 insert into public.apertura_items(proyecto_id,clave,tipo,etapa,categoria,nombre,descripcion,responsable_id,inicio,fin,hora_inicio,hora_fin,fuente,original,estado)
 values(p_proyecto,'MAN-'||gen_random_uuid()::text,p_tipo,p_etapa,nullif(p_categoria,''),v_nombre,nullif(trim(p_descripcion),''),p_responsable,p_inicio,p_fin,p_hora_inicio,p_hora_fin,
  'Alta manual','{}'::jsonb,case when p_tipo='equipo' then 'por_cotizar' else 'pendiente' end) returning id into resultado;
 insert into public.apertura_historial(item_id,anterior,nuevo,usuario_id) select resultado,'{}'::jsonb,to_jsonb(i),auth.uid() from public.apertura_items i where id=resultado;
 return resultado;
end $$;
revoke all on function public.crear_apertura_item_completo(uuid,text,text,text,text,text,uuid,date,date,time,time) from public,anon;
grant execute on function public.crear_apertura_item_completo(uuid,text,text,text,text,text,uuid,date,date,time,time) to authenticated;
-- </alta-completa>

-- <visitas-rpc>
create function public.guardar_visita_apertura(p_id uuid,p_proyecto uuid,p_responsable uuid,p_dia smallint,p_hora_inicio time,p_hora_fin time,p_desde date,p_hasta date,p_activo boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare resultado uuid;
begin
 if not public.edita_compras() then raise exception 'Solo administración puede programar visitas.';end if;
 if p_proyecto is null or p_responsable is null or p_dia is null or p_dia not between 1 and 7 or p_hora_inicio is null or p_hora_fin is null
  or not exists(select 1 from public.apertura_proyectos where id=p_proyecto) then raise exception 'Datos de la visita inválidos.';end if;
 if p_hora_fin<=p_hora_inicio then raise exception 'La hora de fin debe ser después de la de inicio.';end if;
 if p_hasta<p_desde then raise exception 'La vigencia termina antes de empezar.';end if;
 if not exists(select 1 from public.apertura_responsables where id=p_responsable and activo) then raise exception 'El responsable no existe o está inactivo.';end if;
 perform 1 from public.apertura_responsables where id=p_responsable for update;
 if exists(select 1 from public.apertura_visitas where responsable_id=p_responsable and dia_semana=p_dia and id is distinct from p_id
  and hora_inicio<p_hora_fin and p_hora_inicio<hora_fin) then raise exception 'Ya existe una visita de esta persona ese día a esa hora.';end if;
 if p_id is null then
  insert into public.apertura_visitas(proyecto_id,responsable_id,dia_semana,hora_inicio,hora_fin,desde,hasta,activo)
  values(p_proyecto,p_responsable,p_dia,p_hora_inicio,p_hora_fin,p_desde,p_hasta,coalesce(p_activo,true)) returning id into resultado;
 else
  update public.apertura_visitas set proyecto_id=p_proyecto,responsable_id=p_responsable,dia_semana=p_dia,hora_inicio=p_hora_inicio,hora_fin=p_hora_fin,
   desde=p_desde,hasta=p_hasta,activo=coalesce(p_activo,true) where id=p_id returning id into resultado;
  if resultado is null then raise exception 'La visita no existe.';end if;
 end if;
 return resultado;
end $$;
revoke all on function public.guardar_visita_apertura(uuid,uuid,uuid,smallint,time,time,date,date,boolean) from public,anon;
grant execute on function public.guardar_visita_apertura(uuid,uuid,uuid,smallint,time,time,date,date,boolean) to authenticated;

create function public.borrar_visita_apertura(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.edita_compras() then raise exception 'Solo administración puede programar visitas.';end if;
 delete from public.apertura_visitas where id=p_id;
end $$;
revoke all on function public.borrar_visita_apertura(uuid) from public,anon;
grant execute on function public.borrar_visita_apertura(uuid) to authenticated;
-- </visitas-rpc>

-- <enlace>
create function public.nuevo_token_calendario() returns text language sql volatile set search_path='' as $$
 select replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','')
$$;
revoke all on function public.nuevo_token_calendario() from public,anon,authenticated;

create function public.mi_enlace_calendario() returns text language plpgsql security definer set search_path='' as $$
declare v_id uuid:=public.mi_responsable_id();v_token text;
begin
 if v_id is null then return null;end if;
 select token into v_token from public.apertura_calendario_tokens where responsable_id=v_id;
 if v_token is null then
  insert into public.apertura_calendario_tokens(responsable_id,token) values(v_id,public.nuevo_token_calendario())
  on conflict (responsable_id) do update set token=public.apertura_calendario_tokens.token returning token into v_token;
 end if;
 return v_token;
end $$;
revoke all on function public.mi_enlace_calendario() from public,anon;
grant execute on function public.mi_enlace_calendario() to authenticated;

create function public.enlace_calendario_responsable(p_responsable uuid,p_regenerar boolean default false) returns text
language plpgsql security definer set search_path='' as $$
declare v_token text;
begin
 if not public.edita_compras() then raise exception 'Solo administración puede ver o regenerar enlaces de calendario.';end if;
 if not exists(select 1 from public.apertura_responsables where id=p_responsable) then raise exception 'El responsable no existe.';end if;
 select token into v_token from public.apertura_calendario_tokens where responsable_id=p_responsable;
 if v_token is null or coalesce(p_regenerar,false) then
  insert into public.apertura_calendario_tokens(responsable_id,token) values(p_responsable,public.nuevo_token_calendario())
  on conflict (responsable_id) do update set token=excluded.token,creado=now() returning token into v_token;
 end if;
 return v_token;
end $$;
revoke all on function public.enlace_calendario_responsable(uuid,boolean) from public,anon;
grant execute on function public.enlace_calendario_responsable(uuid,boolean) to authenticated;

-- Datos del .ics: solo el servidor (service_role) con el token. Sin precio, cantidad, orden ni factura; sin cerrados.
create function public.calendario_ics_datos(p_token text) returns jsonb language sql stable security definer set search_path='' as $$
 select case when r.id is null then null else jsonb_build_object(
  'responsable',r.nombre,
  'visitas',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'proyecto_id',v.proyecto_id,'sucursal',s.nombre,'dia_semana',v.dia_semana,
    'hora_inicio',to_char(v.hora_inicio,'HH24:MI'),'hora_fin',to_char(v.hora_fin,'HH24:MI'),'desde',v.desde,'hasta',v.hasta) order by v.dia_semana,v.hora_inicio)
   from public.apertura_visitas v join public.apertura_proyectos p on p.id=v.proyecto_id left join public.sucursales s on s.id=p.sucursal_id
   where v.responsable_id=r.id and v.activo),'[]'::jsonb),
  'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'proyecto_id',i.proyecto_id,'sucursal',s.nombre,'clave',i.clave,'nombre',i.nombre,'estado',i.estado,
    'inicio',i.inicio,'fin',i.fin,'hora_inicio',to_char(i.hora_inicio,'HH24:MI'),'hora_fin',to_char(i.hora_fin,'HH24:MI')) order by coalesce(i.fin,i.inicio),i.nombre)
   from public.apertura_items i join public.apertura_proyectos p on p.id=i.proyecto_id left join public.sucursales s on s.id=p.sucursal_id
   where i.responsable_id=r.id and i.estado not in ('completado','verificado','no_aplica') and (i.inicio is not null or i.fin is not null)),'[]'::jsonb)) end
 from (select null) x left join (select r0.* from public.apertura_responsables r0 join public.apertura_calendario_tokens t on t.responsable_id=r0.id where p_token ~ '^[0-9a-f]{64}$' and t.token=p_token and r0.activo) r on true
$$;
revoke all on function public.calendario_ics_datos(text) from public,anon,authenticated;
grant execute on function public.calendario_ics_datos(text) to service_role;
-- </enlace>
commit;
