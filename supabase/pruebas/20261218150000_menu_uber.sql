-- Ejecutar completo después de 20261218150000_menu_uber.sql. PRUEBAS OK revierte los datos mediante un ERROR intencional.
do $$
declare a uuid;g uuid;art uuid;art2 uuid;u1 bigint;u2 bigint;n int;ok boolean;m text;
begin
 select id into a from public.perfiles where activo and rol::text='admin' limit 1;
 select id into g from public.perfiles where activo and rol::text='gerente' and sucursal_id is not null limit 1;
 if a is null then raise exception 'FALTAN DATOS: un administrador activo.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 insert into public.productos_venta(dodo_id,nombre,categoria) values(-920001,'Prueba Uber Pizza','pizza'),(-920002,'Prueba Uber Pizza B','pizza');
 perform public.crear_menu_articulos(array[-920001,-920002]);
 select id into art from public.menu_articulos where dodo_id=-920001;
 select id into art2 from public.menu_articulos where dodo_id=-920002;
 insert into public.uber_productos(clave,nombre) values(repeat('e',64),'Prueba Uber Pizza · 35 cm'),(repeat('f',64),'Prueba Uber Pizza B');
 select id into u1 from public.uber_productos where clave=repeat('e',64);
 select id into u2 from public.uber_productos where clave=repeat('f',64);

 -- 1. Liga dos productos; cuenta los actualizados.
 n:=public.ligar_productos_uber(jsonb_build_array(jsonb_build_object('id',u1,'articulo_id',art),jsonb_build_object('id',u2,'articulo_id',art2)));
 if n<>2 or (select menu_articulo_id from public.uber_productos where id=u1)<>art or (select menu_articulo_id from public.uber_productos where id=u2)<>art2 then raise exception 'FALLÓ: ligar';end if;

 -- 2. Desliga con null; el otro producto no se toca.
 n:=public.ligar_productos_uber(jsonb_build_array(jsonb_build_object('id',u1,'articulo_id',null)));
 if n<>1 or (select menu_articulo_id from public.uber_productos where id=u1) is not null or (select menu_articulo_id from public.uber_productos where id=u2)<>art2 then raise exception 'FALLÓ: desligar';end if;

 -- 3. Producto inexistente, artículo inexistente, id repetido y entradas mal formadas: rechazados sin cambiar nada.
 begin perform public.ligar_productos_uber(jsonb_build_array(jsonb_build_object('id',999999999999,'articulo_id',art)));ok:=true;exception when others then ok:=false;m:=sqlerrm;end;
 if ok or m<>'Producto de Uber no encontrado.' then raise exception 'FALLÓ: producto inexistente (%)',m;end if;
 begin perform public.ligar_productos_uber(jsonb_build_array(jsonb_build_object('id',u1,'articulo_id','00000000-0000-4000-8000-00000000dead')));ok:=true;exception when others then ok:=false;m:=sqlerrm;end;
 if ok or m<>'Artículo no encontrado.' then raise exception 'FALLÓ: artículo inexistente (%)',m;end if;
 begin perform public.ligar_productos_uber(jsonb_build_array(jsonb_build_object('id',u1,'articulo_id',art),jsonb_build_object('id',u1,'articulo_id',art2)));ok:=true;exception when others then ok:=false;m:=sqlerrm;end;
 if ok or m<>'Producto repetido.' then raise exception 'FALLÓ: id repetido (%)',m;end if;
 begin perform public.ligar_productos_uber(jsonb_build_array(jsonb_build_object('id',u1,'articulo_id','no-es-uuid')));ok:=true;exception when others then ok:=false;m:=sqlerrm;end;
 if ok or m<>'Liga inválida.' then raise exception 'FALLÓ: articulo_id inválido (%)',m;end if;
 begin perform public.ligar_productos_uber(jsonb_build_array(jsonb_build_object('id','1','articulo_id',art)));ok:=true;exception when others then ok:=false;m:=sqlerrm;end;
 if ok or m<>'Liga inválida.' then raise exception 'FALLÓ: id como texto (%)',m;end if;
 begin perform public.ligar_productos_uber('[]'::jsonb);ok:=true;exception when others then ok:=false;m:=sqlerrm;end;
 if ok or m<>'Liga inválida.' then raise exception 'FALLÓ: arreglo vacío (%)',m;end if;
 begin perform public.ligar_productos_uber(jsonb_build_array(jsonb_build_object('id',0,'articulo_id',art)));ok:=true;exception when others then ok:=false;m:=sqlerrm;end;
 if ok or m<>'Liga inválida.' then raise exception 'FALLÓ: id cero (%)',m;end if;
 -- Objeto sin la llave articulo_id: se rechaza (hay que mandar null para desligar).
 begin perform public.ligar_productos_uber(jsonb_build_array(jsonb_build_object('id',u1)));ok:=true;exception when others then ok:=false;m:=sqlerrm;end;
 if ok or m<>'Liga inválida.' then raise exception 'FALLÓ: sin articulo_id (%)',m;end if;
 begin perform public.ligar_productos_uber((select jsonb_agg(jsonb_build_object('id',i,'articulo_id',art)) from generate_series(1,2001) i));ok:=true;exception when others then ok:=false;m:=sqlerrm;end;
 if ok or m<>'Liga inválida.' then raise exception 'FALLÓ: más de 2000 (%)',m;end if;
 if (select menu_articulo_id from public.uber_productos where id=u1) is not null then raise exception 'FALLÓ: un rechazo dejó cambios';end if;

 -- 4. Sin ser admin: rechazado.
 if g is not null then
  perform set_config('request.jwt.claims',json_build_object('sub',g,'role','authenticated')::text,true);
  begin perform public.ligar_productos_uber(jsonb_build_array(jsonb_build_object('id',u1,'articulo_id',art)));ok:=true;exception when others then ok:=false;m:=sqlerrm;end;
  if ok or m<>'Solo el admin liga productos de Uber.' then raise exception 'FALLÓ: el gerente ligó (%)',m;end if;
 end if;

 raise exception 'PRUEBAS OK';
end $$;
