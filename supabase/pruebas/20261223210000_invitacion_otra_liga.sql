-- Reversible: usa una cuenta inventada y termina en error a propósito para deshacer todo; no envía correos.
do $$
declare a uuid;s uuid;n uuid:=gen_random_uuid();e uuid:=gen_random_uuid();u uuid:=gen_random_uuid();j jsonb;c text;i integer;
begin
 select id into a from public.perfiles where activo and not debe_cambiar_contrasena and rol::text='admin' limit 1;
 select id into s from public.sucursales limit 1;
 if a is null or s is null then raise exception 'FALTAN DATOS: admin y sucursal.';end if;
 c:='ensayo-'||u||'@example.invalid';
 perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 set local role authenticated;
 perform public.preparar_invitacion_usuario(n,e,c,'Invitado ensayo','gerente',s);
 begin perform public.reservar_reenvio_invitacion(c,gen_random_uuid());raise exception 'FALLÓ: la app la llama con sesión';exception when insufficient_privilege then null;end;
 reset role;
 if has_function_privilege('anon','public.reservar_reenvio_invitacion(text,uuid)','execute') then raise exception 'FALLÓ: anónimo';end if;
 insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data,aud,role) values(u,c,jsonb_build_object('dodo_invitacion_id',n),'{}','authenticated','authenticated');
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 set local role service_role;
 perform public.finalizar_envio_invitacion(n,e,null);
 if public.reservar_reenvio_invitacion(c,gen_random_uuid()) is not null then raise exception 'FALLÓ: espera de un minuto';end if;
 if public.reservar_reenvio_invitacion('nadie-'||u||'@example.invalid',gen_random_uuid()) is not null then raise exception 'FALLÓ: correo sin invitación';end if;
 for i in 1..5 loop
  update public.usuarios_invitaciones set reservado_hasta=null where id=n;
  e:=gen_random_uuid();j:=public.reservar_reenvio_invitacion('  '||upper(c)||' ',e);
  if j is null or j->>'correo'<>c or (j->>'usuario_id')::uuid<>u then raise exception 'FALLÓ: reserva %',i;end if;
  perform public.finalizar_envio_invitacion(n,e,null);
 end loop;
 if (select envios from public.usuarios_invitaciones where id=n)<>6 then raise exception 'FALLÓ: cuenta de envíos';end if;
 if (select count(*) from public.usuarios_invitaciones_historial where invitacion_id=n and autor_id=u and evento='La persona pidió otra liga')<>5 then raise exception 'FALLÓ: historial';end if;
 update public.usuarios_invitaciones set reservado_hasta=null where id=n;
 if public.reservar_reenvio_invitacion(c,gen_random_uuid()) is not null then raise exception 'FALLÓ: límite de cinco al día';end if;
 update public.usuarios_invitaciones_historial set creado_en=now()-interval '25 hours' where invitacion_id=n;
 reset role;
 update public.perfiles set activo=false where id=u;
 if public.reservar_reenvio_invitacion(c,gen_random_uuid()) is not null then raise exception 'FALLÓ: cuenta desactivada';end if;
 update public.perfiles set activo=true where id=u;
 if public.reservar_reenvio_invitacion(c,gen_random_uuid()) is null then raise exception 'FALLÓ: el límite se libera al día siguiente';end if;
 update public.usuarios_invitaciones set reservado_hasta=null where id=n;
 update auth.users set encrypted_password='hash-ensayo-no-utilizable' where id=u;
 if public.reservar_reenvio_invitacion(c,gen_random_uuid()) is not null then raise exception 'FALLÓ: ya creó su contraseña';end if;
 raise exception 'PRUEBAS OK — otra liga de invitación · solo servidor · un minuto entre envíos · cinco al día · correo sin invitación · cuenta desactivada · contraseña ya creada · historial';
end $$;
