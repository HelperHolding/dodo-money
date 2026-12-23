-- Facturas de proveedor en moneda extranjera (p. ej. LOSEMEX en USD).
-- Los montos de la factura (subtotal, IVA, total, conceptos) siguen en pesos: el XML se convierte con su TipoCambio
-- y se redondea a centavos al subirlo. Saldos, pagos, programación, Por pagar, P&L y CAPEX no cambian.
-- Se guarda lo que dice el CFDI: moneda, tipo de cambio y total en esa moneda, para mostrarlo junto al importe en pesos.
begin;
-- La vista se bloquea antes de su tabla: una lectura normal toma los bloqueos en ese orden.
set local lock_timeout = '5s';
lock table public.facturas_saldo, public.facturas in access exclusive mode nowait;

-- El CHECK original (0013) solo dejaba 'MXN'. Se busca por su definición para no depender del nombre generado.
do $$ declare c text; begin
 for c in select conname from pg_constraint
   where conrelid='public.facturas'::regclass and contype='c' and pg_get_constraintdef(oid) ~ 'moneda\s*=\s*''MXN''::text\)+$'
 loop execute format('alter table public.facturas drop constraint %I', c); end loop;
end $$;

alter table public.facturas
 add column tipo_cambio numeric(18,6) not null default 1,
 add column total_moneda numeric(14,2),
 add constraint facturas_moneda_valida check (moneda ~ '^[A-Z]{3}$' and moneda <> 'XXX'),
 add constraint facturas_tipo_cambio_valido check (tipo_cambio > 0 and (moneda <> 'MXN' or tipo_cambio = 1)),
 add constraint facturas_total_moneda_extranjera check (moneda = 'MXN' or (total_moneda is not null and total_moneda >= 0));

comment on column public.facturas.tipo_cambio is 'TipoCambio del CFDI (1 en MXN). Los montos de la factura ya están en pesos.';
comment on column public.facturas.total_moneda is 'Total del CFDI en su moneda original; null en facturas en pesos.';

-- CREATE VIEW fija las columnas de f.*: añadir las nuevas al final sin alterar su orden ni los cálculos actuales.
do $$ declare definicion text; begin
 definicion:=pg_get_viewdef('public.facturas_saldo'::regclass,true);
 definicion:=regexp_replace(definicion,';\s*$','');
 execute 'create or replace view public.facturas_saldo with(security_invoker=true) as select v.*, f.tipo_cambio, f.total_moneda from ('||definicion||') v join public.facturas f on f.id=v.id';
end $$;

-- Igual que en 0068, pero acepta otra moneda: exige tipo de cambio y que el total en pesos cuadre con él.
create or replace function registrar_factura(p_cfdi jsonb, p_alta_proveedor boolean, p_xml text, p_pdf text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  e public.razones_sociales; v_prov proveedores; v_id uuid; v_previa facturas; v_fecha date := (p_cfdi->>'fecha')::date;
  v_metodo text := nullif(p_cfdi->>'metodo_pago', '');
  v_moneda text := upper(coalesce(nullif(trim(p_cfdi->>'moneda'), ''), 'MXN'));
  v_tc numeric := 1; v_total_moneda numeric;
begin
  perform exigir_admin_compras();
  select * into e from public.razones_sociales where rfc=upper(p_cfdi->>'rfc_receptor') and activa;
  if not found then raise exception 'El RFC receptor no está registrado como razón social activa del grupo.'; end if;
  if upper(p_cfdi->>'rfc_receptor') <> e.rfc then
    raise exception 'La factura es para el RFC %, no para % (%).', p_cfdi->>'rfc_receptor', e.razon_social, e.rfc;
  end if;
  select * into v_previa from facturas where uuid = upper(p_cfdi->>'uuid');
  if found then
    raise exception 'Esta factura ya se registró el % (folio %).', to_char(v_previa.creado_en at time zone 'America/Mexico_City', 'DD/MM/YYYY'), coalesce(v_previa.serie || '-', '') || coalesce(v_previa.folio, v_previa.uuid);
  end if;
  if v_moneda !~ '^[A-Z]{3}$' or v_moneda = 'XXX' then raise exception 'La moneda de la factura (%) no es válida.', v_moneda; end if;
  if v_moneda <> 'MXN' then
    v_tc := nullif(p_cfdi->>'tipo_cambio', '')::numeric;
    v_total_moneda := nullif(p_cfdi->>'total_moneda', '')::numeric;
    if v_tc is null or v_tc <= 0 then raise exception 'La factura está en % y no trae tipo de cambio (TipoCambio).', v_moneda; end if;
    if v_total_moneda is null or abs(round(v_total_moneda * v_tc, 2) - (p_cfdi->>'total')::numeric) > 0.01 then
      raise exception 'El total en pesos (%) no corresponde a % % con tipo de cambio %.', p_cfdi->>'total', v_moneda, v_total_moneda, v_tc;
    end if;
  end if;

  select * into v_prov from proveedores where rfc = upper(p_cfdi->>'rfc_emisor');
  if not found then
    if not p_alta_proveedor then raise exception 'El proveedor con RFC % no está en la cartera.', p_cfdi->>'rfc_emisor'; end if;
    insert into proveedores (razon_social, rfc, regimen_fiscal)
    values (coalesce(nullif(trim(p_cfdi->>'nombre_emisor'), ''), upper(p_cfdi->>'rfc_emisor')), upper(p_cfdi->>'rfc_emisor'),
            case when p_cfdi->>'regimen_emisor' ~ '^6[0-9]{2}$' then p_cfdi->>'regimen_emisor' else '601' end)
    returning * into v_prov;
  end if;

  insert into facturas (uuid, serie, folio, tipo, fecha_emision, rfc_emisor, nombre_emisor, regimen_emisor, rfc_receptor, metodo_pago, forma_pago,
                        moneda, tipo_cambio, total_moneda,
                        subtotal, descuento, iva, retenciones, retencion_iva, retencion_isr, total, proveedor_id, sucursal_id, uuid_relacionado, vence_el, xml_ruta, pdf_ruta, estado)
  values (upper(p_cfdi->>'uuid'), nullif(p_cfdi->>'serie', ''), nullif(p_cfdi->>'folio', ''), (p_cfdi->>'tipo')::tipo_factura, v_fecha,
          upper(p_cfdi->>'rfc_emisor'), coalesce(p_cfdi->>'nombre_emisor', ''), coalesce(p_cfdi->>'regimen_emisor', ''), upper(p_cfdi->>'rfc_receptor'),
          v_metodo, nullif(p_cfdi->>'forma_pago', ''),
          v_moneda, v_tc, v_total_moneda,
          (p_cfdi->>'subtotal')::numeric, coalesce((p_cfdi->>'descuento')::numeric, 0), coalesce((p_cfdi->>'iva')::numeric, 0),
          coalesce((p_cfdi->>'retenciones')::numeric, 0), coalesce((p_cfdi->>'retencion_iva')::numeric, 0), coalesce((p_cfdi->>'retencion_isr')::numeric, 0),
          (p_cfdi->>'total')::numeric, v_prov.id, case when not e.principal and (select count(*) from public.razon_social_sucursales where rfc=e.rfc)=1 then (select sucursal_id from public.razon_social_sucursales where rfc=e.rfc limit 1) else v_prov.sucursal_id end, nullif(upper(p_cfdi->>'uuid_relacionado'), ''),
          case when v_metodo = 'PUE' then v_fecha else v_fecha + v_prov.dias_credito end, p_xml, nullif(p_pdf, ''),
          case when p_cfdi->>'tipo' = 'egreso' then 'pagada'::estado_factura else 'por_pagar'::estado_factura end)
  returning id into v_id;

  insert into factura_conceptos (factura_id, descripcion, cantidad, unidad, valor_unitario, importe)
  select v_id, c.descripcion, c.cantidad, coalesce(c.unidad, ''), c.valor_unitario, c.importe
    from jsonb_to_recordset(coalesce(p_cfdi->'conceptos', '[]'::jsonb))
         c(descripcion text, cantidad numeric, unidad text, valor_unitario numeric, importe numeric);
  return v_id;
end $$;
commit;
