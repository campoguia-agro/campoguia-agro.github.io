-- 2026-12-02 · El técnico puede eliminar una receta de su historial (Mis lotes › Recetas).
-- La receta se oculta para el técnico; el administrador la sigue viendo en «Recetas emitidas». No borra datos.
-- Córrelo una vez en Supabase → SQL Editor → New query → pegar → Run.

alter table public.recetas_log add column if not exists eliminada timestamptz;

CREATE OR REPLACE FUNCTION public.app_borrar_receta(p_token uuid, p_uid uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token);
begin
update recetas_log set eliminada = now() where uid = p_uid and agricultor_id = a.id and eliminada is null;
end $function$;

revoke all on function public.app_borrar_receta(uuid, uuid) from public;
grant execute on function public.app_borrar_receta(uuid, uuid) to anon, authenticated;

-- recetas emitidas por esta cuenta (las más recientes primero), sin las eliminadas
CREATE OR REPLACE FUNCTION public.app_mis_recetas(p_token uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token);
begin
return (select coalesce(jsonb_agg(x order by x->>'creado' desc), '[]'::jsonb) from (
select jsonb_build_object('uid', uid, 'creado', creado, 'cultivo', cultivo, 'origen', origen, 'productos', productos, 'datos', datos, 'lote_id', lote_id, 'agricultor_receta', agricultor_receta) x
from recetas_log where agricultor_id = a.id and datos is not null and eliminada is null order by creado desc limit 500) t);
end $function$;
