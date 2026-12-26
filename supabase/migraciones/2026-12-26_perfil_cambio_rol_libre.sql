-- El perfil informa cambio_rol_libre para que la app no pida confirmación ni institución a la cuenta de prueba del administrador.
-- Redefine _perfil agregando 'cambio_rol_libre', a.cambio_rol_libre (aplicada en Supabase como perfil_cambio_rol_libre).
CREATE OR REPLACE FUNCTION public._perfil(a agricultores) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  select jsonb_build_object('id', a.id, 'cedula', a.cedula, 'nombres', a.nombres, 'telefono', a.telefono,
    'cultivo_id', a.cultivo_id, 'cultivo_texto', a.cultivo_texto, 'hectareas', a.hectareas, 'provincia', a.provincia, 'sector', a.sector,
    'comunidad', a.comunidad, 'rol', a.rol, 'latitud', a.latitud, 'longitud', a.longitud, 'precision_m', a.precision_m,
    'ubicacion_fecha', a.ubicacion_fecha, 'acepta_seguimiento', a.acepta_seguimiento,
    'rol_solicitado', a.rol_solicitado, 'rol_solicitado_fecha', a.rol_solicitado_fecha, 'institucion', a.institucion, 'edad', a.edad,
    'logo_fecha', a.logo_fecha, 'cambio_rol_libre', a.cambio_rol_libre,
    'tiene_clave', exists (select 1 from agricultores_clave k where k.agricultor_id = a.id),
    'clave_temporal', exists (select 1 from agricultores_clave k where k.agricultor_id = a.id and k.temporal));
$function$;
