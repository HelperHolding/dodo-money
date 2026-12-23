-- Pruebas de los inventarios de Dodo IS. Córrelas completas en Supabase → SQL Editor después de la migración 20261202120000.
-- Necesitan al menos una sucursal ligada a Dodo IS y un usuario admin activo. No dejan cambios.
--   · "PRUEBAS OK — …" → todo bien.   · "FALLÓ: …" → dice qué regla no se cumplió.

do $$
declare
  v_s uuid; v_u uuid; v_n integer; v_ok text[] := '{}';
  inv text := 'ffffffffffffffffffffffffffff0001';
begin
  select id into v_s from sucursales where dodois_unit_id is not null order by nombre limit 1;
  if v_s is null then raise exception 'FALTAN DATOS: se necesita una sucursal ligada a Dodo IS.'; end if;
  select id into v_u from perfiles where rol = 'admin' and activo order by nombre limit 1;
  if v_u is null then raise exception 'FALTAN DATOS: se necesita un admin activo.'; end if;

  if not (select relrowsecurity from pg_class where oid = 'public.inventarios_dodo'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.inventarios_dodo_avisos'::regclass) then
    raise exception 'FALLÓ: las dos tablas tienen RLS';
  end if;
  if has_table_privilege('authenticated', 'public.inventarios_dodo', 'insert') or has_table_privilege('anon', 'public.inventarios_dodo', 'select') then
    raise exception 'FALLÓ: la app solo lee inventarios (escribe el cron con la llave de servicio)';
  end if;
  v_ok := array_append(v_ok, 'RLS y permisos de solo lectura');

  insert into inventarios_dodo (id, sucursal_id, unit_id, plantilla, periodicidad, terminado_en, insumos, con_existencia, renglones)
    values (inv, v_s, 'ffffffffffffffffffffffffffffffff', 'Prueba', 'Month', '2020-01-01T05:00:00', 1, 1,
      '[{"id":"a","nombre":"Prueba","unidad":"Gram","cantidad":1,"correcciones":0}]');
  begin
    insert into inventarios_dodo (id, sucursal_id, unit_id, terminado_en, insumos, con_existencia, renglones)
      values ('no-es-id', v_s, 'ffffffffffffffffffffffffffffffff', '2020-01-01', 1, 2, '[]');
    raise exception 'FALLÓ: rechaza id inválido y más existencias que insumos';
  exception when check_violation then null;
  end;
  v_ok := array_append(v_ok, 'guarda un inventario y valida sus datos');

  begin
    perform registrar_avisos_inventario(array['inv:' || inv], 'correo');
    raise exception 'FALLÓ: sin sesión de admin no se confirman avisos';
  exception when raise_exception then
    if sqlerrm like 'FALLÓ%' then raise; end if;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  v_n := registrar_avisos_inventario(array['inv:' || inv, 'inv:' || inv, 'falta:' || v_s || ':2020-01'], 'correo');
  if v_n <> 2 then raise exception 'FALLÓ: registra cada clave una vez (registró %)', v_n; end if;
  if registrar_avisos_inventario(array['inv:' || inv], 'correo') <> 0 then raise exception 'FALLÓ: repetir la confirmación no duplica'; end if;
  if registrar_avisos_inventario(array['inv:' || inv], 'chat') <> 1 then raise exception 'FALLÓ: cada canal se confirma aparte'; end if;
  v_ok := array_append(v_ok, 'confirma avisos una vez por canal solo con admin');

  insert into dodois_sincronizaciones (inicio, fin, origen, tipo, sucursal_id, fecha, pedidos, total, estado, mensaje, desconocidos)
    values (now(), now(), 'manual', 'inventarios', v_s, '2020-01-01', 1, 0, 'ok', 'Prueba', '{}');
  v_ok := array_append(v_ok, 'la bitácora acepta corridas de inventarios');

  raise exception 'PRUEBAS OK — %', array_to_string(v_ok, ' · ');
end $$;
