-- CampoGuía · clave propia para ingresar (15-dic-2026)
-- Hasta ahora se ingresaba con cédula + celular. Ahora cada persona puede crear su propia clave:
--  · quien se registra elige su clave; quien ya tenía cuenta sigue entrando con el celular y la app le propone crearla
--  · con clave creada, el celular deja de servir para ingresar (solo la clave)
--  · la clave se guarda cifrada (bcrypt) en una tabla aparte que nadie puede leer desde la app ni desde el panel
--  · el administrador puede restablecerla: genera una clave temporal de 6 dígitos (vale 7 días) y la persona debe cambiarla al entrar
-- Es seguro correrla más de una vez.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.agricultores_clave (
  agricultor_id uuid primary key references public.agricultores(id) on delete cascade,
  clave_hash    text not null,
  temporal      boolean not null default false,
  expira        timestamptz,
  actualizado   timestamptz not null default now()
);
alter table public.agricultores_clave enable row level security;
revoke all on public.agricultores_clave from public, anon, authenticated;

-- el perfil que recibe la app avisa si ya tiene clave y si la clave es temporal (nunca el cifrado)
create or replace function public._perfil(a agricultores) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', a.id, 'cedula', a.cedula, 'nombres', a.nombres, 'telefono', a.telefono,
    'cultivo_id', a.cultivo_id, 'cultivo_texto', a.cultivo_texto, 'hectareas', a.hectareas, 'provincia', a.provincia, 'sector', a.sector,
    'comunidad', a.comunidad, 'rol', a.rol, 'latitud', a.latitud, 'longitud', a.longitud, 'precision_m', a.precision_m,
    'ubicacion_fecha', a.ubicacion_fecha, 'acepta_seguimiento', a.acepta_seguimiento,
    'rol_solicitado', a.rol_solicitado, 'rol_solicitado_fecha', a.rol_solicitado_fecha, 'institucion', a.institucion, 'edad', a.edad,
    'logo_fecha', a.logo_fecha,
    'tiene_clave', exists (select 1 from agricultores_clave k where k.agricultor_id = a.id),
    'clave_temporal', exists (select 1 from agricultores_clave k where k.agricultor_id = a.id and k.temporal));
$$;

-- ingreso: con celular (cuentas sin clave) o con clave
drop function if exists public.app_ingresar(text, text);
create or replace function public.app_ingresar(p_cedula text, p_telefono text default null, p_clave text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  ced text := regexp_replace(coalesce(p_cedula, ''), '\D', '', 'g');
  tel text := norm_tel(p_telefono);
  ip text := _ip(); hc text := md5('ced:' || ced);
  a agricultores; k agricultores_clave; t uuid; ok boolean := false;
begin
  if _excede(ip, 'ingreso_ip', 20, 15) or _excede(hc, 'ingreso_ced', 5, 15) then
    return jsonb_build_object('error', 'demasiados_intentos');
  end if;
  select * into a from agricultores where cedula = ced and activo;
  if a.id is not null then select * into k from agricultores_clave where agricultor_id = a.id; end if;
  if nullif(p_clave, '') is not null then
    ok := a.id is not null and k.agricultor_id is not null and (k.expira is null or k.expira > now())
          and k.clave_hash = crypt(p_clave, k.clave_hash);
  elsif a.id is not null and length(tel) >= 9 and right(norm_tel(a.telefono), 9) = right(tel, 9) then
    if k.agricultor_id is not null then return jsonb_build_object('error', 'usa_clave'); end if; -- ya tiene clave: el celular no sirve
    ok := true;
  end if;
  if not ok then
    insert into intentos_acceso(clave, tipo) values (ip, 'ingreso_ip'), (hc, 'ingreso_ced');
    return jsonb_build_object('error', 'credenciales');
  end if;
  delete from intentos_acceso where clave = hc and tipo = 'ingreso_ced';
  delete from intentos_acceso where momento < now() - interval '1 day';
  delete from sesiones where ultimo_uso < now() - interval '365 days';
  update agricultores set ultimo_ingreso = now() where id = a.id;
  insert into sesiones(agricultor_id) values (a.id) returning token into t;
  return jsonb_build_object('token', t, 'perfil', _perfil(a));
end $$;

-- crear o cambiar la clave (quien ya tiene una clave propia debe escribir la actual; con clave temporal no hace falta)
create or replace function public.app_crear_clave(p_token uuid, p_clave text, p_actual text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare a agricultores := _agricultor(p_token); k agricultores_clave; hk text := md5('clv:' || a.id::text);
begin
  if length(coalesce(p_clave, '')) < 6 or length(p_clave) > 72 then raise exception 'clave_invalida'; end if;
  if p_clave = a.cedula or regexp_replace(p_clave, '\D', '', 'g') = right(norm_tel(a.telefono), 9)
     or norm_tel(regexp_replace(p_clave, '\D', '', 'g')) = norm_tel(a.telefono) then raise exception 'clave_debil'; end if;
  select * into k from agricultores_clave where agricultor_id = a.id;
  if k.agricultor_id is not null and not k.temporal then
    if _excede(hk, 'clave_actual', 5, 15) then return jsonb_build_object('error', 'demasiados_intentos'); end if;
    if nullif(p_actual, '') is null or k.clave_hash <> crypt(p_actual, k.clave_hash) then
      insert into intentos_acceso(clave, tipo) values (hk, 'clave_actual');
      raise exception 'clave_actual_incorrecta';
    end if;
  end if;
  insert into agricultores_clave(agricultor_id, clave_hash, temporal, expira, actualizado)
  values (a.id, crypt(p_clave, gen_salt('bf', 8)), false, null, now())
  on conflict (agricultor_id) do update set clave_hash = excluded.clave_hash, temporal = false, expira = null, actualizado = now();
  delete from intentos_acceso where clave = hk and tipo = 'clave_actual';
  return _perfil(a);
end $$;

-- registro: ahora acepta la clave elegida (si no llega, la cuenta queda como antes: ingresa con el celular)
create or replace function public.app_registrar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare a agricultores; t uuid; tel text := norm_tel(p->>'telefono'); ced text := regexp_replace(coalesce(p->>'cedula',''), '\D', '', 'g');
  ip text := _ip(); ha numeric := nullif(p->>'hectareas','')::numeric; ed int := nullif(regexp_replace(coalesce(p->>'edad',''), '\D', '', 'g'), '')::int;
  cl text := nullif(p->>'clave', '');
begin
  if _excede(ip, 'registro_ip', 10, 60) then return jsonb_build_object('error', 'demasiados_intentos'); end if;
  if not cedula_valida(ced) then raise exception 'cedula_invalida'; end if;
  if length(tel) < 9 or length(tel) > 13 then raise exception 'telefono_invalido'; end if;
  if _txt(p->>'nombres', 120) is null then raise exception 'nombre_requerido'; end if;
  if _txt(p->>'provincia', 60) is null or _txt(p->>'sector', 120) is null then raise exception 'ubicacion_requerida'; end if;
  if ed is null or ed > 110 then raise exception 'edad_invalida'; end if;
  if ed < 18 then raise exception 'menor_de_edad'; end if;
  if p->>'rol' = 'tecnico' and _txt(p->>'institucion', 150) is null then raise exception 'institucion_requerida'; end if;
  if cl is not null then
    if length(cl) < 6 or length(cl) > 72 then raise exception 'clave_invalida'; end if;
    if cl = ced or regexp_replace(cl, '\D', '', 'g') = right(tel, 9) or norm_tel(regexp_replace(cl, '\D', '', 'g')) = tel then raise exception 'clave_debil'; end if;
  end if;
  if ha is not null and (ha < 0 or ha > 100000) then ha := null; end if;
  insert into intentos_acceso(clave, tipo) values (ip, 'registro_ip');
  if exists (select 1 from agricultores where cedula = ced) then return jsonb_build_object('error', 'cedula_ya_registrada'); end if;
  insert into agricultores(cedula, nombres, telefono, cultivo_id, cultivo_texto, hectareas, provincia, sector, comunidad, rol, rol_solicitado, rol_solicitado_fecha, acepta_seguimiento,
                           latitud, longitud, precision_m, ubicacion_fecha, ultimo_ingreso, institucion, edad)
  values (ced, _txt(p->>'nombres', 120), tel, (select id from cultivos where id = p->>'cultivo_id'), _txt(p->>'cultivo_texto', 80), ha,
          _txt(p->>'provincia', 60), _txt(p->>'sector', 120), _txt(p->>'comunidad', 120),
          'agricultor', case when p->>'rol' = 'tecnico' then 'tecnico' end, case when p->>'rol' = 'tecnico' then now() end,
          coalesce((p->>'acepta_seguimiento')::boolean, true),
          nullif(p->>'latitud','')::numeric, nullif(p->>'longitud','')::numeric, nullif(p->>'precision_m','')::numeric,
          case when nullif(p->>'latitud','') is not null then now() end, now(), _txt(p->>'institucion', 150), ed)
  returning * into a;
  if cl is not null then
    insert into agricultores_clave(agricultor_id, clave_hash) values (a.id, crypt(cl, gen_salt('bf', 8)));
  end if;
  insert into sesiones(agricultor_id) values (a.id) returning token into t;
  return jsonb_build_object('token', t, 'perfil', _perfil(a));
end $$;

-- administrador: restablecer la clave (devuelve una clave temporal de 6 dígitos que vale 7 días)
create or replace function public.admin_restablecer_clave(p_agricultor uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare tmp text;
begin
  if not es_admin() then raise exception 'solo_admin'; end if;
  if not exists (select 1 from agricultores where id = p_agricultor) then raise exception 'no_registrado'; end if;
  tmp := lpad((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000)::text, 6, '0');
  insert into agricultores_clave(agricultor_id, clave_hash, temporal, expira, actualizado)
  values (p_agricultor, crypt(tmp, gen_salt('bf', 8)), true, now() + interval '7 days', now())
  on conflict (agricultor_id) do update set clave_hash = excluded.clave_hash, temporal = true, expira = excluded.expira, actualizado = now();
  delete from intentos_acceso where tipo = 'ingreso_ced' and clave = md5('ced:' || (select cedula from agricultores where id = p_agricultor));
  return tmp;
end $$;

revoke all on function public.app_ingresar(text, text, text) from public;
revoke all on function public.app_crear_clave(uuid, text, text) from public;
revoke all on function public.app_registrar(jsonb) from public;
revoke all on function public.admin_restablecer_clave(uuid) from public;
grant execute on function public.app_ingresar(text, text, text) to anon, authenticated;
grant execute on function public.app_crear_clave(uuid, text, text) to anon, authenticated;
grant execute on function public.app_registrar(jsonb) to anon, authenticated;
grant execute on function public.admin_restablecer_clave(uuid) to authenticated;
