-- Indicateur de version des robots (espace créateur › Robots et versions).
-- Additif : deux colonnes facultatives sur robots_actifs (le signal de vie existant ne change pas).
-- Retour arrière : supabase/rollback/20261218_robots_version_down.sql
alter table public.robots_actifs add column if not exists version text check (version is null or length(version) <= 64);
alter table public.robots_actifs add column if not exists demarre_le timestamptz;
alter table public.robots_actifs add column if not exists construit_le timestamptz;
