-- Bloc 3 : dossiers clients façon Asana (étapes, champs, résumé, commentaires, corrections)
alter table public.dossiers drop constraint if exists dossiers_etape_check;
update public.dossiers set etape = case etape
  when 'nouveau' then 'pec_a_faire' when 'montage' then 'commande' when 'livre' then 'a_facturer' else etape end;
alter table public.dossiers alter column etape set default 'pec_a_faire';
alter table public.dossiers add constraint dossiers_etape_check
  check (etape in ('pec_a_faire', 'devis', 'commande', 'a_facturer', 'facture', 'paye', 'clos'));
alter table public.dossiers add column if not exists champs jsonb not null default '{}'::jsonb;
alter table public.dossiers add column if not exists resume text not null default '';
alter table public.observations add column if not exists genre text not null default 'note'
  check (genre in ('note', 'commentaire', 'correction'));
alter table public.observations add column if not exists auteur_nom text;
create index if not exists dossiers_owner_etape_idx on public.dossiers(owner_id, etape, updated_at desc);

-- Apprentissage réservé au créateur de Miya (app_metadata.role = 'admin') :
-- ses savoir-faire sont partagés à tous les magasins (par nom de site) ; ce qu'un opticien
-- fait en mode démo n'est qu'une proposition, appliquée seulement après validation.
alter table public.savoir_faire add column if not exists partage boolean not null default false;
alter table public.savoir_faire add column if not exists statut text not null default 'valide'
  check (statut in ('propose', 'valide'));
alter table public.savoir_faire add column if not exists site text;
update public.savoir_faire sf set site = a.nom from public.acces a where a.id = sf.acces_id and sf.site is null;
create index if not exists savoir_faire_partage_idx on public.savoir_faire(site) where partage and statut = 'valide';
drop policy if exists "savoir_faire_select_own" on public.savoir_faire;
drop policy if exists "savoir_faire_insert_own" on public.savoir_faire;
drop policy if exists "savoir_faire_update_own" on public.savoir_faire;
drop policy if exists "savoir_faire_delete_own" on public.savoir_faire;
create policy "savoir_faire_select" on public.savoir_faire for select to authenticated
  using ((select auth.uid()) = owner_id or (partage and statut = 'valide'));
create policy "savoir_faire_ecriture_admin" on public.savoir_faire for all to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin' and (select auth.uid()) = owner_id)
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin' and (select auth.uid()) = owner_id);

-- Sous-dossiers (ex. lentilles rattachées au dossier lunettes) et type de dossier
alter table public.dossiers add column if not exists parent_id uuid references public.dossiers(id) on delete cascade;
alter table public.dossiers add column if not exists type text not null default 'Lunettes';
create index if not exists dossiers_parent_idx on public.dossiers(parent_id);

-- Espace admin : les tâches de Miya, écrites étape par étape par le créateur, testées puis publiées.
-- Publiée, une tâche devient une option pour tous les opticiens qui ont ce site.
alter table public.savoir_faire add column if not exists description text not null default '';
alter table public.savoir_faire add column if not exists etapes jsonb not null default '[]'::jsonb;
alter table public.savoir_faire add column if not exists declencheur text not null default 'manuel'
  check (declencheur in ('manuel', 'pec', 'devis', 'facturer', 'ra'));
alter table public.savoir_faire add column if not exists publie boolean not null default false;
create index if not exists savoir_faire_publie_idx on public.savoir_faire(site) where publie;
