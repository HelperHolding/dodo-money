-- HD-29 y HD-32: un administrador crea desde la app el proyecto de apertura de una sucursal, vacío o con la lista base.
-- La lista base son las actividades (T-001…) y validaciones (TEC-001…) con las que se cargó la primera apertura. No copia
-- equipo, pendientes agregados a mano, divisiones, fechas, responsables, costos, notas ni evidencia. Solo agrega una función.
begin;
set local lock_timeout='5s';
create or replace function public.crear_apertura_proyecto(p_sucursal uuid,p_responsable text,p_desde date,p_hasta date,p_presupuesto numeric,p_lista_base boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid;v_origen uuid;v_nuevo jsonb;
begin
 if not public.edita_compras() then raise exception 'Solo administración puede crear aperturas.';end if;
 if p_sucursal is null or not exists(select 1 from public.sucursales where id=p_sucursal) then raise exception 'Elige una sucursal.';end if;
 if p_responsable is null or length(trim(p_responsable)) not between 1 and 200 then raise exception 'Escribe el responsable de la apertura (máximo 200 caracteres).';end if;
 if p_desde is null or p_hasta is null then raise exception 'Pon las dos fechas objetivo.';end if;
 if p_hasta<p_desde then raise exception 'La fecha objetivo final no puede ser anterior a la inicial.';end if;
 if p_presupuesto is not null and not (p_presupuesto>=0 and p_presupuesto<1e12) then raise exception 'Presupuesto inválido.';end if;
 insert into public.apertura_proyectos(sucursal_id,responsable,objetivo_desde,objetivo_hasta,presupuesto)
  values(p_sucursal,trim(p_responsable),p_desde,p_hasta,p_presupuesto) on conflict(sucursal_id) do nothing returning id,to_jsonb(apertura_proyectos.*) into v_id,v_nuevo;
 if v_id is null then raise exception 'Esa sucursal ya tiene un proyecto de apertura.';end if;
 insert into public.apertura_proyecto_historial(proyecto_id,anterior,nuevo,usuario_id) values(v_id,'{}'::jsonb,v_nuevo,auth.uid());
 if coalesce(p_lista_base,false) then
  -- El origen es la apertura con la lista original; las copias se distinguen por su fuente.
  select i.proyecto_id into v_origen from public.apertura_items i
   where i.tipo in ('actividad','tecnico') and i.clave ~ '^(T|TEC)-[0-9]+$' and i.fuente<>'Lista base'
   group by i.proyecto_id order by count(*) desc,i.proyecto_id limit 1;
  if v_origen is null then raise exception 'No se encontró la lista base. Crea la apertura vacía.';end if;
  with copia as (
   insert into public.apertura_items(proyecto_id,clave,tipo,etapa,categoria,nombre,fuente,original,estado)
   -- Si el nombre se editó en la apertura de origen, se usa el original.
   select v_id,i.clave,i.tipo,i.etapa,i.categoria,
    coalesce((select h.anterior->>'nombre' from public.apertura_historial h where h.item_id=i.id and h.anterior->>'nombre' is not null order by h.fecha limit 1),i.nombre),
    'Lista base','{}'::jsonb,'pendiente'
   from public.apertura_items i where i.proyecto_id=v_origen and i.tipo in ('actividad','tecnico') and i.clave ~ '^(T|TEC)-[0-9]+$' and i.fuente<>'Lista base'
   returning *)
  insert into public.apertura_historial(item_id,anterior,nuevo,usuario_id) select c.id,'{}'::jsonb,to_jsonb(c),auth.uid() from copia c;
 end if;
 return v_id;
end $$;
revoke all on function public.crear_apertura_proyecto(uuid,text,date,date,numeric,boolean) from public,anon;
grant execute on function public.crear_apertura_proyecto(uuid,text,date,date,numeric,boolean) to authenticated;
commit;
