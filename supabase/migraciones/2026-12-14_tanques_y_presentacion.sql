-- 2026-12-14 · Tanques/bombas aplicados en cada registro + presentación y precio de productos nuevos
-- Córrelo una vez en Supabase → SQL Editor → New query → pegar → Run.
-- Solo AGREGA columnas y funciones nuevas: no borra datos ni reemplaza funciones existentes.
alter table public.registros add column if not exists cargas numeric;
alter table public.registros add column if not exists equipo_carga text;
alter table public.otros_productos add column if not exists contenido numeric;
alter table public.otros_productos add column if not exists contenido_unidad text;
alter table public.otros_productos add column if not exists pvp numeric;

create or replace function public.app_sincronizar_v2(p_token uuid, p_lotes jsonb, p_registros jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a agricultores := _agricultor(p_token); x jsonb;
begin
  perform app_sincronizar(p_token, p_lotes, p_registros);
  for x in select * from jsonb_array_elements(coalesce(p_registros, '[]')) loop
    if x ? 'cargas' then
      update registros set cargas = nullif(x->>'cargas','')::numeric, equipo_carga = left(nullif(x->>'equipo_carga',''), 10)
      where id = (x->>'id')::uuid and agricultor_id = a.id;
    end if;
  end loop;
  return app_mis_datos(p_token);
end $$;

create or replace function public.app_presentacion_producto(p_token uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare a agricultores := _agricultor(p_token);
begin
  -- solo completa lo que falta: nadie pisa la presentación o el precio ya guardados
  update otros_productos set contenido = coalesce(contenido, nullif(p->>'contenido','')::numeric),
    contenido_unidad = coalesce(contenido_unidad, left(nullif(p->>'contenido_unidad',''), 4)),
    pvp = coalesce(pvp, nullif(p->>'pvp','')::numeric)
  where nombre_norm = _norm_prod(p->>'nombre');
end $$;

create or replace function public.app_presentaciones() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'contenido', contenido, 'contenido_unidad', contenido_unidad, 'pvp', pvp)), '[]'::jsonb)
  from otros_productos where contenido is not null
$$;
grant execute on function public.app_sincronizar_v2(uuid, jsonb, jsonb), public.app_presentacion_producto(uuid, jsonb), public.app_presentaciones() to anon, authenticated;
