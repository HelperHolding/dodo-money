-- Ejecutar completo después de 20261218120000_uber_eats.sql. PRUEBAS OK revierte los datos mediante un ERROR intencional.
do $$
declare a uuid;c uuid;s uuid;otra uuid;t jsonb;o jsonb;p jsonb;r jsonb;caso jsonb;
  v_pedido constant uuid:='99999999-0000-4000-8000-000000000001';
begin
  select id into a from perfiles where activo and rol::text='admin' limit 1;
  select id into c from perfiles where activo and rol::text='corporativo' limit 1;
  select id into s from sucursales order by id limit 1;
  select id into otra from sucursales where id<>s order by id limit 1;
  if a is null or c is null or s is null then raise exception 'FALTAN DATOS: admin, corporativo y sucursal.';end if;
  perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
  t:=jsonb_build_object('id','99999999-0000-4000-8000-0000000000aa','nombre','Tienda de prueba');
  -- Pedido A61F4 del 17-dic-2026: 149 − 20 promo − 24.19 comisión − 9.99 oferta + 10 ajuste − 8.42 ret. IVA − 3.05 ret. ISR = 93.35.
  o:=jsonb_build_array(jsonb_build_object('uber_id',v_pedido,'pedido','A61F4','fecha',hoy_mx(),'hora','21:33','estado','Finalizado','subtotal',149,'promo_restaurante',20,
    'comision',24.19,'cargo_oferta',9.99,'ajuste_marketing',10,'retencion_iva',8.42,'retencion_isr',3.05,'otros',0,'neto',93.35,'conceptos',jsonb_build_object('Subtotal',149,'MarketplaceFee',-24.19)));
  p:=jsonb_build_array(jsonb_build_object('uber_id',v_pedido,'linea',1,'nombre','Pepperoni','opciones','Tradicional Pepperoni 35 cm','cantidad',1,'importe',149,'clave',repeat('a',64)));
  r:=importar_uber(s,t,'portal-uber-prueba.json',repeat('a',64),o,p);
  if not exists(select 1 from uber_ordenes where uber_id=v_pedido and subtotal=149 and neto=93.35 and sumar and registrado_por=a and sucursal_id=s) then raise exception 'FALLÓ: alta';end if;
  if not exists(select 1 from uber_tiendas where id=(t->>'id')::uuid and sucursal_id=s) then raise exception 'FALLÓ: liga de tienda';end if;
  if not exists(select 1 from uber_productos where clave=repeat('a',64) and nombre='Pepperoni · Tradicional Pepperoni 35 cm') then raise exception 'FALLÓ: producto';end if;
  perform fuente_orden_uber(v_pedido,false);
  r:=importar_uber(s,t,'portal-uber-prueba.json',repeat('b',64),o,p);
  if (r->>'actualizadas')::int<>1 or (select count(*) from uber_lineas where uber_id=v_pedido)<>1 or exists(select 1 from uber_ordenes where uber_id=v_pedido and sumar) then raise exception 'FALLÓ: reimportación o fuente';end if;
  perform fuente_orden_uber(v_pedido,true);
  -- Cancelado sin productos: se actualiza el estado y se quitan sus renglones.
  perform importar_uber(s,t,'portal-uber-prueba.json',repeat('c',64),jsonb_set(jsonb_set(jsonb_set(o,'{0,estado}','"Cancelado"'),'{0,otros}','-93.35'),'{0,neto}','0'),'[]');
  if not exists(select 1 from uber_ordenes where uber_id=v_pedido and estado='Cancelado' and neto=0) or exists(select 1 from uber_lineas where uber_id=v_pedido) then raise exception 'FALLÓ: cancelado';end if;
  for caso in select * from (values(jsonb_set(o,'{0,fecha}',to_jsonb((hoy_mx()+1)::text))),(jsonb_set(o,'{0,subtotal}','-1')),(jsonb_set(o,'{0,neto}','93.36')),
    (jsonb_set(o,'{0,estado}','"En curso"')),(jsonb_set(o,'{0,pedido}','"A-1"')),(jsonb_set(o,'{0,uber_id}','"no-es-uuid"')),(o||o)) casos(v) loop
    begin perform importar_uber(s,t,'portal-uber-prueba.json',repeat('a',64),caso,p);raise exception 'FALLÓ: aceptó pedido inválido %',caso;
    exception when others then if sqlerrm not in ('Pedido inválido.','Pedidos repetidos.') then raise;end if;end;
  end loop;
  begin perform importar_uber(s,t,'portal-uber-prueba.json',repeat('a',64),o,jsonb_set(p,'{0,importe}','148'));raise exception 'FALLÓ: productos no cuadran';
  exception when others then if sqlerrm<>'Los productos no cuadran con los pedidos.' then raise;end if;end;
  begin perform importar_uber(s,t,'portal-uber-prueba.json',repeat('a',64),o,'[]');raise exception 'FALLÓ: finalizado sin productos';
  exception when others then if sqlerrm<>'Los productos no cuadran con los pedidos.' then raise;end if;end;
  begin perform importar_uber(s,t,'portal-uber-prueba.json',repeat('a',64),o,jsonb_set(p,'{0,uber_id}','"99999999-0000-4000-8000-000000000002"'));raise exception 'FALLÓ: producto ajeno';
  exception when others then if sqlerrm<>'Producto inválido.' then raise;end if;end;
  if otra is not null then
    begin perform importar_uber(otra,t,'portal-uber-prueba.json',repeat('a',64),o,p);raise exception 'FALLÓ: tienda en otra sucursal';
    exception when others then if sqlerrm<>'La tienda Uber Eats ya está ligada a otra sucursal.' then raise;end if;end;
  end if;
  perform set_config('request.jwt.claims',json_build_object('sub',c,'role','authenticated')::text,true);
  if not ve_ventas(s) then raise exception 'FALLÓ: corporativo no consulta';end if;
  begin perform importar_uber(s,t,'portal-uber-prueba.json',repeat('a',64),o,p);raise exception 'FALLÓ: corporativo importó';
  exception when others then if sqlerrm<>'Solo el admin importa Uber Eats.' then raise;end if;end;
  begin perform fuente_orden_uber(v_pedido,false);raise exception 'FALLÓ: corporativo cambió fuente';
  exception when others then if sqlerrm<>'Solo el admin cambia la fuente.' then raise;end if;end;
  if has_table_privilege('authenticated','uber_ordenes','INSERT') or has_table_privilege('authenticated','uber_ordenes','UPDATE') or has_table_privilege('authenticated','uber_lineas','DELETE')
    or has_table_privilege('authenticated','uber_productos','UPDATE') or has_table_privilege('authenticated','uber_tiendas','INSERT') or has_table_privilege('anon','uber_ordenes','SELECT') then raise exception 'FALLÓ: escritura directa';end if;
  raise exception 'PRUEBAS OK';
end $$;
