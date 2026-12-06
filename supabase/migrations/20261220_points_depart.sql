-- Additif. Les quatre départs historiques et les lignes savoir_faire restent intacts.
create table public.points_depart (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  magasin_id uuid references auth.users(id) on delete cascade,
  nom text not null check (length(btrim(nom)) between 1 and 120),
  description text not null default '' check (length(description) <= 1500),
  heritage text not null check (heritage in ('pec', 'devis', 'facturer', 'ra')),
  processus_id uuid not null references public.savoir_faire(id) on delete restrict,
  requis text[] not null default '{}',
  documents text[] not null default '{}',
  deja_realise text not null default '',
  position integer not null default 0,
  actif boolean not null default true,
  publie boolean not null default false
);
alter table public.points_depart enable row level security;
create policy points_lecture on public.points_depart for select to authenticated using (
  owner_id = (select auth.uid()) or (actif and publie and (magasin_id is null or magasin_id = (select auth.uid())))
);
create policy points_editeur on public.points_depart for all to authenticated
using (owner_id = (select auth.uid()) and (select auth.jwt()) -> 'app_metadata' ->> 'role' = 'admin')
with check (owner_id = (select auth.uid()) and (select auth.jwt()) -> 'app_metadata' ->> 'role' = 'admin'
  and exists (select 1 from public.savoir_faire sf where sf.id = processus_id and sf.owner_id = (select auth.uid()) and sf.declencheur <> 'etape'));
grant select, insert, update, delete on public.points_depart to authenticated;

create table public.methodes_competences (
  competence_id uuid not null references public.savoir_faire(id) on delete cascade,
  methode_id uuid not null references public.savoir_faire(id) on delete cascade,
  magasin_id uuid references auth.users(id) on delete cascade,
  plateforme text not null check (length(btrim(plateforme)) between 1 and 120),
  variante text not null default '' check (length(variante) <= 120),
  primary key (competence_id, methode_id),
  check (competence_id <> methode_id)
);
alter table public.methodes_competences enable row level security;
create policy methodes_lecture on public.methodes_competences for select to authenticated using (
  exists (select 1 from public.savoir_faire sf where sf.id = competence_id and
    (sf.owner_id = (select auth.uid()) or (sf.publie and (magasin_id is null or magasin_id = (select auth.uid())))))
);
create policy methodes_editeur on public.methodes_competences for all to authenticated using (
  (select auth.jwt()) -> 'app_metadata' ->> 'role' = 'admin'
  and exists (select 1 from public.savoir_faire sf where sf.id = competence_id and sf.owner_id = (select auth.uid()))
) with check (
  (select auth.jwt()) -> 'app_metadata' ->> 'role' = 'admin'
  and exists (select 1 from public.savoir_faire sf where sf.id = competence_id and sf.owner_id = (select auth.uid()) and sf.declencheur = 'etape')
  and exists (select 1 from public.savoir_faire sf where sf.id = methode_id and sf.owner_id = (select auth.uid()) and sf.declencheur = 'etape')
);
grant select, insert, update, delete on public.methodes_competences to authenticated;
