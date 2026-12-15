-- 2026-12-15 · Las solicitudes de visita las ve solo el administrador; él las asigna a un técnico o las coordina directo
-- Córrelo una vez en Supabase → SQL Editor → New query → pegar → Run. No borra datos.
alter table public.solicitudes_visita add column if not exists tecnico_id uuid references public.agricultores(id);
alter table public.solicitudes_visita add column if not exists asignado timestamptz;
-- estado: pendiente | asignada (a un técnico) | coordinando (la lleva el administrador) | atendida
drop policy if exists admin_todo on public.solicitudes_visita;
create policy admin_todo on public.solicitudes_visita for all to authenticated using (es_admin()) with check (es_admin());

-- el técnico solo ve las visitas que el administrador le asignó
CREATE OR REPLACE FUNCTION public.app_solicitudes_visita(p_token uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token);
begin
  if a.rol is distinct from 'tecnico' then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(x order by x->>'creado' desc), '[]'::jsonb) from (
    select jsonb_build_object('id', s.id, 'creado', s.creado, 'estado', case when s.estado = 'atendida' then 'atendida' else 'pendiente' end, 'agricultor', g.nombres, 'telefono', g.telefono, 'lote', s.lote_nombre, 'cultivo', s.cultivo,
      'provincia', s.provincia, 'canton', s.canton, 'parroquia', s.parroquia, 'sector', s.sector, 'latitud', s.latitud, 'longitud', s.longitud, 'motivo', s.motivo) x
    from solicitudes_visita s join agricultores g on g.id = s.agricultor_id
    where s.tecnico_id = a.id and (s.estado = 'asignada' or s.atendido > now() - interval '30 days') order by s.creado desc limit 100) t);
end $function$;

CREATE OR REPLACE FUNCTION public.app_atender_visita(p_token uuid, p_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token);
begin
  if a.rol is distinct from 'tecnico' then raise exception 'sin_permiso'; end if;
  update solicitudes_visita set estado = 'atendida', atendido = now() where id = p_id and tecnico_id = a.id;
end $function$;
