-- 2026-12-17 · Sugerencias y reportes de error enviados desde «Mi cuenta» (las ve el administrador en su panel)
-- Córrelo una vez en Supabase → SQL Editor → New query → pegar → Run. No borra datos.
create table if not exists public.sugerencias (
  id uuid primary key default gen_random_uuid(),
  agricultor_id uuid not null references public.agricultores(id),
  tipo text not null default 'sugerencia',          -- sugerencia | error
  mensaje text not null,
  version text, dispositivo text,
  estado text not null default 'nueva',             -- nueva | revisada
  creado timestamptz not null default now(),
  revisado timestamptz
);
create index if not exists sugerencias_estado on public.sugerencias (estado, creado desc);
alter table public.sugerencias enable row level security;
drop policy if exists admin_todo on public.sugerencias;
create policy admin_todo on public.sugerencias for all to authenticated using (es_admin()) with check (es_admin());

CREATE OR REPLACE FUNCTION public.app_enviar_sugerencia(p_token uuid, p jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token);
begin
  if length(btrim(coalesce(p->>'mensaje',''))) < 5 then raise exception 'mensaje_corto'; end if;
  if (select count(*) from sugerencias where agricultor_id = a.id and creado > now() - interval '1 day') >= 10 then raise exception 'demasiadas_sugerencias'; end if;
  insert into sugerencias(agricultor_id, tipo, mensaje, version, dispositivo)
  values (a.id, case when p->>'tipo' = 'error' then 'error' else 'sugerencia' end, left(btrim(p->>'mensaje'), 1000), left(p->>'version', 40), left(p->>'dispositivo', 160));
end $function$;

revoke all on function public.app_enviar_sugerencia(uuid, jsonb) from public;
grant execute on function public.app_enviar_sugerencia(uuid, jsonb) to anon, authenticated;
