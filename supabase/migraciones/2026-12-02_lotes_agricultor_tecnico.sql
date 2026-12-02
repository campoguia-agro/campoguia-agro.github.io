-- 2026-12-02 · Lotes de agricultores del técnico + fertilizantes de otra marca sin fórmula
-- Córrelo una vez en Supabase → SQL Editor → New query → pegar → Run. No borra datos.

-- 1) Datos del agricultor en cada lote (el técnico crea lotes de los agricultores que visita)
alter table public.lotes add column if not exists agricultor_nombre text;
alter table public.lotes add column if not exists agricultor_cedula text;
alter table public.lotes add column if not exists agricultor_telefono text;

CREATE OR REPLACE FUNCTION public.app_sincronizar(p_token uuid, p_lotes jsonb, p_registros jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token); x jsonb; lid uuid;
begin
  if jsonb_array_length(coalesce(p_lotes, '[]')) > 500 or jsonb_array_length(coalesce(p_registros, '[]')) > 2000 then
    raise exception 'demasiados_datos';
  end if;
  for x in select * from jsonb_array_elements(coalesce(p_lotes, '[]')) loop
    insert into lotes(id, agricultor_id, nombre, cultivo_id, hectareas, plantas, etapa_id, latitud, longitud, precision_m, ubicacion_fecha, cultivo_texto, etapa_txt, provincia, sector,
                      agricultor_nombre, agricultor_cedula, agricultor_telefono, borrado, actualizado)
    values ((x->>'id')::uuid, a.id, coalesce(_txt(x->>'nombre', 80), 'Lote'), (select id from cultivos where id = x->>'cultivo_id'),
            nullif(x->>'hectareas','')::numeric, nullif(x->>'plantas','')::int, (select id from etapas where id = nullif(x->>'etapa_id','')::bigint),
            nullif(x->>'latitud','')::numeric, nullif(x->>'longitud','')::numeric, nullif(x->>'precision_m','')::numeric,
            nullif(x->>'ubicacion_fecha','')::timestamptz, _txt(x->>'cultivo_texto', 60), _txt(x->>'etapa_txt', 40), _txt(x->>'provincia', 60), _txt(x->>'sector', 100),
            _txt(x->>'agricultor_nombre', 120), _txt(regexp_replace(coalesce(x->>'agricultor_cedula',''), '\D', '', 'g'), 13), _txt(x->>'agricultor_telefono', 20),
            coalesce((x->>'borrado')::boolean, false), now())
    on conflict (id) do update set nombre = excluded.nombre, cultivo_id = excluded.cultivo_id, hectareas = excluded.hectareas,
      plantas = excluded.plantas, etapa_id = excluded.etapa_id, latitud = excluded.latitud, longitud = excluded.longitud,
      precision_m = excluded.precision_m, ubicacion_fecha = excluded.ubicacion_fecha, cultivo_texto = excluded.cultivo_texto, etapa_txt = excluded.etapa_txt, provincia = excluded.provincia, sector = excluded.sector,
      agricultor_nombre = excluded.agricultor_nombre, agricultor_cedula = excluded.agricultor_cedula, agricultor_telefono = excluded.agricultor_telefono,
      borrado = excluded.borrado, actualizado = now()
    where lotes.agricultor_id = a.id;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_registros, '[]')) loop
    select id into lid from lotes where id = nullif(x->>'lote_id','')::uuid and agricultor_id = a.id;
    insert into registros(id, agricultor_id, lote_id, fecha, actividad, producto_id, producto_nombre, dosis, unidad, aplicador,
                          clima, costo, observaciones, proxima_fecha, carencia_hasta, objetivo, personas, pago_diario, dias_trabajo, costo_mano_obra, grupo, borrado, actualizado)
    values ((x->>'id')::uuid, a.id, lid, (x->>'fecha')::date, _txt(x->>'actividad', 60),
            (select id from productos where id = nullif(x->>'producto_id','')::bigint), _txt(x->>'producto_nombre', 150), nullif(x->>'dosis','')::numeric, _txt(x->>'unidad', 20),
            _txt(x->>'aplicador', 120), _txt(x->>'clima', 30), nullif(x->>'costo','')::numeric, _txt(x->>'observaciones', 1000),
            nullif(x->>'proxima_fecha','')::date, nullif(x->>'carencia_hasta','')::date,
            _txt(x->>'objetivo', 200), nullif(x->>'personas','')::numeric, nullif(x->>'pago_diario','')::numeric, nullif(x->>'dias_trabajo','')::numeric,
            nullif(x->>'costo_mano_obra','')::numeric, nullif(x->>'grupo','')::uuid, coalesce((x->>'borrado')::boolean, false), now())
    on conflict (id) do update set lote_id = excluded.lote_id, fecha = excluded.fecha, actividad = excluded.actividad,
      producto_id = excluded.producto_id, producto_nombre = excluded.producto_nombre, dosis = excluded.dosis,
      unidad = excluded.unidad, aplicador = excluded.aplicador, clima = excluded.clima, costo = excluded.costo,
      observaciones = excluded.observaciones, proxima_fecha = excluded.proxima_fecha,
      carencia_hasta = excluded.carencia_hasta, objetivo = excluded.objetivo, personas = excluded.personas, pago_diario = excluded.pago_diario,
      dias_trabajo = excluded.dias_trabajo, costo_mano_obra = excluded.costo_mano_obra, grupo = excluded.grupo, borrado = excluded.borrado, actualizado = now()
    where registros.agricultor_id = a.id;
  end loop;
  return app_mis_datos(p_token);
end $function$;

-- 2) Fertilizante de otra marca: si el nombre ya existía sin fórmula (por ejemplo «Urea» escrito en un registro),
--    se completa con la fórmula que escribe el técnico en la calculadora (antes se quedaba en 0 y no aportaba nada)
CREATE OR REPLACE FUNCTION public.app_reportar_producto(p_token uuid, p jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores; nn text := _norm_prod(p->>'nombre'); ia text := nullif(left(trim(coalesce(p->>'ingrediente_activo','')), 150), ''); r otros_productos;
  fert boolean := coalesce(p->>'tipo','') = 'fertilizante';
  conf boolean := fert and coalesce(_num_txt(p->>'n'),0) + coalesce(_num_txt(p->>'p2o5'),0) + coalesce(_num_txt(p->>'k2o'),0) > 0;
begin
  begin a := _agricultor(p_token); exception when others then a := null; end;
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
