-- Ejecutar después de 20261208120000_inventario_costos.sql. Termina en el error "PRUEBAS OK", que revierte los cambios de prueba.
do $$
declare admin_id uuid; corp_id uuid; n integer;
begin
 select id into admin_id from public.perfiles where activo and rol::text = 'admin' limit 1;
 select id into corp_id from public.perfiles where activo and rol::text = 'corporativo' limit 1;
 if admin_id is null or corp_id is null then raise exception 'FALTAN DATOS: un admin y un corporativo activos.'; end if;

 if (select costo from public.inventario_costos where dodo_insumo_id = '11f199939dd501657c461297b418c340') <> 0.412611 then raise exception 'FALLÓ: costo inicial del pepperoni por rebanada'; end if;

 -- Corporativo no captura.
 perform set_config('request.jwt.claims', json_build_object('sub', corp_id, 'role', 'authenticated')::text, true);
 begin perform public.fijar_costo_inventario('11F19A1D8C26E9B680CB86A4D4CFBFF0', 'Parmesano', 'kg', 348.66, '2026-11-01', null); raise exception 'FALLÓ: corporativo capturó';
 exception when others then if sqlerrm <> 'Solo administración captura costos.' then raise; end if; end;

 -- Admin captura; repetir la misma fecha reemplaza.
 perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
 perform public.fijar_costo_inventario('11F19A1D8C26E9B680CB86A4D4CFBFF0', ' Parmesano ', 'kg', 348.66, '2026-11-01', '  Factura  ');
 perform public.fijar_costo_inventario('11f19a1d8c26e9b680cb86a4d4cfbff0', 'Parmesano', 'kg', 350, '2026-11-01', null);
 select count(*) into n from public.inventario_costos where dodo_insumo_id = '11f19a1d8c26e9b680cb86a4d4cfbff0' and costo = 350 and nombre = 'Parmesano' and registrado_por = admin_id;
 if n <> 1 then raise exception 'FALLÓ: captura y reemplazo (%)', n; end if;

 begin perform public.fijar_costo_inventario('11f19a1d8c26e9b680cb86a4d4cfbff0', 'Parmesano', 'kg', 0, '2026-11-01', null); raise exception 'FALLÓ: costo cero';
 exception when others then if sqlerrm <> 'Costo inválido.' then raise; end if; end;
 begin perform public.fijar_costo_inventario('11f19a1d8c26e9b680cb86a4d4cfbff0', 'Parmesano', 'caja', 10, '2026-11-01', null); raise exception 'FALLÓ: unidad';
 exception when others then if sqlerrm <> 'Unidad inválida.' then raise; end if; end;
 begin perform public.fijar_costo_inventario('no-es-id', 'X', 'kg', 10, '2026-11-01', null); raise exception 'FALLÓ: id';
 exception when others then if sqlerrm <> 'Insumo inválido.' then raise; end if; end;

 perform public.quitar_costo_inventario('11F19A1D8C26E9B680CB86A4D4CFBFF0', '2026-11-01');
 if exists(select 1 from public.inventario_costos where dodo_insumo_id = '11f19a1d8c26e9b680cb86a4d4cfbff0') then raise exception 'FALLÓ: quitar'; end if;
 begin perform public.quitar_costo_inventario('11f19a1d8c26e9b680cb86a4d4cfbff0', '2026-11-01'); raise exception 'FALLÓ: quitar inexistente';
 exception when others then if sqlerrm <> 'Costo no encontrado.' then raise; end if; end;

 raise exception 'PRUEBAS OK';
end $$;
