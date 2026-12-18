-- Ejecutar completo después de 20261217120000_menu_dodo.sql. PRUEBAS OK revierte los datos mediante un ERROR intencional.
do $$
declare a uuid;g uuid;s uuid;art uuid;combo uuid;n int;ok boolean;
begin
 select id into a from public.perfiles where activo and rol::text='admin' limit 1;
 select id into g from public.perfiles where activo and rol::text='gerente' and sucursal_id is not null limit 1;
 select id into s from public.sucursales order by nombre limit 1;
 if a is null or s is null then raise exception 'FALTAN DATOS: un administrador activo y una sucursal.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 insert into public.productos_venta(dodo_id,nombre,categoria) values(-910001,'Prueba Menú Pizza','pizza'),(-910002,'Prueba Menú Pizza B','pizza'),(-910003,'Prueba Menú Refresco','bebida');

 -- 1. Crea artículos por producto sin duplicar.
 if public.crear_menu_articulos(array[-910001,-910002,-910003])<>3 or public.crear_menu_articulos(array[-910001])<>0 then raise exception 'FALLÓ: crear artículos';end if;
 select id into art from public.menu_articulos where dodo_id=-910001;
 if (select seccion from public.menu_articulos where dodo_id=-910003)<>'bebidas' then raise exception 'FALLÓ: sección';end if;

 -- 2. Guarda precio; misma fecha reemplaza; otra fecha agrega historia.
 n:=public.guardar_menu_precios('2027-01-01',jsonb_build_array(jsonb_build_object('articulo_id',art,'sucursal_id',s,'canal','tienda','precio',149,'se_vende',true)));
 n:=public.guardar_menu_precios('2027-01-01',jsonb_build_array(jsonb_build_object('articulo_id',art,'sucursal_id',s,'canal','tienda','precio',155,'se_vende',true,'nota','ajuste')));
 n:=public.guardar_menu_precios('2027-02-01',jsonb_build_array(jsonb_build_object('articulo_id',art,'sucursal_id',s,'canal','tienda','precio',159,'se_vende',true)));
 if (select count(*) from public.menu_precios where articulo_id=art)<>2
  or (select precio from public.menu_precios where articulo_id=art and vigente_desde='2027-01-01')<>155 then raise exception 'FALLÓ: historial';end if;

 -- 3. Apagado sin precio sí; vendido sin precio, precio cero, texto o canal inválido: no.
 n:=public.guardar_menu_precios('2027-01-01',jsonb_build_array(jsonb_build_object('articulo_id',art,'sucursal_id',s,'canal','didi','precio',null,'se_vende',false)));
 begin perform public.guardar_menu_precios('2027-01-01',jsonb_build_array(jsonb_build_object('articulo_id',art,'sucursal_id',s,'canal','uber','precio',null,'se_vende',true)));ok:=true;exception when others then ok:=false;end;
 if ok then raise exception 'FALLÓ: vendido sin precio';end if;
 begin perform public.guardar_menu_precios('2027-01-01',jsonb_build_array(jsonb_build_object('articulo_id',art,'sucursal_id',s,'canal','uber','precio',0,'se_vende',true)));ok:=true;exception when others then ok:=false;end;
 if ok then raise exception 'FALLÓ: precio cero';end if;
 begin perform public.guardar_menu_precios('2027-01-01',jsonb_build_array(jsonb_build_object('articulo_id',art,'sucursal_id',s,'canal','uber','precio','150','se_vende',true)));ok:=true;exception when others then ok:=false;end;
 if ok then raise exception 'FALLÓ: precio como texto';end if;
 begin perform public.guardar_menu_precios('2027-01-01',jsonb_build_array(jsonb_build_object('articulo_id',art,'sucursal_id',s,'canal','telefono','precio',150,'se_vende',true)));ok:=true;exception when others then ok:=false;end;
 if ok then raise exception 'FALLÓ: canal inválido';end if;
 begin perform public.guardar_menu_precios('2027-01-01',jsonb_build_array(
   jsonb_build_object('articulo_id',art,'sucursal_id',s,'canal','uber','precio',150,'se_vende',true),
   jsonb_build_object('articulo_id',art,'sucursal_id',s,'canal','uber','precio',151,'se_vende',true)));ok:=true;exception when others then ok:=false;end;
 if ok then raise exception 'FALLÓ: duplicado en el lote';end if;

 -- 4. Combo con grupo a elegir; cantidades distintas en un grupo: rechazado.
 combo:=public.guardar_menu_combo(null,'Prueba Combo','combos','Prueba Combo Dodo',
  '[{"grupo":1,"dodo_id":-910001,"cantidad":1},{"grupo":1,"dodo_id":-910002,"cantidad":1},{"grupo":2,"dodo_id":-910003,"cantidad":2}]'::jsonb,null);
 if (select count(*) from public.menu_combo_piezas where articulo_id=combo)<>3 then raise exception 'FALLÓ: piezas';end if;
 begin perform public.guardar_menu_combo(combo,'Prueba Combo','combos',null,'[{"grupo":1,"dodo_id":-910001,"cantidad":1},{"grupo":1,"dodo_id":-910002,"cantidad":2}]'::jsonb,null);ok:=true;exception when others then ok:=false;end;
 if ok then raise exception 'FALLÓ: cantidades distintas en un grupo';end if;

 -- 5. Sin ser admin: rechazado. El gerente solo lee su sucursal.
 if g is not null then
  perform set_config('request.jwt.claims',json_build_object('sub',g,'role','authenticated')::text,true);
  begin perform public.guardar_menu_precios('2027-01-01',jsonb_build_array(jsonb_build_object('articulo_id',art,'sucursal_id',s,'canal','tienda','precio',1,'se_vende',true)));ok:=true;exception when others then ok:=false;end;
  if ok then raise exception 'FALLÓ: el gerente guardó';end if;
 end if;

 -- 6. La lista Rappi quedó copiada.
 if (select count(*) from public.precios_rappi)>0 and not exists(select 1 from public.menu_precios where canal='rappi' and nota='Copiado de la lista Rappi') then
  raise exception 'FALLÓ: copia de la lista Rappi';end if;

 raise exception 'PRUEBAS OK';
end $$;
