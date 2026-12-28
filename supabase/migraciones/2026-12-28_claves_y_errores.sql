-- CampoGuía · pedidos de clave nueva y registro de errores de la app (28-dic-2026)
create table if not exists public.solicitudes_clave (
  id uuid primary key default gen_random_uuid(),
  agricultor_id uuid not null references public.agricultores(id) on delete cascade,
  creado timestamptz not null default now(),
  estado text not null default 'pendiente' check (estado in ('pendiente','atendida')),
  atendido timestamptz
);
create unique index if not exists solicitudes_clave_una_pendiente on public.solicitudes_clave(agricultor_id) where estado = 'pendiente';

create table if not exists public.errores_app (
  id bigint generated always as identity primary key,
  creado timestamptz not null default now(),
  ultimo timestamptz not null default now(),
  mensaje text not null,
  pantalla text,
  version text,
  dispositivo text,
  veces int not null default 1,
  estado text not null default 'nuevo' check (estado in ('nuevo','revisado'))
);

alter table public.solicitudes_clave enable row level security;
alter table public.errores_app enable row level security;
revoke all on public.solicitudes_clave, public.errores_app from anon, authenticated;
grant select, update, delete on public.solicitudes_clave, public.errores_app to authenticated;
drop policy if exists admin_todo on public.solicitudes_clave;
create policy admin_todo on public.solicitudes_clave for all to authenticated using (es_admin()) with check (es_admin());
drop policy if exists admin_todo on public.errores_app;
create policy admin_todo on public.errores_app for all to authenticated using (es_admin()) with check (es_admin());

-- pide una clave nueva; responde igual exista o no la cuenta
create or replace function public.app_pedir_clave(p_cedula text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ced text := regexp_replace(coalesce(p_cedula,''), '\D', '', 'g'); ip text := _ip();
begin
  perform pg_advisory_xact_lock(hashtext(ip));
  if _excede(ip, 'pedir_clave', 5, 60) then return jsonb_build_object('error', 'demasiados_intentos'); end if;
  insert into intentos_acceso(clave, tipo) values (ip, 'pedir_clave');
  insert into solicitudes_clave(agricultor_id) select id from agricultores where cedula = ced and activo
    on conflict (agricultor_id) where estado = 'pendiente' do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- anota un error de la app; los repetidos se cuentan en la misma fila
create or replace function public.app_reportar_error(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare ip text := _ip(); m text; v text := left(p->>'version', 40); pa text := left(p->>'pantalla', 40);
begin
  m := left(regexp_replace(btrim(coalesce(p->>'mensaje','')), '\d{7,}', '#', 'g'), 400);
  if m = '' then return; end if;
  perform pg_advisory_xact_lock(hashtext('errores_app'));
  if _excede(ip, 'error_app', 20, 60) then return; end if;
  insert into intentos_acceso(clave, tipo) values (ip, 'error_app');
  update errores_app set veces = veces + 1, ultimo = now(), estado = 'nuevo'
    where mensaje = m and version is not distinct from v and pantalla is not distinct from pa;
  if found then return; end if;
  if (select count(*) from errores_app) >= 500 then
    delete from errores_app where id = (select id from errores_app order by ultimo limit 1);
  end if;
  insert into errores_app(mensaje, pantalla, version, dispositivo) values (m, pa, v, left(p->>'dispositivo', 160));
end $$;

revoke all on function public.app_pedir_clave(text), public.app_reportar_error(jsonb) from public;
grant execute on function public.app_pedir_clave(text), public.app_reportar_error(jsonb) to anon, authenticated;
