-- 2026-12-15 · Solicitudes de visita técnica del agricultor (las ve el técnico en su panel)
-- Córrelo una vez en Supabase → SQL Editor → New query → pegar → Run. No borra datos.
create table if not exists public.solicitudes_visita (
  id uuid primary key default gen_random_uuid(),
  agricultor_id uuid not null references public.agricultores(id),
  lote_id uuid,
  lote_nombre text, cultivo text,
  provincia text, canton text, parroquia text, sector text,
  latitud numeric, longitud numeric,
  motivo text,
  estado text not null default 'pendiente',   -- pendiente | atendida
  creado timestamptz not null default now(),
  atendido timestamptz
);
create index if not exists solicitudes_visita_estado on public.solicitudes_visita (estado, creado desc);
alter table public.solicitudes_visita enable row level security;   -- sin políticas: solo se accede con las funciones de abajo

CREATE OR REPLACE FUNCTION public.app_solicitar_visita(p_token uuid, p jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token);
begin
  if (select count(*) from solicitudes_visita where agricultor_id = a.id and estado = 'pendiente') >= 5 then raise exception 'demasiadas_solicitudes'; end if;
  insert into solicitudes_visita(agricultor_id, lote_id, lote_nombre, cultivo, provincia, canton, parroquia, sector, latitud, longitud, motivo)
  values (a.id, nullif(p->>'lote_id','')::uuid, left(p->>'lote_nombre',80), left(p->>'cultivo',60), left(p->>'provincia',60), left(p->>'canton',60),
          left(p->>'parroquia',60), left(p->>'sector',100), nullif(p->>'latitud','')::numeric, nullif(p->>'longitud','')::numeric, left(p->>'motivo',300));
end $function$;

-- solo cuentas de técnico ven las solicitudes pendientes (y las atendidas de los últimos 30 días)
CREATE OR REPLACE FUNCTION public.app_solicitudes_visita(p_token uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token);
begin
  if a.rol is distinct from 'tecnico' then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(x order by x->>'creado' desc), '[]'::jsonb) from (
    select jsonb_build_object('id', s.id, 'creado', s.creado, 'estado', s.estado, 'agricultor', g.nombres, 'telefono', g.telefono, 'lote', s.lote_nombre, 'cultivo', s.cultivo,
      'provincia', s.provincia, 'canton', s.canton, 'parroquia', s.parroquia, 'sector', s.sector, 'latitud', s.latitud, 'longitud', s.longitud, 'motivo', s.motivo) x
    from solicitudes_visita s join agricultores g on g.id = s.agricultor_id
    where s.estado = 'pendiente' or s.atendido > now() - interval '30 days' order by s.creado desc limit 100) t);
end $function$;

CREATE OR REPLACE FUNCTION public.app_atender_visita(p_token uuid, p_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token);
begin
  if a.rol is distinct from 'tecnico' then raise exception 'sin_permiso'; end if;
  update solicitudes_visita set estado = 'atendida', atendido = now() where id = p_id;
end $function$;

revoke all on function public.app_solicitar_visita(uuid, jsonb), public.app_solicitudes_visita(uuid), public.app_atender_visita(uuid, uuid) from public;
grant execute on function public.app_solicitar_visita(uuid, jsonb), public.app_solicitudes_visita(uuid), public.app_atender_visita(uuid, uuid) to anon, authenticated;
