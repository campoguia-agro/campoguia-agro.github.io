-- 2026-12-15 · Tanques que se gastan por hectárea en el lote (la receta los usa para calcular los tanques)
-- Solo AGREGA una columna y amplía app_sincronizar_v2 para guardarla.
alter table public.lotes add column if not exists tanques_ha numeric;
create or replace function public.app_sincronizar_v2(p_token uuid, p_lotes jsonb, p_registros jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare a agricultores := _agricultor(p_token); x jsonb;
begin
  perform app_sincronizar(p_token, p_lotes, p_registros);
  for x in select * from jsonb_array_elements(coalesce(p_registros, '[]')) loop
    if x ? 'cargas' then
      update registros set cargas = nullif(x->>'cargas','')::numeric, equipo_carga = left(nullif(x->>'equipo_carga',''), 10)
      where id = (x->>'id')::uuid and agricultor_id = a.id;
    end if;
    if x ? 'ingreso' or x ? 'cantidad' then
      update registros set ingreso = nullif(x->>'ingreso','')::numeric, cantidad = nullif(x->>'cantidad','')::numeric, cantidad_unidad = left(nullif(x->>'cantidad_unidad',''), 20)
      where id = (x->>'id')::uuid and agricultor_id = a.id;
    end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_lotes, '[]')) loop
    if x ? 'fecha_siembra' then
      update lotes set fecha_siembra = nullif(x->>'fecha_siembra','')::date where id = (x->>'id')::uuid and agricultor_id = a.id;
    end if;
    if x ? 'tanques_ha' then
      update lotes set tanques_ha = nullif(x->>'tanques_ha','')::numeric where id = (x->>'id')::uuid and agricultor_id = a.id;
    end if;
  end loop;
  return app_mis_datos(p_token);
end $function$;
