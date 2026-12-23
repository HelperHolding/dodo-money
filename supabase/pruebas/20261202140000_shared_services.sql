-- Pruebas de Shared Services. Córrelas en Supabase → SQL Editor después de la migración 20261202140000. No dejan cambios.
--   · "PRUEBAS OK — …" → todo bien.   · "FALLÓ: …" → dice qué regla no se cumplió.

do $$
declare v numeric; v_ok text[] := '{}';
begin
  select valor into v from pl_parametros where clave = 'shared_services_pct' and vigente_desde = '2026-11-01';
  if v is distinct from 0.025 then raise exception 'FALLÓ: Shared Services vale 2.5 %% desde el 1 de noviembre de 2026 (hay %)', v; end if;
  if exists (select 1 from pl_parametros where clave = 'shared_services_pct' and vigente_desde < '2026-11-01' and valor > 0) then
    raise exception 'FALLÓ: Shared Services no aplica antes de noviembre de 2026';
  end if;
  v_ok := array_append(v_ok, '2.5 % desde noviembre de 2026');

  begin
    insert into pl_parametros (clave, valor, vigente_desde) values ('no_existe', 0.1, '2020-01-01');
    raise exception 'FALLÓ: solo se aceptan claves conocidas';
  exception when check_violation then null;
  end;
  if (select count(*) from pl_parametros where clave = 'regalias_pct') = 0 then raise exception 'FALLÓ: las regalías siguen configuradas'; end if;
  v_ok := array_append(v_ok, 'la tabla conserva las demás claves y rechaza desconocidas');

  raise exception 'PRUEBAS OK — %', array_to_string(v_ok, ' · ');
end $$;
