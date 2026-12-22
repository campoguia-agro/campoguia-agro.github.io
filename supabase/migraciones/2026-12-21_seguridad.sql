-- CampoGuía · refuerzo de seguridad (21-dic-2026). El ingreso con cédula + celular se mantiene.

create or replace function public._clave_facil(c text) returns boolean
language sql immutable set search_path = public as $$
  select c ~ '^(.)\1+$'
      or position(c in '01234567890123456789') > 0
      or position(c in '98765432109876543210') > 0
      or lower(c) in ('password','contraseña','qwerty','qwerty123','abc123','123abc','123123','112233','121212','campoguia','ecuaquimica');
$$;
revoke all on function public._clave_facil(text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public._agricultor(p_token uuid)
 RETURNS agricultores
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a agricultores;
begin
  select ag.* into a from sesiones s join agricultores ag on ag.id = s.agricultor_id
   where s.token = p_token and ag.activo and s.ultimo_uso > now() - interval '90 days';
  if a.id is null then raise exception 'sesion_invalida'; end if;
  update sesiones set ultimo_uso = now() where token = p_token and ultimo_uso < now() - interval '1 day';
  return a;
end $function$;

CREATE OR REPLACE FUNCTION public.app_ingresar(p_cedula text, p_telefono text DEFAULT NULL::text, p_clave text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  ced text := regexp_replace(coalesce(p_cedula, ''), '\D', '', 'g');
  tel text := norm_tel(p_telefono);
  ip text := _ip(); hc text := md5('ced:' || ced);
  a agricultores; k agricultores_clave; t uuid; ok boolean := false;
begin
  -- los intentos simultáneos se atienden de uno en uno, para que no se salten el límite
  perform pg_advisory_xact_lock(hashtext(ip));
  perform pg_advisory_xact_lock(hashtext(hc));
  if _excede(ip, 'ingreso_ip', 20, 15) or _excede(hc, 'ingreso_ced', 5, 15) then
    return jsonb_build_object('error', 'demasiados_intentos');
  end if;
  select * into a from agricultores where cedula = ced and activo;
  if a.id is not null then select * into k from agricultores_clave where agricultor_id = a.id; end if;
  if nullif(p_clave, '') is not null then
    ok := a.id is not null and k.agricultor_id is not null and (k.expira is null or k.expira > now())
          and k.clave_hash = crypt(p_clave, k.clave_hash);
  elsif a.id is not null and length(tel) >= 9 and right(norm_tel(a.telefono), 9) = right(tel, 9) then
    if k.agricultor_id is not null then return jsonb_build_object('error', 'usa_clave'); end if;
    ok := true;
  end if;
  if not ok then
    insert into intentos_acceso(clave, tipo) values (ip, 'ingreso_ip'), (hc, 'ingreso_ced');
    return jsonb_build_object('error', 'credenciales');
  end if;
  delete from intentos_acceso where clave = hc and tipo = 'ingreso_ced';
  delete from intentos_acceso where momento < now() - interval '1 day';
  delete from sesiones where ultimo_uso < now() - interval '90 days';
  update agricultores set ultimo_ingreso = now() where id = a.id;
  insert into sesiones(agricultor_id) values (a.id) returning token into t;
  return jsonb_build_object('token', t, 'perfil', _perfil(a));
end $function$;

CREATE OR REPLACE FUNCTION public.app_crear_clave(p_token uuid, p_clave text, p_actual text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare a agricultores := _agricultor(p_token); k agricultores_clave; hk text := md5('clv:' || a.id::text);
begin
  if length(coalesce(p_clave, '')) < 6 or length(p_clave) > 72 then raise exception 'clave_invalida'; end if;
  if p_clave = a.cedula or regexp_replace(p_clave, '\D', '', 'g') = right(norm_tel(a.telefono), 9)
     or norm_tel(regexp_replace(p_clave, '\D', '', 'g')) = norm_tel(a.telefono) then raise exception 'clave_debil'; end if;
  if _clave_facil(p_clave) then raise exception 'clave_debil'; end if;
  perform pg_advisory_xact_lock(hashtext(hk));
  select * into k from agricultores_clave where agricultor_id = a.id;
  if k.agricultor_id is not null and not k.temporal then
    if _excede(hk, 'clave_actual', 5, 15) then return jsonb_build_object('error', 'demasiados_intentos'); end if;
    if nullif(p_actual, '') is null or k.clave_hash <> crypt(p_actual, k.clave_hash) then
      insert into intentos_acceso(clave, tipo) values (hk, 'clave_actual');
      return jsonb_build_object('error', 'clave_actual_incorrecta');
    end if;
  end if;
  insert into agricultores_clave(agricultor_id, clave_hash, temporal, expira, actualizado)
  values (a.id, crypt(p_clave, gen_salt('bf', 8)), false, null, now())
  on conflict (agricultor_id) do update set clave_hash = excluded.clave_hash, temporal = false, expira = null, actualizado = now();
  delete from sesiones where agricultor_id = a.id and token <> p_token;
  delete from intentos_acceso where clave = hk and tipo = 'clave_actual';
  return _perfil(a);
end $function$;

CREATE OR REPLACE FUNCTION public.admin_restablecer_clave(p_agricultor uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare tmp text;
begin
  if not es_admin() then raise exception 'solo_admin'; end if;
  if not exists (select 1 from agricultores where id = p_agricultor) then raise exception 'no_registrado'; end if;
  tmp := lpad((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000)::text, 6, '0');
  insert into agricultores_clave(agricultor_id, clave_hash, temporal, expira, actualizado)
  values (p_agricultor, crypt(tmp, gen_salt('bf', 8)), true, now() + interval '7 days', now())
  on conflict (agricultor_id) do update set clave_hash = excluded.clave_hash, temporal = true, expira = excluded.expira, actualizado = now();
  delete from intentos_acceso where tipo = 'ingreso_ced' and clave = md5('ced:' || (select cedula from agricultores where id = p_agricultor));
  delete from sesiones where agricultor_id = p_agricultor;
  return tmp;
end $function$;

CREATE OR REPLACE FUNCTION public.app_registrar(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare a agricultores; t uuid; tel text := norm_tel(p->>'telefono'); ced text := regexp_replace(coalesce(p->>'cedula',''), '\D', '', 'g');
  ip text := _ip(); ha numeric := nullif(p->>'hectareas','')::numeric; ed int := nullif(regexp_replace(coalesce(p->>'edad',''), '\D', '', 'g'), '')::int;
  cl text := nullif(p->>'clave', '');
begin
  perform pg_advisory_xact_lock(hashtext(ip));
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
    if _clave_facil(cl) then raise exception 'clave_debil'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.app_registrar_receta(p_token uuid, p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a agricultores; d jsonb := case when jsonb_typeof(p->'datos') = 'object' then p->'datos' end;
begin
a := _agricultor(p_token); -- sin sesión no se guarda nada (la app lo reintenta al volver a ingresar)
if (select count(*) from recetas_log where agricultor_id = a.id and creado > now() - interval '1 day') >= 300 then return; end if;
if d is not null and (length(d::text) > 60000) then d := null; end if;
insert into recetas_log (agricultor_id, nombre, rol, cultivo, origen, productos, uid, datos, lote_id, agricultor_receta, creado)
values (a.id, left(coalesce(a.nombres, p->>'nombre'), 120), coalesce(a.rol, left(p->>'rol', 20)), left(p->>'cultivo', 80), left(p->>'origen', 30),
coalesce(case when jsonb_typeof(p->'productos') = 'array' and length((p->'productos')::text) <= 20000 then p->'productos' end, '[]'::jsonb),
nullif(p->>'uid','')::uuid, d, nullif(p->>'lote_id','')::uuid, left(p->>'agricultor_receta', 120),
coalesce(least(nullif(p->>'creado','')::timestamptz, now()), now()))
on conflict (uid) where uid is not null do nothing;
end $function$;

CREATE OR REPLACE FUNCTION public.app_reportar_producto(p_token uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a agricultores; nn text := _norm_prod(p->>'nombre'); ia text := nullif(left(trim(coalesce(p->>'ingrediente_activo','')), 150), ''); r otros_productos;
  fert boolean := coalesce(p->>'tipo','') = 'fertilizante';
  conf boolean := fert and coalesce(_num_txt(p->>'n'),0) + coalesce(_num_txt(p->>'p2o5'),0) + coalesce(_num_txt(p->>'k2o'),0) > 0;
begin
  a := _agricultor(p_token);
  if (select count(*) from otros_productos where reportado_por = a.id and creado > now() - interval '1 day') >= 50
     and not exists (select 1 from otros_productos where nombre_norm = nn) then return '{}'::jsonb; end if;
  if length(nn) < 2 then raise exception 'nombre_requerido'; end if;
  insert into otros_productos (nombre, nombre_norm, ingrediente_activo, grupo, reportado_por, fuente, tipo, categoria, empresa, n, p2o5, k2o, otros_nutrientes, kg_saco, precio_saco, estado)
  values (left(trim(p->>'nombre'), 80), nn, upper(ia), nullif(left(trim(coalesce(p->>'grupo','')), 60), ''), a.id,
    case when fert then 'técnico' when ia is not null then 'agricultor' end,
    case when fert then 'fertilizante' else 'agroquimico' end, case when fert then 'Fertilizante edáfico' end,
    nullif(left(trim(coalesce(p->>'empresa','')), 60), ''),
    _num_txt(p->>'n'), _num_txt(p->>'p2o5'), _num_txt(p->>'k2o'), nullif(left(trim(coalesce(p->>'otros_nutrientes','')), 80), ''),
    coalesce(_num_txt(p->>'kg_saco'), case when fert then 50 end), _num_txt(p->>'precio_saco'),
    case when conf then 'completo' else 'pendiente' end)
  on conflict (nombre_norm) do update set veces = otros_productos.veces + 1,
    ingrediente_activo = coalesce(otros_productos.ingrediente_activo, excluded.ingrediente_activo),
    grupo = coalesce(otros_productos.grupo, excluded.grupo),
    fuente = coalesce(otros_productos.fuente, excluded.fuente),
    tipo = case when conf and coalesce(otros_productos.n,0) + coalesce(otros_productos.p2o5,0) + coalesce(otros_productos.k2o,0) = 0 then 'fertilizante' else otros_productos.tipo end,
    categoria = case when conf and coalesce(otros_productos.n,0) + coalesce(otros_productos.p2o5,0) + coalesce(otros_productos.k2o,0) = 0 then 'Fertilizante edáfico' else otros_productos.categoria end,
    estado = case when conf and coalesce(otros_productos.n,0) + coalesce(otros_productos.p2o5,0) + coalesce(otros_productos.k2o,0) = 0 then 'completo' else otros_productos.estado end,
    n = case when conf and coalesce(otros_productos.n,0) + coalesce(otros_productos.p2o5,0) + coalesce(otros_productos.k2o,0) = 0 then excluded.n else otros_productos.n end,
    p2o5 = case when conf and coalesce(otros_productos.n,0) + coalesce(otros_productos.p2o5,0) + coalesce(otros_productos.k2o,0) = 0 then excluded.p2o5 else otros_productos.p2o5 end,
    k2o = case when conf and coalesce(otros_productos.n,0) + coalesce(otros_productos.p2o5,0) + coalesce(otros_productos.k2o,0) = 0 then excluded.k2o else otros_productos.k2o end,
    otros_nutrientes = coalesce(otros_productos.otros_nutrientes, excluded.otros_nutrientes),
    empresa = coalesce(otros_productos.empresa, excluded.empresa),
    kg_saco = coalesce(otros_productos.kg_saco, excluded.kg_saco), precio_saco = coalesce(otros_productos.precio_saco, excluded.precio_saco)
  returning * into r;
  return to_jsonb(r) - 'reportado_por' - 'nombre_norm';
end $function$;

CREATE OR REPLACE FUNCTION public.app_presentacion_producto(p_token uuid, p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token);
begin
  update otros_productos set contenido = coalesce(contenido, case when _num_txt(p->>'contenido') > 0 and _num_txt(p->>'contenido') <= 1000000 then _num_txt(p->>'contenido') end),
    contenido_unidad = coalesce(contenido_unidad, left(nullif(p->>'contenido_unidad',''), 4)),
    pvp = coalesce(pvp, case when _num_txt(p->>'pvp') > 0 and _num_txt(p->>'pvp') <= 100000 then _num_txt(p->>'pvp') end)
  where nombre_norm = _norm_prod(p->>'nombre');
end $function$;

-- función interna: no se llama desde fuera
revoke execute on function public._perfil(public.agricultores) from public, anon, authenticated;
alter function public._txt(text, integer) set search_path = public;
alter function public._norm_prod(text) set search_path = public;
alter function public._num_txt(text) set search_path = public;
alter function public._otros_productos_norm() set search_path = public;
-- permisos que sobran
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, references, trigger on tables from anon, authenticated;
