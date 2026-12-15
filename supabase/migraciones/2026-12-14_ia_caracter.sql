-- Carácter ácido-base de los ingredientes activos (decide la vía xilema / floema junto con el pKa)
alter table public.ia_propiedades add column if not exists caracter text check (caracter is null or caracter in ('ácido', 'base', 'neutro', 'anfótero'));
update public.ia_propiedades set caracter = 'ácido' where ia in ('2,4-d (ácido)', 'asulam', 'bispyribac sodio', 'etefon', 'fosfonato de potasio', 'metam', 'nicosulfuron', 'quinclorac');
update public.ia_propiedades set caracter = 'base' where ia in ('ametoctradin', 'atrazina', 'carboxin', 'diazinon', 'difenoconazol', 'emamectina benzoato', 'pendimetalina', 'thiocyclam hydrogen oxalate', 'tiabendazol');
update public.ia_propiedades set caracter = 'anfótero' where ia in ('glifosato', 'kasugamicina');
update public.ia_propiedades set caracter = 'neutro' where caracter is null and pka ~* '^sin disociaci';
update public.ia_propiedades set caracter = 'ácido' where caracter is null and pka ~* '\(ácido';
update public.ia_propiedades set caracter = 'base' where caracter is null and pka ~* '\(base';
