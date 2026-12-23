// Otra liga de invitación pedida por la persona: corre las migraciones reales y la prueba que se pega en Supabase.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^\uFEFF/,'');
const BASE=`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;grant usage on schema auth to authenticated,service_role;
 create function auth.uid() returns uuid language sql stable as $$select (nullif(current_setting('request.jwt.claims',true),'')::json->>'sub')::uuid$$;
 create function auth.role() returns text language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::json->>'role'$$;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,raw_app_meta_data jsonb,aud text,role text,email_confirmed_at timestamptz,encrypted_password text);
 create type public.rol_usuario as enum('admin','gerente','encargado','operacion','corporativo');
 create table public.sucursales(id uuid primary key default gen_random_uuid(),nombre text not null);insert into public.sucursales(nombre) values('Ensayo');
 create table public.perfiles(id uuid primary key,nombre text not null,rol public.rol_usuario not null,sucursal_id uuid references public.sucursales(id),activo boolean not null default true,debe_cambiar_contrasena boolean not null default false,
  constraint perfiles_corporativo_sin_sucursal check((rol::text='corporativo')=(sucursal_id is null)));
 insert into public.perfiles(id,nombre,rol,sucursal_id) select '00000000-0000-0000-0000-0000000000a1','Admin','admin',id from public.sucursales;
 create function public.mi_rol() returns public.rol_usuario language sql stable security definer set search_path='' as $$select rol from public.perfiles where id=auth.uid() and activo and not debe_cambiar_contrasena$$;`;
test('prueba SQL completa contra las migraciones reales, sin dejar rastro',async()=>{
 const db=new PGlite();await db.exec(BASE);
 await db.exec(load('supabase/migrations/0058_invitaciones_usuarios.sql'));
 const m=load('supabase/migrations/20261223210000_invitacion_otra_liga.sql');await db.exec(m);await db.exec(m);
 await assert.rejects(db.exec(load('supabase/pruebas/20261223210000_invitacion_otra_liga.sql')),/PRUEBAS OK/);
 assert.equal((await db.query('select count(*)::int n from public.usuarios_invitaciones')).rows[0].n,0);
});
