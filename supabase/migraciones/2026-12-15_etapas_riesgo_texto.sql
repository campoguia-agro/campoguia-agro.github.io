-- Etiqueta de riesgo propia de cada etapa (ej. «Alto riesgo de trozador y cogollero»)
alter table etapas add column if not exists riesgo_texto text;
