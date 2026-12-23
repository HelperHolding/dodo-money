-- Banca: categorizar un cargo crea su pago o gasto en una sola transacción. No modifica conciliaciones anteriores.
-- Ejecutar completo, una sola vez, en el proyecto de dodo-money. O se guarda todo o no se guarda nada.
--  · Si el SQL Editor pide confirmar porque el script puede ser destructivo, es lo esperado: reemplaza una restricción. No borra datos.
--  · Si aparece «lock timeout», alguien estaba usando esas tablas y no se guardó nada: ejecútalo otra vez.
--  · Si aparece «column "proveedor_banco_id" of relation "banca_cuentas" already exists», ya estaba instalado: sigue con la prueba SQL.
begin;
set local lock_timeout='5s';
alter table public.banca_cuentas add column proveedor_banco_id uuid references public.proveedores(id);
alter table public.banca_conciliaciones add column pago_creado_id uuid references public.pagos(id),add column factura_creada_id uuid references public.facturas(id);
alter table public.banca_conciliaciones drop constraint banca_conciliaciones_tipo_check;
alter table public.banca_conciliaciones add constraint banca_conciliaciones_tipo_check check(tipo in ('pago_proveedor','cobro_tarjeta','cobro_rappi','nomina','sin_documento','pago_factura','gasto','comision_bancaria')),
 add constraint banca_conciliaciones_pago_creado check((tipo in ('pago_factura','gasto','comision_bancaria'))=(pago_creado_id is not null)),
 add constraint banca_conciliaciones_factura_creada check((tipo in ('gasto','comision_bancaria'))=(factura_creada_id is not null));
create unique index banca_conciliaciones_pago_unico on public.banca_conciliaciones(pago_creado_id) where pago_creado_id is not null;
create unique index banca_conciliaciones_factura_unica on public.banca_conciliaciones(factura_creada_id) where factura_creada_id is not null;

create function public.categorizar_banca(p_solicitud uuid,p_movimientos uuid[],p_datos jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
<<cat>>
declare previa public.banca_conciliaciones;sol jsonb;categoria text:=p_datos->>'categoria';nota text:=trim(coalesce(p_datos->>'nota',''));
 cta public.banca_cuentas;m public.banca_movimientos;n integer;ncargos integer;ncuentas integer;total numeric;iva numeric:=0;
 proveedor uuid:=nullif(p_datos->>'proveedor','')::uuid;sucursal uuid:=nullif(p_datos->>'sucursal','')::uuid;movimiento_iva uuid:=nullif(p_datos->>'movimiento_iva','')::uuid;
 otro_pago boolean:=coalesce(p_datos->>'otro_pago','false')='true';no_es_factura boolean:=coalesce(p_datos->>'no_es_factura','false')='true';
 cuenta_pl text;concepto text;descripcion text;aplicaciones jsonb;factura uuid;pago uuid;parecido record;referencia text;
begin
 if public.mi_rol()::text is distinct from 'admin' then raise exception 'Solo administración categoriza movimientos bancarios.';end if;
 if p_solicitud is null or coalesce(array_length(p_movimientos,1),0) not between 1 and 2 or categoria is null or categoria not in ('pago_factura','gasto','comision_bancaria') or length(nota)>800 then raise exception 'Revisa los datos del movimiento.';end if;
 sol:=jsonb_build_object('movimientos',(select jsonb_agg(x order by x) from unnest(p_movimientos) x),'datos',p_datos);
 perform pg_advisory_xact_lock(hashtextextended('banca-conciliacion:'||p_solicitud,0));
 select * into previa from public.banca_conciliaciones where id=p_solicitud;
 if found then
  if previa.creado_por<>auth.uid() or previa.solicitud is distinct from sol then raise exception 'La solicitud ya se utilizó con otros datos.';end if;
  if previa.anulada_en is not null then raise exception 'Ese registro ya se deshizo; vuelve a abrir el movimiento.';end if;
  return previa.id;
 end if;

 -- Sin bloquear la llave: importar_banregio liga renglones a estos movimientos con la cuenta ya tomada.
 perform 1 from public.banca_movimientos b where b.id=any(p_movimientos) order by b.id for no key update;
 select count(*),count(*) filter(where b.cargo>0),count(distinct b.cuenta_id),sum(b.cargo) into n,ncargos,ncuentas,total from public.banca_movimientos b where b.id=any(p_movimientos);
 if n<>array_length(p_movimientos,1) then raise exception 'Algún movimiento no existe o está repetido.';end if;
 if ncargos<>n then raise exception 'Solo cargos se registran como pago o gasto.';end if;
 if ncuentas<>1 or (n>1 and categoria<>'comision_bancaria') then raise exception 'Elige un solo movimiento.';end if;
 if exists(select 1 from public.banca_conciliacion_movimientos x where x.movimiento_id=any(p_movimientos) and x.activa) then raise exception 'El movimiento ya está conciliado. Recarga la lista.';end if;
 select b.* into m from public.banca_movimientos b where b.id=any(p_movimientos) order by (b.id=movimiento_iva) nulls first,b.fila_origen limit 1;
 select b.* into cta from public.banca_cuentas b where b.id=m.cuenta_id for update;
 -- Misma regla que Compras: la principal admite todas y Oficina; las demás, solo sus sucursales.
 if categoria<>'pago_factura' and not public.razon_admite_sucursal(cta.rfc,sucursal) then
  if sucursal is null then raise exception 'Elige la sucursal: esta razón social no registra gastos de Oficina.';end if;
  raise exception 'La sucursal no es de la razón social de la cuenta.';
 end if;

 if categoria='comision_bancaria' then
  if n=2 then
   if movimiento_iva is null or not movimiento_iva=any(p_movimientos) then raise exception 'Indica cuál de los dos movimientos es el IVA.';end if;
   if (select count(distinct b.fecha) from public.banca_movimientos b where b.id=any(p_movimientos))<>1 then raise exception 'La comisión y su IVA deben ser del mismo día.';end if;
   select b.cargo into iva from public.banca_movimientos b where b.id=movimiento_iva;
   if iva>total-iva then raise exception 'El IVA no puede ser mayor que la comisión. Revisa cuál es cuál.';end if;
  elsif movimiento_iva is not null then raise exception 'Falta incluir la comisión junto con su IVA.';
  end if;
  proveedor:=coalesce(proveedor,cta.proveedor_banco_id);
  if proveedor is null then raise exception 'Elige el proveedor del banco en tu catálogo.';end if;
  cuenta_pl:='otros';concepto:='comisiones_bancarias';descripcion:='Comisión bancaria';
 elsif categoria='gasto' then
  iva:=coalesce(nullif(p_datos->>'iva','')::numeric,0);cuenta_pl:=p_datos->>'cuenta_pl';descripcion:=trim(coalesce(p_datos->>'concepto',''));
  if cuenta_pl is null or cuenta_pl not in ('repartidores','marketing_agregadores','marketing','renta','servicios','mantenimiento','consumibles_equipo','otros','insumos','inversiones','regalias') then raise exception 'Elige la cuenta del P&L.';end if;
  if length(descripcion) not between 3 and 300 then raise exception 'Escribe el concepto del gasto (3 a 300 caracteres).';end if;
 end if;
 if proveedor is null then raise exception 'Elige el proveedor.';end if;
 if iva<0 or iva<>round(iva,2) or iva>=total then raise exception 'El IVA debe ser menor que el cargo.';end if;

 -- Mismo candado que registrar_pago_simple: Compras y Banca no registran a la vez pagos de un proveedor.
 perform pg_advisory_xact_lock(hashtextextended('pago-proveedor:'||proveedor,0));
 -- Candados. Una comisión del banco se repite a diario, pero solo choca con un pago que nadie ha conciliado.
 select p.id,p.fecha into parecido from public.pagos p where p.proveedor_id=cat.proveedor and p.anulado_en is null and p.forma='transferencia' and p.monto=cat.total
  and (p.rfc_pagador is null or p.rfc_pagador=cta.rfc) and p.fecha between m.fecha-7 and m.fecha+7
  and not exists(select 1 from public.banca_conciliacion_documentos z where z.pago_id=p.id and z.activa) order by abs(p.fecha-m.fecha) limit 1;
 if found then
  if not otro_pago then raise exception using message=format('Ya hay un pago a este proveedor por el mismo monto, del %s. Empareja ese pago o confirma que es otro.',to_char(parecido.fecha,'DD/MM/YYYY')),hint='otro_pago';end if;
  if length(nota)<5 then raise exception 'Escribe una nota que explique por qué es otro pago.';end if;
  nota:=nota||' · Confirmado: es otro pago.';
 end if;
 if categoria='gasto' then
  select f.id into parecido from public.facturas_saldo f where f.proveedor_id=cat.proveedor and f.rfc_receptor=cta.rfc and f.tipo='ingreso' and f.estado::text in ('por_pagar','parcial') and f.saldo=cat.total limit 1;
  if found then
   if not no_es_factura then raise exception using message='Este proveedor tiene una factura pendiente por el mismo monto. Usa «Pago de factura» o confirma que no es esa.',hint='no_es_factura';end if;
   nota:=concat_ws(' · ',nullif(nota,''),'Confirmado: no es la factura pendiente del mismo monto.');
  end if;
 end if;

 if categoria='pago_factura' then
  aplicaciones:=p_datos->'aplicaciones';
  if jsonb_typeof(aplicaciones) is distinct from 'array' or jsonb_array_length(aplicaciones) not between 1 and 200 then raise exception 'Elige al menos una factura.';end if;
  if exists(select 1 from jsonb_to_recordset(aplicaciones) x(monto numeric) where x.monto<>round(x.monto,2)) then raise exception 'El monto de cada factura lleva hasta dos decimales.';end if;
  -- Se bloquean antes de revisar reservas: reservar_boveda también toma la factura.
  perform 1 from public.facturas f where f.id in (select x.factura_id from jsonb_to_recordset(aplicaciones) x(factura_id uuid)) order by f.id for update;
  if exists(select 1 from jsonb_to_recordset(aplicaciones) x(factura_id uuid) left join public.facturas f on f.id=x.factura_id where f.rfc_receptor is distinct from cta.rfc) then raise exception 'Las facturas deben ser de la razón social de la cuenta.';end if;
  if exists(select 1 from jsonb_to_recordset(aplicaciones) x(factura_id uuid) join public.reservas_boveda_saldo r on r.factura_id=x.factura_id where r.anulado_en is null and r.pendiente>0) then raise exception 'Libera la reserva de bóveda antes de pagar por banco.';end if;
  -- Misma cuenta que usa el P&L: la del renglón mayor o, si no trae, la del encabezado. Igual que cuentaDePago en lib/banca/conciliacion.ts.
  select case coalesce(r.cuenta_pl,f.cuenta_pl) when 'renta' then 'renta' when 'servicios' then 'servicios' when 'marketing' then 'marketing' when 'marketing_agregadores' then 'marketing' when 'inversiones' then 'capex' when 'regalias' then 'regalias' else 'proveedores' end
   into concepto from jsonb_to_recordset(aplicaciones) x(factura_id uuid,monto numeric) join public.facturas f on f.id=x.factura_id
    left join lateral (select q.cuenta_pl from public.factura_conceptos q where q.factura_id=f.id and q.importe>0 order by q.importe desc,q.id limit 1) r on true
   order by x.monto desc,f.id limit 1;
 else
  factura:=public.registrar_gasto_manual(jsonb_build_object('rfc_receptor',cta.rfc,'proveedor_id',proveedor,'folio',format('BANCO %s-%s',to_char(m.fecha,'YYYYMMDD'),m.fila_origen),
   'fecha',m.fecha,'vence_el',m.fecha,'subtotal',total-iva,'iva',iva,'retencion_iva',0,'retencion_isr',0,'total',total,'sucursal_id',sucursal,
   'renglones',jsonb_build_array(jsonb_build_object('descripcion',descripcion,'importe',total-iva,'cuenta_pl',cuenta_pl))));
  -- La comisión es del mes en que se cobró, aunque las facturas de ese proveedor cubran otro mes.
  if categoria='comision_bancaria' then update public.facturas set cubre_desde=date_trunc('month',m.fecha)::date,cubre_hasta=(date_trunc('month',m.fecha)+interval '1 month - 1 day')::date where id=factura;end if;
  aplicaciones:=jsonb_build_array(jsonb_build_object('factura_id',factura,'monto',total));
  concepto:=coalesce(concepto,case cuenta_pl when 'renta' then 'renta' when 'servicios' then 'servicios' when 'marketing' then 'marketing' when 'marketing_agregadores' then 'marketing' when 'inversiones' then 'capex' when 'regalias' then 'regalias' else 'proveedores' end);
 end if;

 referencia:=case when length(trim(m.referencia))>=3 then trim(m.referencia) else format('Banregio %s · fila %s',to_char(m.fecha,'DD/MM/YYYY'),m.fila_origen) end;
 pago:=public.registrar_pago(proveedor,m.fecha,total,'transferencia','Banregio ••'||right(cta.numero,4),referencia,null,aplicaciones,
  case when not public.es_dia_de_pago(m.fecha) then 'Movimiento bancario del '||to_char(m.fecha,'DD/MM/YYYY') end);
 update public.pagos set origen_fondos='transferencia',rfc_pagador=cta.rfc,solicitud_id=p_solicitud,solicitud_datos=sol where id=pago;
 insert into public.banca_conciliaciones(id,cuenta_id,tipo,concepto,nota,monto_movimientos,monto_documentos,diferencia,solicitud,creado_por,pago_creado_id,factura_creada_id)
  values(p_solicitud,cta.id,categoria,concepto,nota,-total,-total,0,sol,auth.uid(),pago,factura);
 insert into public.banca_conciliacion_movimientos(conciliacion_id,movimiento_id) select p_solicitud,x from unnest(p_movimientos) x;
 insert into public.banca_conciliacion_documentos(conciliacion_id,tipo_documento,pago_id,monto) values(p_solicitud,'pago',pago,-total);
 if categoria='comision_bancaria' then update public.banca_cuentas set proveedor_banco_id=proveedor where id=cta.id and proveedor_banco_id is distinct from proveedor;end if;
 return p_solicitud;
end$$;

-- Un pago ligado a un movimiento bancario se deshace desde Banca.
create or replace function public.anular_pago(p_id uuid,p_motivo text) returns void language plpgsql security definer set search_path=public as $$
begin
 perform exigir_admin_compras();
 if coalesce(trim(p_motivo),'')='' then raise exception 'Escribe el motivo de la anulación';end if;
 perform 1 from pagos where id=p_id for update;
 if exists(select 1 from banca_conciliacion_documentos z where z.pago_id=p_id and z.activa) then raise exception 'Este pago está ligado a un movimiento bancario. Ábrelo en Banca y usa Deshacer.';end if;
 update pagos set anulado_por=auth.uid(),anulado_en=now(),motivo_anulacion=trim(p_motivo) where id=p_id and anulado_en is null;
 if not found then raise exception 'El pago no existe o ya estaba anulado';end if;
 perform actualizar_estado_factura(a.factura_id) from pago_aplicaciones a where a.pago_id=p_id;
end$$;

create or replace function public.anular_conciliacion(p_id uuid,p_motivo text) returns void language plpgsql security definer set search_path='' as $$
declare motivo text:=trim(coalesce(p_motivo,''));c public.banca_conciliaciones;
begin
 if public.mi_rol()::text is distinct from 'admin' then raise exception 'Solo administración anula conciliaciones.';end if;
 if length(motivo) not between 5 and 1000 then raise exception 'Escribe el motivo de la anulación (5 a 1,000 caracteres).';end if;
 select * into c from public.banca_conciliaciones where id=p_id and anulada_en is null for update;
 if not found then raise exception 'La conciliación no existe o ya está anulada.';end if;
 update public.banca_conciliaciones set anulada_en=now(),anulada_por=auth.uid(),motivo_anulacion=motivo where id=p_id;
 update public.banca_conciliacion_movimientos set activa=false where conciliacion_id=p_id;
 update public.banca_conciliacion_documentos set activa=false where conciliacion_id=p_id;
 if c.pago_creado_id is not null then perform public.anular_pago(c.pago_creado_id,motivo);end if;
 -- Si ya se convirtió a CFDI, el documento fiscal se conserva por pagar.
 if exists(select 1 from public.facturas f where f.id=c.factura_creada_id and f.origen='manual' and f.estado<>'cancelada') then perform public.cancelar_factura(c.factura_creada_id,motivo);end if;
end$$;

-- Compras no repite un pago que Banca ya creó. La envoltura anterior conserva todas sus revisiones.
alter function public.registrar_pago_simple(jsonb) rename to registrar_pago_simple_razon;
revoke all on function public.registrar_pago_simple_razon(jsonb) from public,anon,authenticated;
create function public.registrar_pago_simple(p_datos jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare v_fecha date;v_proveedor uuid;
begin
 perform public.exigir_admin_compras();
 if p_datos->>'origen'='transferencia' and jsonb_typeof(p_datos->'aplicaciones')='array' then
  v_proveedor:=nullif(p_datos->>'proveedor','')::uuid;
  -- Mismo candado que categorizar_banca. Sin proveedor no bloquea ni encuentra nada: lo rechaza la función interna.
  perform pg_advisory_xact_lock(hashtextextended('pago-proveedor:'||v_proveedor,0));
  select p.fecha into v_fecha from public.pagos p join public.banca_conciliaciones c on c.pago_creado_id=p.id and c.anulada_en is null
   where p.proveedor_id=v_proveedor and p.anulado_en is null and p.monto=(p_datos->>'monto')::numeric
   and p.fecha between (p_datos->>'fecha')::date-7 and (p_datos->>'fecha')::date+7
   and exists(select 1 from jsonb_to_recordset(p_datos->'aplicaciones') x(factura_id uuid) join public.facturas f on f.id=x.factura_id where f.rfc_receptor=p.rfc_pagador)
   and not exists(select 1 from public.pagos y where y.solicitud_id=nullif(p_datos->>'solicitud','')::uuid) limit 1;
  if found then
   if coalesce(p_datos->>'otro_pago','false')<>'true' then raise exception using message=format('Banca ya registró un pago a este proveedor por el mismo monto, del %s.',to_char(v_fecha,'DD/MM/YYYY')),hint='otro_pago';end if;
   if length(trim(coalesce(p_datos->>'nota_otro_pago','')))<5 then raise exception 'Escribe una nota que explique por qué es otro pago.';end if;
  end if;
 end if;
 return public.registrar_pago_simple_razon(p_datos);
end$$;
revoke all on function public.categorizar_banca(uuid,uuid[],jsonb),public.registrar_pago_simple(jsonb) from public,anon;
grant execute on function public.categorizar_banca(uuid,uuid[],jsonb),public.registrar_pago_simple(jsonb) to authenticated;
commit;
