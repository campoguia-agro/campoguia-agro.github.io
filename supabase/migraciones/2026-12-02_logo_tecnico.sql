-- 2026-12-02 · Logo institucional del técnico (aparece en las recetas y planes en PDF que genera)
-- Córrelo una vez en Supabase → SQL Editor → New query → pegar → Run. No borra datos.

alter table public.agricultores add column if not exists logo text;          -- imagen reducida (data:image/jpeg;base64,…)
alter table public.agricultores add column if not exists logo_fecha timestamptz;

-- el perfil solo dice si hay logo y desde cuándo (la imagen se pide aparte, una sola vez por teléfono)
CREATE OR REPLACE FUNCTION public._perfil(a agricultores)
 RETURNS jsonb LANGUAGE sql IMMUTABLE
AS $function$
  select jsonb_build_object('id', a.id, 'cedula', a.cedula, 'nombres', a.nombres, 'telefono', a.telefono,
    'cultivo_id', a.cultivo_id, 'cultivo_texto', a.cultivo_texto, 'hectareas', a.hectareas, 'provincia', a.provincia, 'sector', a.sector,
    'comunidad', a.comunidad, 'rol', a.rol, 'latitud', a.latitud, 'longitud', a.longitud, 'precision_m', a.precision_m,
    'ubicacion_fecha', a.ubicacion_fecha, 'acepta_seguimiento', a.acepta_seguimiento,
    'rol_solicitado', a.rol_solicitado, 'rol_solicitado_fecha', a.rol_solicitado_fecha, 'institucion', a.institucion, 'edad', a.edad,
    'logo_fecha', a.logo_fecha);
$function$;

-- guardar o quitar el logo (null = quitar). Máximo ~300 KB de texto (la app lo reduce antes a unos 30-80 KB)
CREATE OR REPLACE FUNCTION public.app_guardar_logo(p_token uuid, p_logo text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token);
begin
  if p_logo is not null and (p_logo !~ '^data:image/(jpeg|png|webp);base64,' or length(p_logo) > 300000) then
    raise exception 'logo_invalido';
  end if;
  update agricultores set logo = nullif(p_logo, ''), logo_fecha = case when nullif(p_logo, '') is null then null else now() end
   where id = a.id returning * into a;
  return _perfil(a);
end $function$;

CREATE OR REPLACE FUNCTION public.app_mi_logo(p_token uuid)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token);
begin
  return a.logo;
end $function$;

revoke all on function public.app_guardar_logo(uuid, text) from public;
revoke all on function public.app_mi_logo(uuid) from public;
grant execute on function public.app_guardar_logo(uuid, text) to anon, authenticated;
grant execute on function public.app_mi_logo(uuid) to anon, authenticated;
