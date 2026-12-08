-- Cartes « Mutuelles et plateformes » (créatrice) : habitudes de base de chaque plateforme / mutuelle, process
-- partagés entre plusieurs plateformes, consignes de navigation. Les magasins voient ces réglages par défaut dans
-- « Habitudes du magasin » et peuvent les modifier (leur version, rangée comme avant dans magasins.parametres, gagne).
-- Remplace la table modes_envoi_pec du Lot 2 (jamais utilisée : retirée seulement si elle est vide).
-- Aucune donnée existante n'est modifiée.

-- Process partagés : décrits une fois, choisis pour plusieurs plateformes (ex. TP+ et SP Santé)
create table if not exists public.process_partages (
  id uuid primary key default gen_random_uuid(),
  nom text not null check (length(nom) between 1 and 120),
  etape text not null check (etape in ('pec', 'facturation')),
  mode text not null check (mode in ('portail', 'logiciel', 'email', 'teletransmission', 'autre')),
  email text not null default '' check (length(email) <= 200),
  pieces text[] not null default '{}',
  details text not null default '' check (length(details) <= 2000),
  updated_at timestamptz not null default now()
);

-- Une carte par plateforme ou mutuelle du catalogue commun
create table if not exists public.cartes_catalogue (
  id uuid primary key default gen_random_uuid(),
  plateforme_id uuid references public.plateformes_tp(id) on delete cascade,
  mutuelle_id uuid references public.mutuelles(id) on delete cascade,
  reponses jsonb not null default '{}'::jsonb,
  process_pec_id uuid references public.process_partages(id) on delete set null,
  process_facturation_id uuid references public.process_partages(id) on delete set null,
  consignes text not null default '' check (length(consignes) <= 8000),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(plateforme_id, mutuelle_id) = 1)
);
create unique index if not exists cartes_catalogue_plateforme_idx on public.cartes_catalogue (plateforme_id) where plateforme_id is not null;
create unique index if not exists cartes_catalogue_mutuelle_idx on public.cartes_catalogue (mutuelle_id) where mutuelle_id is not null;
create index if not exists cartes_catalogue_pec_idx on public.cartes_catalogue (process_pec_id);
create index if not exists cartes_catalogue_facturation_idx on public.cartes_catalogue (process_facturation_id);

-- Lecture : tout magasin connecté lit les cartes des entrées qu'il voit (publiées) et les process.
-- Écriture : aucune politique = seulement le serveur (créatrice, client administrateur).
alter table public.process_partages enable row level security;
alter table public.cartes_catalogue enable row level security;
drop policy if exists process_partages_lecture on public.process_partages;
create policy process_partages_lecture on public.process_partages for select to authenticated using (true);
drop policy if exists cartes_catalogue_lecture on public.cartes_catalogue;
create policy cartes_catalogue_lecture on public.cartes_catalogue for select to authenticated using (
  exists (select 1 from public.plateformes_tp p where p.id = plateforme_id)
  or exists (select 1 from public.mutuelles m where m.id = mutuelle_id));
grant select on public.process_partages, public.cartes_catalogue to authenticated;

-- Le réglage « mode d'envoi des PEC » du Lot 2 est remplacé par les cartes : table retirée si elle est vide
do $$
declare vide boolean;
begin
  if to_regclass('public.modes_envoi_pec') is not null then
    execute 'select not exists (select 1 from public.modes_envoi_pec)' into vide;
    if vide then execute 'drop table public.modes_envoi_pec'; end if;
  end if;
end $$;
