-- Ejecutar completo después de 20261222180000_reimportar_dia_desemparejado.sql. PRUEBAS OK revierte los datos mediante un ERROR intencional.
-- Usa un admin activo y una sucursal ligada a una razón social activa. El día de ventas (año 2000), la cuenta y el depósito son de prueba.
-- Si aparece FALLÓ o FALTAN DATOS tampoco se guarda nada: copia el mensaje completo.
do $$
declare a uuid; empresa text; s uuid; c uuid; imp uuid:=gen_random_uuid(); m uuid; num text; dia uuid; k uuid; k2 uuid; n integer; x record; detalle text;
 f constant date:='2000-01-02';
 dias jsonb; pedidos jsonb;
begin
 if to_regprocedure('public.importar_datos_brutos(text,jsonb,jsonb,jsonb,boolean)') is null or to_regprocedure('public.anular_conciliacion(uuid,text)') is null then
  raise exception 'Este no es el proyecto de dodo-money o faltan migraciones de Ventas o Banca.';end if;
 perform set_config('lock_timeout','5s',true);
 select p.id into a from public.perfiles p where p.activo and p.rol::text='admin' and not p.debe_cambiar_contrasena limit 1;
 select r.rfc,r.sucursal_id into empresa,s from public.razon_social_sucursales r join public.razones_sociales e on e.rfc=r.rfc and e.activa
  where not exists(select 1 from public.ventas_dia v where v.sucursal_id=r.sucursal_id and v.fecha=f) limit 1;
 if a is null or s is null then raise exception 'FALTAN DATOS: un administrador activo y una sucursal ligada a una razón social activa.';end if;
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);

 dias:=jsonb_build_array(jsonb_build_object('sucursal_id',s,'fecha',f,
  'resumen',jsonb_build_object('pedidos',1,'total',100,'efectivo',0,'tarjeta',100,'en_linea',0,'iva',13.79,'venta_m2',null,'suma_productos',0,'productos',0),
  'desglose',jsonb_build_array(jsonb_build_object('tipo','restaurante','pedidos',1,'total',100,'efectivo',0,'tarjeta',100,'en_linea',0,'iva',13.79))));
 pedidos:=jsonb_build_array(jsonb_build_object('dodo_id','PRUEBA-REIMPORTAR','sucursal_id',s,'fecha',f,'hora','13:05','pago','tarjeta','tipo','en_tienda',
  'origen','mostrador','estado','entregado','total',100,'total_sin_descuento',100,'iva',13.79,'productos',0));
 perform public.importar_datos_brutos('prueba.xlsx',dias,pedidos,'[]',false);
 select v.id into dia from public.ventas_dia v where v.sucursal_id=s and v.fecha=f;

 loop
  num:='99'||lpad(floor(random()*10000000000)::bigint::text,10,'0');
  exit when not exists(select 1 from public.banca_cuentas b where b.numero=num or b.clabe='058999'||num);
 end loop;
 insert into public.banca_cuentas(banco,numero,clabe,rfc,moneda,titular_fuente,creado_por) values('banregio',num,'058999'||num,empresa,'MXN','PRUEBA',a) returning id into c;
 insert into public.banca_importaciones(id,cuenta_id,archivo,sha256,solicitud,periodo_desde,periodo_hasta,primera_fecha,ultima_fecha,saldo_inicial,saldo_final,cargos,abonos,movimientos,nuevos,repetidos,creado_por)
  values(imp,c,'prueba.xlsx',repeat('c',64),'{}',f+1,f+1,f+1,f+1,0,100,0,100,1,1,0,a);
 insert into public.banca_movimientos(cuenta_id,fecha,fila_origen,descripcion,referencia,clasificacion,cargo,abono,saldo,huella,importacion_id)
  values(c,f+1,1,'NET PAY PRUEBA','_','PRUEBA',0,100,100,'r1',imp) returning id into m;
 k:=public.conciliar_banca(gen_random_uuid(),array[m],'cobro_tarjeta','cobranza_tarjeta',jsonb_build_array(jsonb_build_object('tipo','venta_dia','id',dia)),'');

 -- La reimportación trae otro importe.
 dias:=jsonb_set(jsonb_set(jsonb_set(dias,'{0,resumen,total}','120'),'{0,resumen,tarjeta}','120'),'{0,desglose}',
  '[{"tipo":"llevadera","pedidos":1,"total":120,"efectivo":0,"tarjeta":120,"en_linea":0,"iva":16.55}]');

 -- 1. Emparejado: no se reemplaza, lo explica con la fecha y nada cambia.
 detalle:=null;
 begin perform public.importar_datos_brutos('prueba.xlsx',dias,pedidos,'[]',true); exception when others then detalle:=sqlerrm; end;
 if detalle is null then raise exception 'FALLÓ: reemplazó un día emparejado en Banca';end if;
 if detalle not like '%emparejados en Banca: 2000-01-02%usa Deshacer%' then raise exception 'FALLÓ: mensaje de día emparejado: %',detalle;end if;
 if (select v.total from public.ventas_dia v where v.id=dia) is distinct from 100 then raise exception 'FALLÓ: el rechazo cambió la venta';end if;

 -- 2. Después de Deshacer, sí se reemplaza: una sola fila, con los importes y el desglose nuevos.
 perform public.anular_conciliacion(k,'Prueba de reimportación');
 detalle:=null;
 begin perform public.importar_datos_brutos('prueba.xlsx',dias,pedidos,'[]',true); exception when others then detalle:=sqlerrm; end;
 if detalle is not null then raise exception 'FALLÓ: no se pudo reimportar después de Deshacer: %',detalle;end if;
 select count(*) into n from public.ventas_dia v where v.sucursal_id=s and v.fecha=f;
 select v.id,v.total,v.tarjeta,i.total_anterior into x from public.ventas_dia v join public.importaciones_ventas i on i.id=v.importacion_id where v.sucursal_id=s and v.fecha=f;
 if n<>1 or x.total<>120 or x.tarjeta<>120 or x.total_anterior is distinct from 100 then raise exception 'FALLÓ: venta reimportada % % % %',n,x.total,x.tarjeta,x.total_anterior;end if;
 if (select string_agg(g.tipo||' '||g.total,',') from public.ventas_dia_desglose g where g.ventas_dia_id=x.id) is distinct from 'llevadera 120.00' then raise exception 'FALLÓ: el desglose anterior no se reemplazó';end if;

 -- 3. El historial de lo deshecho conserva su día, el monto de entonces y el motivo.
 if not exists(select 1 from public.banca_conciliacion_documentos z join public.banca_conciliaciones b on b.id=z.conciliacion_id
  where z.conciliacion_id=k and not z.activa and z.ventas_dia_id=x.id and z.monto=100 and b.motivo_anulacion='Prueba de reimportación') then raise exception 'FALLÓ: se perdió el historial de lo deshecho';end if;

 -- 4. El día reimportado se puede volver a emparejar, con su importe nuevo, y vuelve a quedar protegido.
 k2:=public.conciliar_banca(gen_random_uuid(),array[m],'cobro_tarjeta','cobranza_tarjeta',jsonb_build_array(jsonb_build_object('tipo','venta_dia','id',x.id)),'Diferencia de prueba');
 if (select b.diferencia from public.banca_conciliaciones b where b.id=k2) is distinct from -20 then raise exception 'FALLÓ: diferencia al volver a emparejar';end if;
 detalle:=null;
 begin perform public.importar_datos_brutos('prueba.xlsx',dias,pedidos,'[]',true); exception when others then detalle:=sqlerrm; end;
 if detalle is null or detalle not like '%emparejados en Banca%' then raise exception 'FALLÓ: el día emparejado otra vez no quedó protegido: %',detalle;end if;

 raise exception 'PRUEBAS OK';
end$$;
