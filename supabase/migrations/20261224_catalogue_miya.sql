-- Métadonnées additives. Les identifiants, procédures et versions existantes restent inchangés.
alter table public.savoir_faire add column if not exists famille_metier text
  check (famille_metier is null or famille_metier in ('connexion', 'clients', 'ordonnances', 'devis',
    'tiers_payant', 'derogations', 'commandes', 'facturation', 'paiements', 'documents', 'stock'));

-- Références documentaires privées. Aucune copie des ressources externes ni aucun contenu client.
create table public.documentation_plateforme (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  acces_id uuid not null references public.acces(id) on delete cascade,
  titre text not null check (length(btrim(titre)) between 1 and 150),
  url text not null check (url like 'https://%' and length(url) <= 2000),
  source text not null check (length(btrim(source)) between 1 and 150),
  edition text not null default '' check (length(edition) <= 80),
  verifie_le date,
  cree_le timestamptz not null default now(),
  unique (acces_id, url)
);

alter table public.documentation_plateforme enable row level security;
create policy documentation_proprietaire on public.documentation_plateforme for all to authenticated
using (owner_id = (select auth.uid()))
with check (
  owner_id = (select auth.uid()) and exists (
    select 1 from public.acces a where a.id = acces_id and a.owner_id = (select auth.uid())
  )
);
grant select, insert, update, delete on public.documentation_plateforme to authenticated;
