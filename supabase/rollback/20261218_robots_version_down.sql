-- Retour arrière de 20261218_robots_version.sql (le code continue de fonctionner : il renvoie le signal de vie sans version).
alter table public.robots_actifs drop column if exists construit_le;
alter table public.robots_actifs drop column if exists demarre_le;
alter table public.robots_actifs drop column if exists version;
