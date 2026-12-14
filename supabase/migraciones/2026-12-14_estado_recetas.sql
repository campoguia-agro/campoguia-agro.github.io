-- Seguimiento de recetas del técnico (solo agrega)
alter table public.recetas_log add column if not exists estado text;
create or replace function public.app_estado_receta(p_token uuid, p_uid uuid, p_estado text)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare a agricultores := _agricultor(p_token);
begin
  update recetas_log set estado = case when p_estado in ('aplicada','resultado') then p_estado else null end where uid = p_uid and agricultor_id = a.id;
end $function$;
create or replace function public.app_estados_recetas(p_token uuid)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare a agricultores := _agricultor(p_token);
begin
  return (select coalesce(jsonb_object_agg(uid, estado), '{}'::jsonb) from recetas_log where agricultor_id = a.id and uid is not null and estado is not null);
end $function$;
