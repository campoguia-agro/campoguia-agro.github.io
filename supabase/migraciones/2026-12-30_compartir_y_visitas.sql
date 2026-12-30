-- 2026-12-30 · Técnico comparte una copia de un agricultor con otro técnico · el agricultor ve sus visitas agendadas
-- No borra ni cambia datos existentes.
create table if not exists public.compartidos (
  id bigint generated always as identity primary key,
  origen_id uuid not null references public.agricultores(id) on delete cascade,
  destino_id uuid not null references public.agricultores(id) on delete cascade,
  agricultor_nombre text, lotes int not null default 0, creado timestamptz not null default now()
);
alter table public.compartidos enable row level security;
drop policy if exists admin_lee on public.compartidos;
create policy admin_lee on public.compartidos for select to authenticated using (es_admin());

create or replace function public.app_buscar_tecnico(p_token uuid, p_cedula text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a agricultores := _agricultor(p_token); d agricultores;
begin
  if a.rol is distinct from 'tecnico' then raise exception 'sin_permiso'; end if;
  select * into d from agricultores where cedula = regexp_replace(coalesce(p_cedula,''), '\D', '', 'g') and rol = 'tecnico' and activo and id <> a.id;
  if d.id is null then return jsonb_build_object('encontrado', false); end if;
  return jsonb_build_object('encontrado', true, 'nombre', d.nombres, 'institucion', d.institucion);
end $$;

-- copia los lotes y actividades del agricultor, sin costos ni ventas; el original no cambia
create or replace function public.app_compartir_agricultor(p_token uuid, p_cedula text, p_lotes uuid[])
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a agricultores := _agricultor(p_token); d agricultores; l lotes; nid uuid; n int := 0; om int := 0; nom text;
begin
  if a.rol is distinct from 'tecnico' then raise exception 'sin_permiso'; end if;
  if coalesce(array_length(p_lotes, 1), 0) > 100 then raise exception 'demasiados_datos'; end if;
  select * into d from agricultores where cedula = regexp_replace(coalesce(p_cedula,''), '\D', '', 'g') and rol = 'tecnico' and activo and id <> a.id;
  if d.id is null then raise exception 'tecnico_no_encontrado'; end if;
  for l in select * from lotes where id = any(p_lotes) and agricultor_id = a.id and not borrado
                                 and coalesce(trim(agricultor_nombre), '') <> '' loop
    nom := l.agricultor_nombre;
    if exists (select 1 from lotes x where x.agricultor_id = d.id and not x.borrado and lower(x.nombre) = lower(l.nombre)
               and lower(coalesce(x.agricultor_nombre,'')) = lower(l.agricultor_nombre)) then om := om + 1; continue; end if;
    nid := gen_random_uuid();
    insert into lotes select (jsonb_populate_record(null::lotes, to_jsonb(l) || jsonb_build_object('id', nid, 'agricultor_id', d.id, 'actualizado', now()))).*;
    insert into registros select (jsonb_populate_record(null::registros, to_jsonb(r) || jsonb_build_object(
        'id', gen_random_uuid(), 'agricultor_id', d.id, 'lote_id', nid, 'costo', null, 'pago_diario', null, 'costo_mano_obra', null, 'ingreso', null, 'actualizado', now())
        || case when r.actividad = 'Visita de campo' then jsonb_build_object('clima', 'sin_aviso') else '{}'::jsonb end)).*
      from registros r where r.lote_id = l.id and r.agricultor_id = a.id and not r.borrado;
    n := n + 1;
  end loop;
  if n > 0 then insert into compartidos(origen_id, destino_id, agricultor_nombre, lotes) values (a.id, d.id, nom, n); end if;
  return jsonb_build_object('copiados', n, 'omitidos', om, 'nombre', d.nombres);
end $$;

-- el agricultor ve la próxima visita que un técnico le agendó (se reconoce por su cédula en el lote del técnico)
create or replace function public.app_mis_visitas(p_token uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a agricultores := _agricultor(p_token);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('fecha', v.proxima_fecha, 'lote', v.lote, 'tecnico', v.tecnico) order by v.proxima_fecha), '[]')
    from (select distinct on (l.id) r.proxima_fecha, r.clima, l.nombre as lote, t.nombres as tecnico
            from lotes l join agricultores t on t.id = l.agricultor_id and t.rol = 'tecnico' and t.activo
            join registros r on r.lote_id = l.id and r.agricultor_id = t.id and not r.borrado and r.actividad = 'Visita de campo'
           where not l.borrado and l.agricultor_cedula = a.cedula and t.id <> a.id
           order by l.id, r.fecha desc, r.creado desc) v
   where v.proxima_fecha >= (now() at time zone 'America/Guayaquil')::date and coalesce(v.clima, '') <> 'sin_aviso');
end $$;

revoke all on function public.app_buscar_tecnico(uuid, text), public.app_compartir_agricultor(uuid, text, uuid[]), public.app_mis_visitas(uuid) from public;
grant execute on function public.app_buscar_tecnico(uuid, text), public.app_compartir_agricultor(uuid, text, uuid[]), public.app_mis_visitas(uuid) to anon, authenticated;
