-- 2026-12-02 · Historial de recetas emitidas por el técnico (para volver a verlas, compartirlas o usarlas de nuevo)
-- Córrelo una vez en Supabase → SQL Editor → New query → pegar → Run. No borra datos.

alter table public.recetas_log add column if not exists uid uuid;                -- id que pone el teléfono (evita duplicados al reenviar)
alter table public.recetas_log add column if not exists datos jsonb;             -- la receta completa (para rehacer el PDF)
alter table public.recetas_log add column if not exists lote_id uuid;
alter table public.recetas_log add column if not exists agricultor_receta text;  -- a quién se le hizo la receta
create unique index if not exists recetas_log_uid on public.recetas_log (uid) where uid is not null;
create index if not exists recetas_log_agr on public.recetas_log (agricultor_id, creado desc);

CREATE OR REPLACE FUNCTION public.app_registrar_receta(p_token uuid, p jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores; d jsonb := case when jsonb_typeof(p->'datos') = 'object' then p->'datos' end;
begin
  begin a := _agricultor(p_token); exception when others then a := null; end;
  if d is not null and (a.id is null or length(d::text) > 60000) then d := null; end if;  -- el historial es solo de cuentas con sesión
  insert into recetas_log (agricultor_id, nombre, rol, cultivo, origen, productos, uid, datos, lote_id, agricultor_receta, creado)
  values (a.id, left(coalesce(a.nombres, p->>'nombre'), 120), coalesce(a.rol, left(p->>'rol', 20)), left(p->>'cultivo', 80), left(p->>'origen', 30),
    coalesce(case when jsonb_typeof(p->'productos') = 'array' then p->'productos' end, '[]'::jsonb),
    nullif(p->>'uid','')::uuid, d, nullif(p->>'lote_id','')::uuid, left(p->>'agricultor_receta', 120),
    coalesce(least(nullif(p->>'creado','')::timestamptz, now()), now()))
  on conflict (uid) where uid is not null do nothing;
end $function$;

-- recetas emitidas por esta cuenta (las más recientes primero)
CREATE OR REPLACE FUNCTION public.app_mis_recetas(p_token uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare a agricultores := _agricultor(p_token);
begin
  return (select coalesce(jsonb_agg(x order by x->>'creado' desc), '[]'::jsonb) from (
    select jsonb_build_object('uid', uid, 'creado', creado, 'cultivo', cultivo, 'origen', origen, 'productos', productos, 'datos', datos, 'lote_id', lote_id, 'agricultor_receta', agricultor_receta) x
      from recetas_log where agricultor_id = a.id and datos is not null order by creado desc limit 500) t);
end $function$;

revoke all on function public.app_mis_recetas(uuid) from public;
grant execute on function public.app_mis_recetas(uuid) to anon, authenticated;
