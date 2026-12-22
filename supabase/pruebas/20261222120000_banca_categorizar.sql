-- Ejecutar completo después de 20261222120000_banca_categorizar.sql. PRUEBAS OK revierte los datos mediante un ERROR intencional.
-- Usa un admin activo y la razón social principal. El proveedor, la cuenta y los movimientos son de prueba y también se revierten.
-- Lo primero que revisa es que sea el proyecto de dodo-money y que la migración esté instalada; si no, lo dice y no toca nada.
-- Si aparece FALLÓ o FALTAN DATOS tampoco se guarda nada: copia el mensaje completo. Si menciona «lock timeout», solo ejecútala otra vez.
do $$
declare a uuid; empresa text; prov uuid:=gen_random_uuid(); c uuid; imp uuid:=gen_random_uuid(); num text; m1 uuid; m2 uuid; m3 uuid;
 f date; k uuid; g uuid; factura uuid; x record; ok boolean; detalle text; paso text; concepto text; anteriores text;
begin
 if to_regprocedure('public.categorizar_banca(uuid,uuid[],jsonb)') is null or to_regprocedure('public.registrar_pago_simple_razon(jsonb)') is null
  or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='perfiles' and column_name='id') then
  raise exception 'Este no es el proyecto de dodo-money o falta la migración 20261222120000.';end if;
 perform set_config('lock_timeout','5s',true);
 f:=public.hoy_mx()-1;
 select p.id into a from public.perfiles p where p.rol::text='admin' and p.activo and not p.debe_cambiar_contrasena limit 1;
 if a is null then raise exception 'FALTAN DATOS: un usuario administrador activo y sin contraseña temporal pendiente.';end if;
 select e.rfc into empresa from public.razones_sociales e where e.principal and e.activa;
 if empresa is null then raise exception 'FALTAN DATOS: una razón social principal activa.';end if;

 begin
  paso:='preparación de datos de prueba';
  perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
  -- Proveedor y cuenta propios: ningún candado ni folio depende de lo que ya existe.
  loop
   num:='ZZP990101'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,3));
   exit when not exists(select 1 from public.proveedores v where v.rfc=num);
  end loop;
  -- Sus facturas cubren el mes anterior: el gasto debe respetarlo y la comisión no.
  insert into public.proveedores(id,rfc,razon_social,regimen_fiscal,cubre_inicio) values(prov,num,'PRUEBA BANCA (se revierte)','601','anteriores');
  loop
   num:='99'||lpad(floor(random()*10000000000)::bigint::text,10,'0');
   exit when not exists(select 1 from public.banca_cuentas b where b.numero=num or b.clabe='058999'||num);
  end loop;
  insert into public.banca_cuentas(banco,numero,clabe,rfc,moneda,titular_fuente,creado_por) values('banregio',num,'058999'||num,empresa,'MXN','PRUEBA',a) returning id into c;
  insert into public.banca_importaciones(id,cuenta_id,archivo,sha256,solicitud,periodo_desde,periodo_hasta,primera_fecha,ultima_fecha,saldo_inicial,saldo_final,cargos,abonos,movimientos,nuevos,repetidos,creado_por)
   values(imp,c,'prueba.xlsx',repeat('b',64),'{}',f,f,f,f,111.6,0,111.6,0,3,3,0,a);
  insert into public.banca_movimientos(cuenta_id,fecha,fila_origen,descripcion,referencia,clasificacion,cargo,abono,saldo,huella,importacion_id) values(c,f,1,'*Com. SPEI','_','PRUEBA',10,0,101.6,'p1',imp) returning id into m1;
  insert into public.banca_movimientos(cuenta_id,fecha,fila_origen,descripcion,referencia,clasificacion,cargo,abono,saldo,huella,importacion_id) values(c,f,2,'*IVA de Com. SPEI','_','PRUEBA',1.6,0,100,'p2',imp) returning id into m2;
  insert into public.banca_movimientos(cuenta_id,fecha,fila_origen,descripcion,referencia,clasificacion,cargo,abono,saldo,huella,importacion_id) values(c,f,3,'SPEI PRUEBA','_','PRUEBA',100,0,0,'p3',imp) returning id into m3;

  paso:='1. comisión con su IVA';
  k:=public.categorizar_banca(gen_random_uuid(),array[m1,m2],jsonb_build_object('categoria','comision_bancaria','movimiento_iva',m2,'proveedor',prov));
  select d.subtotal,d.iva,d.total,d.estado::text as estado,d.cubre_desde,d.cubre_hasta,p.monto,p.rfc_pagador,b.proveedor_banco_id as banco into x
   from public.banca_conciliaciones z join public.facturas d on d.id=z.factura_creada_id join public.pagos p on p.id=z.pago_creado_id join public.banca_cuentas b on b.id=z.cuenta_id where z.id=k;
  if x.subtotal is distinct from 10 or x.iva is distinct from 1.6 or x.total is distinct from 11.6 or x.estado is distinct from 'pagada' or x.monto is distinct from 11.6 or x.rfc_pagador is distinct from empresa or x.banco is distinct from prov then
   raise exception 'FALLÓ: comisión %',x;end if;
  if x.cubre_desde is distinct from date_trunc('month',f)::date or x.cubre_hasta is distinct from (date_trunc('month',f)+interval '1 month - 1 day')::date then
   raise exception 'FALLÓ: la comisión no cubre el mes de su movimiento: % a %',x.cubre_desde,x.cubre_hasta;end if;

  paso:='2. gasto, candados y deshacer';
  g:=public.categorizar_banca(gen_random_uuid(),array[m3],jsonb_build_object('categoria','gasto','proveedor',prov,'cuenta_pl','servicios','concepto','Prueba'));
  select z.factura_creada_id,z.pago_creado_id into x from public.banca_conciliaciones z where z.id=g;
  factura:=x.factura_creada_id;
  if (select d.cubre_hasta from public.facturas d where d.id=factura) is distinct from date_trunc('month',f)::date-1 then raise exception 'FALLÓ: el gasto no siguió la regla de cobertura del proveedor';end if;
  ok:=false; detalle:='no dio error'; begin perform public.anular_pago(x.pago_creado_id,'Prueba desde Compras'); exception when others then ok:=sqlerrm like '%Banca%'; detalle:=sqlerrm; end;
  if not ok then raise exception 'FALLÓ: Compras anuló un pago ligado al banco · %',detalle;end if;
  ok:=false; detalle:='no dio error'; begin perform public.registrar_pago_simple(jsonb_build_object('solicitud',gen_random_uuid(),'proveedor',prov,'fecha',f,'monto',100,'origen','transferencia','aplicaciones',jsonb_build_array(jsonb_build_object('factura_id',factura,'monto',100))));
   exception when others then ok:=sqlerrm like 'Banca ya registró%'; detalle:=sqlerrm; end;
  if not ok then raise exception 'FALLÓ: Compras no avisó del pago que Banca ya registró · %',detalle;end if;
  perform public.anular_conciliacion(g,'Prueba de deshacer');
  select d.estado::text as estado,p.anulado_en into x from public.banca_conciliaciones z join public.facturas d on d.id=z.factura_creada_id join public.pagos p on p.id=z.pago_creado_id where z.id=g;
  if x.estado is distinct from 'cancelada' or x.anulado_en is null or not exists(select 1 from public.banca_por_conciliar where id=m3) then raise exception 'FALLÓ: deshacer';end if;

  paso:='3. abono a una factura existente';
  factura:=public.registrar_gasto_manual(jsonb_build_object('rfc_receptor',empresa,'proveedor_id',prov,'folio','PRUEBA-BANCA','fecha',f,'subtotal',150,'iva',0,'retencion_iva',0,'retencion_isr',0,'total',150,
   'renglones',jsonb_build_array(jsonb_build_object('descripcion','Prueba','importe',150,'cuenta_pl','renta'))));
  k:=public.categorizar_banca(gen_random_uuid(),array[m3],jsonb_build_object('categoria','pago_factura','proveedor',prov,'aplicaciones',jsonb_build_array(jsonb_build_object('factura_id',factura,'monto',100))));
  if public.saldo_factura(factura) is distinct from 50 then raise exception 'FALLÓ: abono a factura, saldo %',public.saldo_factura(factura);end if;
  -- La cuenta está solo en el renglón, como la guarda «Gasto sin CFDI».
  select z.concepto into concepto from public.banca_conciliaciones z where z.id=k;
  if concepto is distinct from 'renta' then raise exception 'FALLÓ: concepto de flujo %, debía ser renta',concepto;end if;

  paso:='4. permisos';
  if has_function_privilege('anon','public.categorizar_banca(uuid,uuid[],jsonb)','execute') or has_function_privilege('anon','public.registrar_pago_simple(jsonb)','execute')
   or has_function_privilege('authenticated','public.registrar_pago_simple_razon(jsonb)','execute') or not has_function_privilege('authenticated','public.categorizar_banca(uuid,uuid[],jsonb)','execute')
   or not has_function_privilege('authenticated','public.registrar_pago_simple(jsonb)','execute') then raise exception 'FALLÓ: permisos de las funciones';end if;
  perform set_config('request.jwt.claims',json_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
  ok:=false; detalle:='no dio error'; begin perform public.categorizar_banca(gen_random_uuid(),array[m3],'{"categoria":"gasto"}'); exception when others then ok:=sqlerrm like 'Solo administración%'; detalle:=sqlerrm; end;
  if not ok then raise exception 'FALLÓ: categorizó sin ser admin · %',detalle;end if;
 exception when others then
  if sqlerrm like 'FALLÓ:%' then raise;end if;
  raise exception 'FALLÓ: % · %',paso,sqlerrm;
 end;
 perform set_config('request.jwt.claims','',true);

 -- Informativo (datos reales): conciliaciones anteriores que siguen activas con un pago ya anulado.
 select string_agg(to_char(p.fecha,'DD/MM/YYYY')||' '||v.razon_social||' $'||p.monto,', ' order by p.fecha) into anteriores
  from public.banca_conciliacion_documentos z join public.pagos p on p.id=z.pago_id join public.proveedores v on v.id=p.proveedor_id where z.activa and p.anulado_en is not null;
 raise exception 'PRUEBAS OK%',coalesce(' · Revisar conciliaciones con pago anulado: '||anteriores,'');
end$$;
