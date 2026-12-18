-- Correr completo después de 20261218150000_nomina_aguinaldo.sql, en el proyecto de dodo-money.
-- Termina en el ERROR intencional «PRUEBAS OK», que revierte todo (no deja pagos ni archivos de prueba).
-- Necesita un admin y un corporativo activos, una persona en Personal y una razón social activa.
do $$
declare a uuid; c uuid; per uuid; rfc_pago text; v_id uuid; anio int := extract(year from hoy_mx())::int;
  ruta text := 'aguinaldo/' || extract(year from hoy_mx())::int || '/00000000-0000-0000-0000-00000000a6a1.pdf';
begin
  select id into a from perfiles where activo and rol::text = 'admin' limit 1;
  select id into c from perfiles where activo and rol::text = 'corporativo' limit 1;
  select id into per from personal order by codigo limit 1;
  select rfc into rfc_pago from razones_sociales where activa order by principal desc limit 1;
  if a is null or c is null or per is null or rfc_pago is null then raise exception 'FALTAN DATOS: admin, corporativo, una persona en Personal y una razón social activa.'; end if;
  if not exists (select 1 from storage.buckets where id = 'nomina-comprobantes' and not public) then raise exception 'FALLÓ: no existe el bucket privado nomina-comprobantes'; end if;
  insert into storage.objects (bucket_id, name) values ('nomina-comprobantes', ruta);

  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  begin
    perform registrar_pago_nomina('aguinaldo', anio, per, rfc_pago, 100, hoy_mx(), 'PRUEBA-AGUINALDO', ruta);
    raise exception 'FALLÓ: corporativo registró';
  exception when others then
    if sqlerrm <> 'Solo administración registra o anula pagos de nómina.' then raise; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  v_id := registrar_pago_nomina('aguinaldo', anio, per, rfc_pago, 100.5, hoy_mx(), 'PRUEBA-AGUINALDO', ruta);
  if not exists (select 1 from nomina_pagos where id = v_id and creado_por = a and monto = 100.5 and personal_id = per and empresa_rfc = rfc_pago) then raise exception 'FALLÓ: registro como admin'; end if;
  begin
    perform registrar_pago_nomina('aguinaldo', anio, per, rfc_pago, 1, hoy_mx(), ' prueba-aguinaldo ', ruta);
    raise exception 'FALLÓ: aceptó la misma referencia dos veces';
  exception when others then
    if sqlerrm <> 'Esa referencia ya está registrada para esta razón social.' then raise; end if;
  end;
  begin
    perform registrar_pago_nomina('aguinaldo', anio, per, rfc_pago, 1, hoy_mx() + 1, 'PRUEBA-2', ruta);
    raise exception 'FALLÓ: aceptó fecha futura';
  exception when others then
    if sqlerrm <> 'La fecha del pago no puede ser futura.' then raise; end if;
  end;
  begin
    perform registrar_pago_nomina('aguinaldo', anio, per, rfc_pago, 1, hoy_mx(), 'PRUEBA-3', 'aguinaldo/' || anio || '/00000000-0000-0000-0000-00000000a6a9.pdf');
    raise exception 'FALLÓ: aceptó un comprobante que no se subió';
  exception when others then
    if sqlerrm <> 'No se encontró el comprobante subido.' then raise; end if;
  end;
  perform anular_pago_nomina(v_id, 'Prueba de anulación');
  if not exists (select 1 from nomina_pagos where id = v_id and anulado_en is not null and anulado_por = a) then raise exception 'FALLÓ: anulación'; end if;

  raise exception 'PRUEBAS OK';
end $$;
