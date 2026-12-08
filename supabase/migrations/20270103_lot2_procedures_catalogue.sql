-- Lot 2 : procédures de navigation, leçons et documentation rattachées au catalogue (plateformes / mutuelles),
-- et mode d'envoi des prises en charge (défaut commun + particularité du magasin).
-- Strictement additif : colonnes facultatives + une nouvelle table. Aucune donnée existante n'est modifiée.

alter table public.savoir_faire add column if not exists plateforme_id uuid references public.plateformes_tp(id) on delete set null;
alter table public.savoir_faire add column if not exists mutuelle_id uuid references public.mutuelles(id) on delete set null;
create index if not exists savoir_faire_plateforme_idx on public.savoir_faire (plateforme_id) where plateforme_id is not null;
create index if not exists savoir_faire_mutuelle_idx on public.savoir_faire (mutuelle_id) where mutuelle_id is not null;

alter table public.lecons add column if not exists plateforme_id uuid references public.plateformes_tp(id) on delete set null;
alter table public.lecons add column if not exists mutuelle_id uuid references public.mutuelles(id) on delete set null;
create index if not exists lecons_plateforme_idx on public.lecons (plateforme_id) where plateforme_id is not null;
create index if not exists lecons_mutuelle_idx on public.lecons (mutuelle_id) where mutuelle_id is not null;

alter table public.documentation_plateforme add column if not exists plateforme_id uuid references public.plateformes_tp(id) on delete set null;
alter table public.documentation_plateforme add column if not exists mutuelle_id uuid references public.mutuelles(id) on delete set null;
create index if not exists documentation_plateforme_catalogue_idx on public.documentation_plateforme (plateforme_id) where plateforme_id is not null;
create index if not exists documentation_mutuelle_catalogue_idx on public.documentation_plateforme (mutuelle_id) where mutuelle_id is not null;

-- Comment envoyer les prises en charge : owner_id NULL = défaut fixé par le créateur ; sinon particularité du magasin (elle gagne).
create table if not exists public.modes_envoi_pec (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade,
  plateforme_id uuid references public.plateformes_tp(id) on delete cascade,
  mutuelle_id uuid references public.mutuelles(id) on delete cascade,
  mode text not null check (mode in ('plateforme', 'email', 'manuel')),
  email text not null default '' check (length(email) <= 200),
  pieces text not null default '' check (length(pieces) <= 1000),
  note text not null default '' check (length(note) <= 1000),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(plateforme_id, mutuelle_id) = 1)
);
create unique index if not exists modes_envoi_pec_plateforme_idx
  on public.modes_envoi_pec (coalesce(owner_id, '00000000-0000-0000-0000-000000000000'::uuid), plateforme_id) where plateforme_id is not null;
create unique index if not exists modes_envoi_pec_mutuelle_idx
  on public.modes_envoi_pec (coalesce(owner_id, '00000000-0000-0000-0000-000000000000'::uuid), mutuelle_id) where mutuelle_id is not null;
create index if not exists modes_envoi_pec_owner_idx on public.modes_envoi_pec (owner_id);

alter table public.modes_envoi_pec enable row level security;
-- Lecture : ses particularités + les défauts communs des entrées du catalogue qu'il voit (publiées, sous-requêtes soumises à la RLS)
drop policy if exists modes_envoi_pec_lecture on public.modes_envoi_pec;
create policy modes_envoi_pec_lecture on public.modes_envoi_pec for select to authenticated
  using (owner_id = (select auth.uid()) or (owner_id is null and (
    exists (select 1 from public.plateformes_tp p where p.id = plateforme_id)
    or exists (select 1 from public.mutuelles m where m.id = mutuelle_id))));
-- Écriture : ses propres particularités seulement (les défauts communs passent par le serveur, créateur uniquement)
drop policy if exists modes_envoi_pec_ecriture on public.modes_envoi_pec;
create policy modes_envoi_pec_ecriture on public.modes_envoi_pec for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid())
    and (plateforme_id is null or exists (select 1 from public.plateformes_tp p where p.id = plateforme_id))
    and (mutuelle_id is null or exists (select 1 from public.mutuelles m where m.id = mutuelle_id)));
grant select, insert, update, delete on public.modes_envoi_pec to authenticated;
