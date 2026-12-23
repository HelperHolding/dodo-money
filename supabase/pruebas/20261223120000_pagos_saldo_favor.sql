-- Ejecutar completo después de 20261223120000_pagos_saldo_favor.sql y antes de publicar las pantallas. PRUEBAS OK revierte los datos mediante un ERROR intencional.
-- Usa un admin activo y la razón social principal con su cuenta bancaria configurada. El proveedor, los gastos, la cuenta y el movimiento son de prueba y también se revierten.
-- Lo primero que revisa es que sea el proyecto de dodo-money y que la migración esté instalada; si no, lo dice y no toca nada.
-- Si aparece FALLÓ o FALTAN DATOS tampoco se guarda nada: copia el mensaje completo. Si menciona «lock timeout», solo ejecútala otra vez.
do $$
declare a uuid; empresa text; banco text; terminacion text; prov uuid:=gen_random_uuid(); c uuid; imp uuid:=gen_random_uuid(); num text; m uuid;
 f date; pago_ant uuid; g1 uuid; g2 uuid; rec uuid; ap uuid; k uuid; x record; r jsonb; ok boolean; detalle text; paso text; fn text;
begin
 if to_regprocedure('public.categorizar_banca(uuid,uuid[],jsonb)') is null
  or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='perfiles' and column_name='id') then
  raise exception 'Este no es el proyecto de dodo-money o falta la migración 20261222120000.';end if;
 if to_regprocedure('public.aplicar_saldo(uuid,text,uuid,uuid,numeric,date)') is null or to_regprocedure('public.buscar_pagos(jsonb,integer)') is null then
  raise exception 'FALLÓ: 1. falta la migración 20261223120000_pagos_saldo_favor.';end if;
 if exists(select 1 from public.pagos p where p.a_favor<>0) then
  raise exception 'FALLÓ: 1. ya hay pagos con saldo a favor. Esta prueba va justo después de la migración, antes de registrar anticipos.';end if;
 perform set_config('lock_timeout','5s',true);
 f:=public.hoy_mx()-1;
 select p.id into a from public.perfiles p where p.rol::text='admin' and p.activo and not p.debe_cambiar_contrasena limit 1;
 if a is null then raise exception 'FALTAN DATOS: un usuario administrador activo y sin contraseña temporal pendiente.';end if;
 select e.rfc,e.cuenta_banco,e.cuenta_terminacion into empresa,banco,terminacion from public.razones_sociales e where e.principal and e.activa;
 if empresa is null then raise exception 'FALTAN DATOS: una razón social principal activa.';end if;
 if banco is null or terminacion is null then raise exception 'FALTAN DATOS: la cuenta bancaria de la razón social principal (Razones sociales).';end if;

 begin
  paso:='preparación de datos de prueba';
  perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
  -- Proveedor y cuenta propios: ningún candado ni folio depende de lo que ya existe.
  loop
   num:='ZZP990101'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,3));
   exit when not exists(select 1 from public.proveedores v where v.rfc=num);
  end loop;
  insert into public.proveedores(id,rfc,razon_social,regimen_fiscal) values(prov,num,'PRUEBA SALDO (se revierte)','601');

  paso:='2. anticipo';
  pago_ant:=public.registrar_pago_con_saldo(jsonb_build_object('solicitud',gen_random_uuid(),'proveedor',prov,'empresa',empresa,'fecha',f,'monto',100,'a_favor',100,'origen','transferencia',
   'referencia','PRUEBA-ANTICIPO','comprobante','prueba/comprobante.pdf','aplicaciones','[]'::jsonb,'motivo_anticipo','Prueba de anticipo','motivo','Prueba'));
  select s.disponible,s.anticipo as es_anticipo into x from public.saldos_favor s where s.origen='pago' and s.id=pago_ant;
  if x.disponible is distinct from 100 or x.es_anticipo is distinct from true then raise exception 'FALLÓ: 2. el anticipo no quedó con $100 disponibles: %',x;end if;

  paso:='3. aplicar el anticipo a un gasto';
  g1:=public.registrar_gasto_manual(jsonb_build_object('rfc_receptor',empresa,'proveedor_id',prov,'folio','PRUEBA-SALDO-1','fecha',f,'subtotal',60,'iva',0,'retencion_iva',0,'retencion_isr',0,'total',60,
   'renglones',jsonb_build_array(jsonb_build_object('descripcion','Prueba','importe',60,'cuenta_pl','servicios'))));
  g2:=public.registrar_gasto_manual(jsonb_build_object('rfc_receptor',empresa,'proveedor_id',prov,'folio','PRUEBA-SALDO-2','fecha',f,'subtotal',60,'iva',0,'retencion_iva',0,'retencion_isr',0,'total',60,
   'renglones',jsonb_build_array(jsonb_build_object('descripcion','Prueba','importe',60,'cuenta_pl','servicios'))));
  perform public.aplicar_saldo(gen_random_uuid(),'pago',pago_ant,g1,60,f);
  if (select d.estado::text from public.facturas d where d.id=g1) is distinct from 'pagada' then raise exception 'FALLÓ: 3. el gasto no quedó pagado';end if;
  if (select s.disponible from public.saldos_favor s where s.origen='pago' and s.id=pago_ant) is distinct from 40 then raise exception 'FALLÓ: 3. el anticipo no quedó con $40 disponibles';end if;
  ok:=false; detalle:='no dio error'; begin perform public.aplicar_saldo(gen_random_uuid(),'pago',pago_ant,g2,50,f); exception when others then ok:=sqlerrm like '%solo tiene $40.00%'; detalle:=sqlerrm; end;
  if not ok then raise exception 'FALLÓ: 3. se aplicó más de lo disponible · %',detalle;end if;

  paso:='4. anular el anticipo';
  perform public.anular_pago(pago_ant,'Prueba de anular');
  if (select d.estado::text from public.facturas d where d.id=g1) is distinct from 'por_pagar' then raise exception 'FALLÓ: 4. al anular el pago el gasto no volvió a por pagar';end if;

  paso:='5. saldo reconocido';
  rec:=public.registrar_saldo_reconocido(jsonb_build_object('solicitud',gen_random_uuid(),'proveedor',prov,'empresa',empresa,'fecha',f,'monto',25,'motivo','Prueba de saldo','referencia','PRUEBA-NC','documento','prueba/documento.pdf'));
  ap:=public.aplicar_saldo(gen_random_uuid(),'reconocido',rec,g1,25,f);
  if public.saldo_factura(g1) is distinct from 35 then raise exception 'FALLÓ: 5. el saldo reconocido no bajó el adeudo: %',public.saldo_factura(g1);end if;
  ok:=false; detalle:='no dio error'; begin perform public.anular_saldo_reconocido(rec,'Prueba de anular'); exception when others then ok:=sqlerrm like 'Primero quita%'; detalle:=sqlerrm; end;
  if not ok then raise exception 'FALLÓ: 5. se anuló un saldo que seguía aplicado · %',detalle;end if;
  perform public.quitar_saldo_aplicado(ap,'Prueba de quitar');
  perform public.anular_saldo_reconocido(rec,'Prueba de anular');
  if public.saldo_factura(g1) is distinct from 60 or exists(select 1 from public.saldos_favor s where s.id=rec) then raise exception 'FALLÓ: 5. quitar y anular no dejó todo como antes';end if;

  paso:='6. anticipo desde Banca y deshacer';
  loop
   num:='99'||lpad(floor(random()*10000000000)::bigint::text,10,'0');
   exit when not exists(select 1 from public.banca_cuentas b where b.numero=num or b.clabe='058999'||num);
  end loop;
  insert into public.banca_cuentas(banco,numero,clabe,rfc,moneda,titular_fuente,creado_por) values('banregio',num,'058999'||num,empresa,'MXN','PRUEBA',a) returning id into c;
  insert into public.banca_importaciones(id,cuenta_id,archivo,sha256,solicitud,periodo_desde,periodo_hasta,primera_fecha,ultima_fecha,saldo_inicial,saldo_final,cargos,abonos,movimientos,nuevos,repetidos,creado_por)
   values(imp,c,'prueba.xlsx',repeat('c',64),'{}',f,f,f,f,70,0,70,0,1,1,0,a);
  insert into public.banca_movimientos(cuenta_id,fecha,fila_origen,descripcion,referencia,clasificacion,cargo,abono,saldo,huella,importacion_id) values(c,f,1,'SPEI PRUEBA','_','PRUEBA',70,0,0,'p1',imp) returning id into m;
  k:=public.categorizar_banca(gen_random_uuid(),array[m],jsonb_build_object('categoria','anticipo','proveedor',prov,'motivo_anticipo','Prueba de anticipo'));
  select z.tipo,z.factura_creada_id,p.a_favor,p.monto,p.rfc_pagador,p.motivo_anticipo,p.id as pago into x from public.banca_conciliaciones z join public.pagos p on p.id=z.pago_creado_id where z.id=k;
  if x.tipo is distinct from 'anticipo' or x.factura_creada_id is not null or x.a_favor is distinct from 70 or x.monto is distinct from 70 or x.rfc_pagador is distinct from empresa or x.motivo_anticipo is distinct from 'Prueba de anticipo' then
   raise exception 'FALLÓ: 6. anticipo desde Banca %',x;end if;
  perform public.anular_conciliacion(k,'Prueba de deshacer');
  if (select p.anulado_en from public.pagos p where p.id=x.pago) is null or not exists(select 1 from public.banca_por_conciliar b where b.id=m) then raise exception 'FALLÓ: 6. deshacer no anuló el pago o no soltó el movimiento';end if;

  paso:='7. búsqueda de pagos';
  r:=public.buscar_pagos(jsonb_build_object('q','PRUEBA SALDO','proveedor',prov),1);
  if (r->>'total')::integer is distinct from 2 then raise exception 'FALLÓ: 7. la búsqueda debía encontrar 2 pagos: %',r;end if;

  paso:='8. permisos';
  foreach fn in array array['registrar_pago_con_saldo(jsonb)','registrar_saldo_reconocido(jsonb)','aplicar_saldo(uuid,text,uuid,uuid,numeric,date)','quitar_saldo_aplicado(uuid,text)',
   'anular_saldo_reconocido(uuid,text)','buscar_pagos(jsonb,integer)','categorizar_banca(uuid,uuid[],jsonb)'] loop
   if has_function_privilege('anon','public.'||fn,'execute') or not has_function_privilege('authenticated','public.'||fn,'execute') then raise exception 'FALLÓ: 8. permisos de %',fn;end if;
  end loop;
  foreach fn in array array['registrar_pago_favor(uuid,date,numeric,text,text,text,text,jsonb,text,numeric)','registrar_pago(uuid,date,numeric,text,text,text,text,jsonb,text)','validar_orden_anticipo(uuid,uuid,text)'] loop
   if has_function_privilege('anon','public.'||fn,'execute') or has_function_privilege('authenticated','public.'||fn,'execute') then raise exception 'FALLÓ: 8. % no debe poder llamarse desde la app',fn;end if;
  end loop;
  perform set_config('request.jwt.claims',json_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
  ok:=false; detalle:='no dio error'; begin perform public.registrar_pago_con_saldo('{}'); exception when others then ok:=sqlerrm like 'Solo un administrador%'; detalle:=sqlerrm; end;
  if not ok then raise exception 'FALLÓ: 8. un usuario sin perfil pudo registrar un pago · %',detalle;end if;
  ok:=false; detalle:='no dio error'; begin perform public.buscar_pagos('{}',1); exception when others then ok:=sqlerrm like 'Sin permiso%'; detalle:=sqlerrm; end;
  if not ok then raise exception 'FALLÓ: 8. un usuario sin perfil pudo consultar pagos · %',detalle;end if;
 exception when others then
  if sqlerrm like 'FALLÓ:%' then raise;end if;
  raise exception 'FALLÓ: % · %',paso,sqlerrm;
 end;
 perform set_config('request.jwt.claims','',true);
 raise exception 'PRUEBAS OK';
end$$;
