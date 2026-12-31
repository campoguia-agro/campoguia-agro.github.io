-- El panel del administrador no podía leer estas tablas (403). Las políticas RLS (es_admin) siguen limitando quién entra.
grant select, insert, update, delete on public.ia_propiedades, public.otros_productos, public.recetas_log, public.solicitudes_visita, public.sugerencias to authenticated;
grant usage on sequence public.otros_productos_id_seq to authenticated;
