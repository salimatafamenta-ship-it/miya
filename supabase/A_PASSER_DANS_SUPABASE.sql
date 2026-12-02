-- =====================================================================
-- TOUT CE QU IL FAUT PASSER DANS SUPABASE (SQL Editor, projet optique-agents), EN UNE FOIS.
-- 1) Remplacez VOTRE-EMAIL@exemple.fr tout en bas par l email de votre compte Miya.
-- 2) Collez tout ce fichier dans SQL Editor, puis Run.
-- =====================================================================


-- ##################### 20261202_bloc3_dossiers #####################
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

-- ##################### 20261203_admin_pilotage #####################
-- =====================================================================
-- Espace Admin : pilotage de la plateforme (abonnements, clients, facturation, paramètres)
-- À passer APRÈS 20261202_bloc3_dossiers.sql.
-- Ces tables ne sont écrites que par le serveur (clé secrète, réservée au créateur) :
-- l'opticien peut lire son abonnement et ses factures, jamais les modifier.
-- =====================================================================

-- ---------- Abonnement de chaque magasin ----------
create table if not exists public.abonnements (
  owner_id        uuid primary key references auth.users(id) on delete cascade,
  statut          text not null default 'essai' check (statut in ('essai', 'actif', 'suspendu', 'resilie')),
  essai_fin       date not null default ((now() at time zone 'Europe/Paris')::date + 14),
  prix_mensuel_ht numeric(10, 2),          -- null = tarif standard (paramètres)
  debut           date,                    -- début de l'abonnement payant
  fin             date,                    -- date de résiliation
  note_admin      text not null default '',
  updated_at      timestamptz not null default now()
);
alter table public.abonnements enable row level security;
drop policy if exists abonnements_select_own on public.abonnements;
create policy abonnements_select_own on public.abonnements
  for select to authenticated using ((select auth.uid()) = owner_id);
revoke all on public.abonnements from anon, authenticated;
grant select on public.abonnements to authenticated;

-- Magasins existants : essai de 14 jours à partir de l'inscription
insert into public.abonnements (owner_id, essai_fin)
select owner_id, (created_at at time zone 'Europe/Paris')::date + 14 from public.magasins
on conflict (owner_id) do nothing;

-- ---------- Factures d'abonnement (Sola Santé → magasin) ----------
create table if not exists public.factures_abonnement (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references auth.users(id) on delete cascade,
  numero        text not null unique,
  periode_debut date not null,
  periode_fin   date not null,
  libelle       text not null default 'Abonnement Miya',
  montant_ht    numeric(10, 2) not null,
  taux_tva      numeric(5, 2) not null default 20,
  statut        text not null default 'a_envoyer'
                check (statut in ('a_envoyer', 'envoyee', 'payee', 'en_retard', 'annulee')),
  emise_le      date not null default (now() at time zone 'Europe/Paris')::date,
  echeance      date not null default ((now() at time zone 'Europe/Paris')::date + 30),
  payee_le      date,
  moyen         text not null default '',   -- virement, prélèvement SEPA, carte…
  created_at    timestamptz not null default now(),
  unique (owner_id, periode_debut)
);
create index if not exists factures_abonnement_statut_idx on public.factures_abonnement(statut, echeance);
alter table public.factures_abonnement enable row level security;
drop policy if exists factures_abonnement_select_own on public.factures_abonnement;
create policy factures_abonnement_select_own on public.factures_abonnement
  for select to authenticated using ((select auth.uid()) = owner_id);
revoke all on public.factures_abonnement from anon, authenticated;
grant select on public.factures_abonnement to authenticated;

-- ---------- Paramètres de la plateforme (une seule ligne) ----------
create table if not exists public.plateforme_parametres (
  id                 int primary key default 1 check (id = 1),
  prix_mensuel_ht    numeric(10, 2) not null default 990,
  duree_essai_jours  int not null default 14 check (duree_essai_jours between 0 and 90),
  annonce            text not null default '',
  annonce_active     boolean not null default false,
  emetteur           jsonb not null default '{}'::jsonb,  -- raison sociale, adresse, SIRET, TVA, IBAN
  updated_at         timestamptz not null default now()
);
insert into public.plateforme_parametres (id) values (1) on conflict (id) do nothing;
alter table public.plateforme_parametres enable row level security;
drop policy if exists plateforme_parametres_lecture on public.plateforme_parametres;
create policy plateforme_parametres_lecture on public.plateforme_parametres
  for select to authenticated using (true);
revoke all on public.plateforme_parametres from anon, authenticated;
grant select (id, annonce, annonce_active, prix_mensuel_ht, duree_essai_jours) on public.plateforme_parametres to authenticated;

-- ---------- Inscription : le magasin démarre en essai ----------
create or replace function private.creer_magasin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare jours int;
begin
  insert into public.magasins (owner_id, email) values (new.id, coalesce(new.email, ''));
  insert into public.taches_planifiees (owner_id, type)
  values (new.id, 'relances_impayes'), (new.id, 'synthese_hebdo'), (new.id, 'tri_emails');
  select duree_essai_jours into jours from public.plateforme_parametres where id = 1;
  insert into public.abonnements (owner_id, essai_fin)
  values (new.id, (now() at time zone 'Europe/Paris')::date + coalesce(jours, 14))
  on conflict (owner_id) do nothing;
  return new;
end;
$$;
revoke execute on function private.creer_magasin() from public, anon, authenticated;

-- ---------- Le mode réel (crédits Claude) est réservé aux magasins abonnés ----------
-- Un opticien ne peut pas quitter le mode démo lui-même sans abonnement actif ;
-- le serveur (clé secrète, utilisée par le créateur) n'est pas concerné.
create or replace function private.garder_mode_demo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.mode_demo and not new.mode_demo
     and coalesce(auth.role(), '') = 'authenticated'
     and coalesce((auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
     and not exists (select 1 from public.abonnements a where a.owner_id = new.owner_id and a.statut = 'actif') then
    raise exception 'Le mode réel est disponible une fois l''abonnement activé.';
  end if;
  return new;
end;
$$;
revoke execute on function private.garder_mode_demo() from public, anon, authenticated;
drop trigger if exists magasins_garder_mode_demo on public.magasins;
create trigger magasins_garder_mode_demo before update of mode_demo on public.magasins
  for each row execute function private.garder_mode_demo();

-- ##################### 20261204_assistant_admin #####################
-- =====================================================================
-- Assistant de l'espace Admin : conversations du créateur avec Claude.
-- À passer APRÈS 20261203_admin_pilotage.sql.
-- Lues et écrites uniquement par le serveur (clé secrète, après vérification du rôle admin).
-- =====================================================================
create table if not exists public.admin_conversations (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  titre       text not null default 'Nouvelle conversation',
  messages    jsonb not null default '[]'::jsonb,   -- historique complet envoyé à Claude
  affichage   jsonb not null default '[]'::jsonb,   -- bulles et actions telles qu'affichées
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists admin_conversations_owner_idx on public.admin_conversations(owner_id, updated_at desc);
alter table public.admin_conversations enable row level security;
revoke all on public.admin_conversations from anon, authenticated;


-- ##################### Rôle admin (créateur de Miya) #####################
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
where email = 'VOTRE-EMAIL@exemple.fr';

-- ##################### Vérification #####################
select
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'dossiers' and column_name = 'parent_id') as dossiers_ok,
  (select count(*) from public.abonnements) as abonnements,
  (select count(*) from public.plateforme_parametres) as parametres,
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'admin_conversations') as assistant_ok,
  (select count(*) from auth.users where raw_app_meta_data ->> 'role' = 'admin') as comptes_admin;
