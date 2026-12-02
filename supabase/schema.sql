-- =====================================================================
-- Optique Agents — schéma initial
-- Chaque opticien ne voit QUE ses propres données (RLS sur owner_id).
-- À exécuter dans Supabase > SQL Editor (ou via `supabase migration new init`).
-- =====================================================================

-- ---------- Magasin (profil de l'opticien) ----------
create table public.magasins (
  owner_id      uuid primary key references auth.users(id) on delete cascade,
  nom           text not null default '',
  adresse       text not null default '',
  siret         text not null default '',
  numero_adeli  text not null default '',   -- n° ADELI / RPPS de l'opticien
  finess        text not null default '',
  telephone     text not null default '',
  email         text not null default '',
  mentions_facture text not null default '', -- IBAN, conditions de paiement, etc.
  -- totale : Claude exécute seul (PEC, commandes, archivage) ; validation : l'opticien lance chaque mission
  autonomie     text not null default 'totale' check (autonomie in ('totale', 'validation')),
  parametres    jsonb not null default '{}'::jsonb,  -- réponses au questionnaire d'accueil
  -- cloud : robot hébergé (Railway) ; local : robot sur le PC du magasin, dans Chrome (mots de passe enregistrés)
  robot         text not null default 'cloud' check (robot in ('cloud', 'local')),
  -- Mode démo : aucun appel à Claude (aucun crédit), les missions passent directement la main à l'opticien
  mode_demo     boolean not null default false,
  onboarding_termine boolean not null default false,
  created_at    timestamptz not null default now()
);

-- ---------- Clients du magasin ----------
create table public.clients (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nom            text not null,
  prenom         text not null default '',
  date_naissance date,
  telephone      text not null default '',
  email          text not null default '',
  mutuelle       text not null default '',
  notes          text not null default '',
  created_at     timestamptz not null default now()
);
create index clients_owner_idx on public.clients(owner_id);

-- ---------- Dossiers (un par client / affaire), façon gestion de projet ----------
create table public.dossiers (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_id   uuid references public.clients(id) on delete set null,
  titre       text not null,                 -- ex. « MARTIN Sophie — progressifs »
  etape       text not null default 'nouveau'
              check (etape in ('nouveau', 'devis', 'commande', 'montage', 'livre', 'facture', 'paye', 'clos')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index dossiers_owner_idx on public.dossiers(owner_id, updated_at desc);
create index dossiers_titre_idx on public.dossiers(owner_id, lower(titre));

-- Journal d'observations : ce qui a été fait, par l'IA ou l'opticien
create table public.observations (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dossier_id  uuid not null references public.dossiers(id) on delete cascade,
  auteur      text not null default 'ia' check (auteur in ('ia', 'opticien')),
  agent_id    text,
  texte       text not null,
  created_at  timestamptz not null default now()
);
create index observations_dossier_idx on public.observations(dossier_id, created_at desc);
create index observations_owner_idx on public.observations(owner_id);

-- Documents conservés (scans, photos, pièces jointes) — fichiers dans Storage « documents »
create table public.documents (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dossier_id  uuid references public.dossiers(id) on delete set null,
  nom         text not null,
  type        text not null default '',
  chemin      text not null,                 -- {owner_id}/{uuid}-{nom}
  source      text not null default 'scan',  -- scan | email | genere | portail
  envoye_logiciel boolean not null default false, -- déposé dans le logiciel de l'opticien
  temporaire  boolean not null default false, -- ex. ordonnance : supprimé dès son dépôt dans le logiciel
  created_at  timestamptz not null default now()
);
create index documents_dossier_idx on public.documents(dossier_id);
create index documents_owner_idx on public.documents(owner_id, created_at desc);

-- ---------- Factures ----------
create type public.statut_facture as enum
  ('brouillon', 'emise', 'payee_partiel', 'payee', 'en_retard', 'annulee');

create table public.factures (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_id       uuid references public.clients(id) on delete set null,
  client_nom      text not null default '',
  numero          text not null,
  date_emission   date not null default current_date,
  echeance        date,
  montant_ttc     numeric(10,2) not null default 0,
  part_secu       numeric(10,2) not null default 0,
  part_mutuelle   numeric(10,2) not null default 0,
  reste_a_charge  numeric(10,2) not null default 0,
  montant_paye    numeric(10,2) not null default 0,
  statut          public.statut_facture not null default 'brouillon',
  details         jsonb not null default '{}'::jsonb,   -- lignes générées par l'agent facturation
  created_at      timestamptz not null default now(),
  unique (owner_id, numero)
);
create index factures_owner_statut_idx on public.factures(owner_id, statut);
create index factures_client_idx on public.factures(client_id);

-- ---------- Paiements (client, Sécu, mutuelle) ----------
create type public.payeur as enum ('client', 'secu', 'mutuelle');

create table public.paiements (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  facture_id  uuid not null references public.factures(id) on delete cascade,
  montant     numeric(10,2) not null check (montant > 0),
  payeur      public.payeur not null,
  mode        text not null default '',   -- CB, chèque, virement, tiers payant…
  date_paiement date not null default current_date,
  created_at  timestamptz not null default now()
);
create index paiements_facture_idx on public.paiements(facture_id);
create index paiements_owner_idx on public.paiements(owner_id);

-- Recalcule montant_paye et le statut d'une facture à chaque paiement.
-- SECURITY INVOKER : s'exécute avec les droits (et la RLS) de l'opticien connecté.
create or replace function public.maj_statut_facture()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_facture uuid := coalesce(new.facture_id, old.facture_id);
  v_total   numeric(10,2);
begin
  select coalesce(sum(montant), 0) into v_total
  from public.paiements where facture_id = v_facture;

  update public.factures f
     set montant_paye = v_total,
         statut = case
           when f.statut = 'annulee' then f.statut
           when v_total >= f.montant_ttc and f.montant_ttc > 0 then 'payee'::public.statut_facture
           when v_total > 0 then 'payee_partiel'::public.statut_facture
           else f.statut
         end
   where f.id = v_facture;
  return null;
end;
$$;

create trigger paiements_maj_facture
after insert or update or delete on public.paiements
for each row execute function public.maj_statut_facture();

-- ---------- Prises en charge mutuelle (PEC) ----------
create table public.prises_en_charge (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dossier_id      uuid references public.dossiers(id) on delete set null,
  run_id          uuid,                         -- résultat de l'agent qui l'a préparée
  client_nom      text not null default '',
  organisme       text not null default '',     -- mutuelle / AMC
  plateforme      text not null default '',     -- Almerys, Viamedis, SP Santé, Kalixia…
  numero_pec      text not null default '',     -- n° d'accord renvoyé par la plateforme
  montant_demande numeric(10,2),
  montant_accorde numeric(10,2),
  statut          text not null default 'a_envoyer' check (statut in
                  ('a_envoyer', 'envoyee', 'accordee', 'refusee', 'annulation_demandee', 'annulee')),
  motif           text not null default '',     -- motif de refus ou d'annulation
  date_validite   date,
  details         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index pec_owner_statut_idx on public.prises_en_charge(owner_id, statut);
create index pec_dossier_idx on public.prises_en_charge(dossier_id);
create index pec_numero_idx on public.prises_en_charge(owner_id, numero_pec);

-- ---------- Coffre-fort des accès (logiciel opticien, portails mutuelles, verriers) ----------
create table public.acces (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nom           text not null,                  -- ex. « Almerys », « Essilor Optifacts », « Mon logiciel »
  type          text not null check (type in ('logiciel', 'portail_mutuelle', 'verrier', 'autre')),
  url           text not null,
  identifiant   text not null,
  mot_de_passe_chiffre text not null,           -- AES-256-GCM ; jamais montré à Claude ni au navigateur
  consignes     text not null default '',       -- astuces : « menu Tiers payant > Nouvelle demande »
  created_at    timestamptz not null default now()
);
create index acces_owner_idx on public.acces(owner_id, type);

-- ---------- Missions exécutées par l'agent connecté (navigateur piloté par Claude) ----------
create table public.missions (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dossier_id   uuid references public.dossiers(id) on delete set null,
  pec_id       uuid references public.prises_en_charge(id) on delete set null,
  acces_id     uuid references public.acces(id) on delete set null,
  type         text not null,                   -- envoyer_pec | annuler_pec | commander_verres | archiver_document
  titre        text not null,
  instructions text not null,
  donnees      jsonb not null default '{}'::jsonb,
  document_ids uuid[] not null default '{}',     -- fichiers à déposer sur le site
  autres_acces_ids uuid[] not null default '{}', -- autres sites de la même mission (ex. logiciel + plateforme)
  statut       text not null default 'en_attente' check (statut in
               ('a_valider', 'en_attente', 'en_cours', 'prise_en_main', 'terminee', 'echec', 'besoin_humain', 'annulee')),
  resultat     jsonb not null default '{}'::jsonb,
  journal      jsonb not null default '[]'::jsonb, -- étapes et raisonnement de l'agent
  capture      text not null default '',          -- chemin de la dernière capture d'écran (preuve)
  tentatives   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index missions_file_idx on public.missions(statut, created_at);
create index missions_owner_idx on public.missions(owner_id, created_at desc);
create index missions_dossier_idx on public.missions(dossier_id);

-- ---------- Stock de montures (alimenté par scan) ----------
create table public.montures (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  marque         text not null default '',
  modele         text not null default '',
  reference      text not null default '',
  coloris        text not null default '',
  calibre        text not null default '',   -- ex. 52-18-140
  ean            text not null default '',
  matiere        text not null default '',
  genre          text not null default '',
  fournisseur    text not null default '',
  prix_achat_ht  numeric(10,2),
  prix_vente_ttc numeric(10,2),
  quantite       integer not null default 0 check (quantite >= 0),
  created_at     timestamptz not null default now(),
  unique (owner_id, marque, reference, coloris, calibre)
);
create index montures_owner_idx on public.montures(owner_id);
create index montures_ean_idx on public.montures(owner_id, ean);

-- ---------- Historique des exécutions d'agents ----------
create table public.agent_runs (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  agent_id    text not null,
  client_id   uuid references public.clients(id) on delete set null,
  facture_id  uuid references public.factures(id) on delete set null,
  input       jsonb not null default '{}'::jsonb,
  output      jsonb,
  statut      text not null default 'ok',      -- ok | erreur | refus
  created_at  timestamptz not null default now()
);
create index agent_runs_owner_created_idx on public.agent_runs(owner_id, created_at desc);

-- ---------- Tâches « À faire » de l'opticien ----------
-- Créées par les agents, les tâches planifiées ou le tri des emails.
-- `lien` contient le brouillon prêt à envoyer, les montures à ajouter, etc.
create table public.taches (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  titre       text not null,
  detail      text not null default '',
  type        text not null default 'autre',   -- relance | email | stock | synthese | autre
  statut      text not null default 'a_faire' check (statut in ('a_faire', 'fait')),
  facture_id  uuid references public.factures(id) on delete cascade,
  lien        jsonb not null default '{}'::jsonb,
  source      text not null default 'agent',   -- agent | planifie | email
  created_at  timestamptz not null default now()
);
create index taches_owner_statut_idx on public.taches(owner_id, statut, created_at desc);
create index taches_facture_idx on public.taches(facture_id);

-- ---------- Tâches planifiées ----------
create table public.taches_planifiees (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type               text not null check (type in ('relances_impayes', 'synthese_hebdo', 'tri_emails')),
  actif              boolean not null default true,
  derniere_execution timestamptz,
  unique (owner_id, type)
);

-- ---------- Boîte mail connectée (IMAP/SMTP) ----------
create table public.boites_mail (
  owner_id      uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  email         text not null,
  imap_host     text not null,
  imap_port     integer not null default 993,
  smtp_host     text not null,
  smtp_port     integer not null default 465,
  utilisateur   text not null,
  mot_de_passe_chiffre text not null,  -- AES-256-GCM, clé uniquement côté serveur
  dernier_uid   bigint not null default 0,
  created_at    timestamptz not null default now()
);

create table public.emails (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  message_id  text not null default '',
  expediteur  text not null default '',
  sujet       text not null default '',
  recu_le     timestamptz,
  categorie   text not null default '',
  resume      text not null default '',
  action      text not null default '',
  urgence     text not null default 'normale',
  contenu     text not null default '',       -- texte de l'email (tronqué)
  reponse_objet text not null default '',
  reponse     text not null default '',       -- brouillon préparé par l'agent
  statut      text not null default 'a_traiter' check (statut in ('a_traiter', 'repondu', 'classe')),
  run_id      uuid references public.agent_runs(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (owner_id, message_id)
);
create index emails_owner_idx on public.emails(owner_id, created_at desc);

-- =====================================================================
-- RLS : chaque opticien n'accède qu'à ses lignes
-- =====================================================================
alter table public.magasins   enable row level security;
alter table public.clients    enable row level security;
alter table public.factures   enable row level security;
alter table public.paiements  enable row level security;
alter table public.agent_runs enable row level security;
alter table public.montures   enable row level security;
alter table public.taches     enable row level security;
alter table public.taches_planifiees enable row level security;
alter table public.boites_mail enable row level security;
alter table public.emails     enable row level security;
alter table public.dossiers   enable row level security;
alter table public.observations enable row level security;
alter table public.documents  enable row level security;
alter table public.prises_en_charge enable row level security;
alter table public.acces      enable row level security;
alter table public.missions   enable row level security;

-- Liens vers les dossiers
alter table public.taches     add column dossier_id uuid references public.dossiers(id) on delete cascade;
alter table public.agent_runs add column dossier_id uuid references public.dossiers(id) on delete set null;
alter table public.factures   add column dossier_id uuid references public.dossiers(id) on delete set null;
create index taches_dossier_idx on public.taches(dossier_id);
create index agent_runs_dossier_idx on public.agent_runs(dossier_id);
create index factures_dossier_idx on public.factures(dossier_id);

do $$
declare t text;
begin
  foreach t in array array['magasins','clients','factures','paiements','agent_runs','montures',
                           'taches','taches_planifiees','boites_mail','emails',
                           'dossiers','observations','documents','prises_en_charge','acces','missions'] loop
    execute format(
      'create policy "%1$s_select_own" on public.%1$s for select to authenticated using ((select auth.uid()) = owner_id)', t);
    execute format(
      'create policy "%1$s_insert_own" on public.%1$s for insert to authenticated with check ((select auth.uid()) = owner_id)', t);
    execute format(
      'create policy "%1$s_update_own" on public.%1$s for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id)', t);
    execute format(
      'create policy "%1$s_delete_own" on public.%1$s for delete to authenticated using ((select auth.uid()) = owner_id)', t);
    execute format('grant select, insert, update, delete on public.%1$s to authenticated', t);
  end loop;
end $$;

-- Le mot de passe chiffré de la boîte mail n'est jamais relu par le navigateur
revoke select on public.boites_mail from authenticated;
grant select (owner_id, email, imap_host, imap_port, smtp_host, smtp_port, utilisateur, dernier_uid, created_at)
  on public.boites_mail to authenticated;

-- =====================================================================
-- Amélioration continue (partagée entre tous les magasins)
-- =====================================================================
-- Retours de l'opticien sur un résultat d'agent, ou rejet reçu (mutuelle, Sécu…)
create table public.retours (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  run_id      uuid references public.agent_runs(id) on delete cascade,
  agent_id    text not null,
  correct     boolean not null,
  commentaire text not null default '',     -- ex. « rejet Almerys : code LPP verres erroné »
  correction  text not null default '',     -- ce qu'il aurait fallu faire / répondre
  traite      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index retours_non_traites_idx on public.retours(traite, created_at);
alter table public.retours enable row level security;
create policy "retours_select_own" on public.retours for select to authenticated using ((select auth.uid()) = owner_id);
create policy "retours_insert_own" on public.retours for insert to authenticated with check ((select auth.uid()) = owner_id);
grant select, insert on public.retours to authenticated;

-- Leçons anonymisées tirées des retours, injectées dans les prompts de TOUS les magasins
-- une fois validées par l'administrateur de la plateforme.
create table public.lecons (
  id          uuid primary key default gen_random_uuid(),
  agent_id    text not null,
  texte       text not null,
  occurrences integer not null default 1,
  origine     text not null default 'retours' check (origine in ('retours', 'admin')),
  statut      text not null default 'proposee' check (statut in ('proposee', 'validee', 'rejetee')),
  created_at  timestamptz not null default now()
);
create index lecons_agent_statut_idx on public.lecons(agent_id, statut);
alter table public.lecons enable row level security;
-- Les opticiens ne lisent que les leçons validées ; l'écriture se fait côté serveur (clé secrète).
create policy "lecons_lecture_validees" on public.lecons for select to authenticated using (statut = 'validee');
grant select on public.lecons to authenticated;

-- Les mots de passe chiffrés des accès ne sont jamais relus par le navigateur
revoke select on public.acces from authenticated;
grant select (id, owner_id, nom, type, url, identifiant, consignes, created_at) on public.acces to authenticated;

-- Un paiement ne peut viser qu'une facture du même opticien
create policy "paiements_facture_du_meme_owner" on public.paiements
  as restrictive for insert to authenticated
  with check (exists (
    select 1 from public.factures f
    where f.id = facture_id and f.owner_id = (select auth.uid())
  ));

-- Prise en main en direct : clics / saisies de l'opticien transmis au robot
create table public.commandes_mission (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  mission_id  uuid not null references public.missions(id) on delete cascade,
  type        text not null check (type in ('prendre', 'rendre', 'clic', 'double_clic', 'texte', 'touche', 'defiler', 'consigne', 'arreter')),
  donnees     jsonb not null default '{}'::jsonb,
  traite      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index commandes_mission_file_idx on public.commandes_mission(mission_id, traite, created_at);
create index commandes_mission_owner_idx on public.commandes_mission(owner_id);
alter table public.commandes_mission enable row level security;
create policy "commandes_select_own" on public.commandes_mission for select to authenticated using ((select auth.uid()) = owner_id);
create policy "commandes_insert_own" on public.commandes_mission for insert to authenticated
  with check ((select auth.uid()) = owner_id and exists (
    select 1 from public.missions m where m.id = mission_id and m.owner_id = (select auth.uid())));
grant select, insert on public.commandes_mission to authenticated;

-- Savoir-faire du robot : procédures montrées (démonstration) ou écrites par l'opticien
create table public.savoir_faire (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  acces_id    uuid references public.acces(id) on delete cascade,
  titre       text not null,
  procedure   text not null default '',
  origine     text not null default 'demonstration' check (origine in ('demonstration', 'ecrit')),
  mission_id  uuid references public.missions(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index savoir_faire_owner_idx on public.savoir_faire(owner_id, acces_id);
create index savoir_faire_acces_idx on public.savoir_faire(acces_id);
create index savoir_faire_mission_idx on public.savoir_faire(mission_id);
alter table public.savoir_faire enable row level security;
create policy "savoir_faire_select_own" on public.savoir_faire for select to authenticated using ((select auth.uid()) = owner_id);
create policy "savoir_faire_insert_own" on public.savoir_faire for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "savoir_faire_update_own" on public.savoir_faire for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "savoir_faire_delete_own" on public.savoir_faire for delete to authenticated using ((select auth.uid()) = owner_id);
grant select, insert, update, delete on public.savoir_faire to authenticated;

-- Planification des savoir-faire (ex. « tous les lundis à 9 h : relancer les PEC en attente sur Almerys »)
create table public.planifications (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  savoir_faire_id    uuid not null references public.savoir_faire(id) on delete cascade,
  frequence          text not null check (frequence in ('quotidien', 'hebdomadaire', 'mensuel')),
  heure              integer not null default 9 check (heure between 0 and 23),   -- heure de Paris
  jour_semaine       integer check (jour_semaine between 1 and 7),               -- 1 = lundi
  jour_mois          integer check (jour_mois between 1 and 28),
  actif              boolean not null default true,
  derniere_execution timestamptz,
  created_at         timestamptz not null default now()
);
create index planifications_owner_idx on public.planifications(owner_id);
create index planifications_sf_idx on public.planifications(savoir_faire_id);
create index planifications_actif_idx on public.planifications(actif);
alter table public.planifications enable row level security;
create policy "planifications_select_own" on public.planifications for select to authenticated using ((select auth.uid()) = owner_id);
create policy "planifications_insert_own" on public.planifications for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "planifications_update_own" on public.planifications for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "planifications_delete_own" on public.planifications for delete to authenticated using ((select auth.uid()) = owner_id);
grant select, insert, update, delete on public.planifications to authenticated;

-- Signal de vie des robots (la plateforme prévient l'opticien si aucun robot ne tourne)
create table public.robots_actifs (
  cle        text primary key,            -- cloud, ou local:<owner_id>
  mode       text not null check (mode in ('cloud', 'local')),
  owner_id   uuid references auth.users(id) on delete cascade,
  vu_le      timestamptz not null default now()
);
create index robots_actifs_owner_idx on public.robots_actifs(owner_id);
alter table public.robots_actifs enable row level security;
create policy "robots_lecture" on public.robots_actifs for select to authenticated
  using (owner_id is null or owner_id = (select auth.uid()));
grant select on public.robots_actifs to authenticated;

-- Index des clés étrangères (performances des jointures et suppressions)
create index dossiers_client_idx on public.dossiers(client_id);
create index missions_pec_idx on public.missions(pec_id);
create index missions_acces_idx on public.missions(acces_id);
create index agent_runs_client_idx on public.agent_runs(client_id);
create index agent_runs_facture_idx on public.agent_runs(facture_id);
create index emails_run_idx on public.emails(run_id);
create index retours_owner_idx on public.retours(owner_id);
create index retours_run_idx on public.retours(run_id);

-- ---------- Stockage privé des documents ----------
insert into storage.buckets (id, name, public) values ('documents', 'documents', false)
on conflict (id) do nothing;

-- Chaque opticien n'accède qu'à son dossier {owner_id}/…
create policy "documents_lecture" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "documents_ajout" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "documents_suppression" on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Crée automatiquement la fiche magasin à l'inscription.
-- SECURITY DEFINER requis (le trigger tourne dans le schéma auth) ; fonction
-- placée hors du schéma exposé `public` pour ne pas être appelable via l'API.
create schema if not exists private;
create or replace function private.creer_magasin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.magasins (owner_id, email) values (new.id, coalesce(new.email, ''));
  insert into public.taches_planifiees (owner_id, type)
  values (new.id, 'relances_impayes'), (new.id, 'synthese_hebdo'), (new.id, 'tri_emails');
  return new;
end;
$$;
revoke execute on function private.creer_magasin() from public, anon, authenticated;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.creer_magasin();

-- ---------- Bloc 3 : dossiers façon Asana ----------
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

-- Sous-dossiers et type de dossier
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

-- =====================================================================
-- Marketing : prospects (formulaire du site, listes importées) et désinscription.
-- À passer APRÈS 20261204_assistant_admin.sql.
-- Lu et écrit uniquement par le serveur (clé secrète) : le formulaire public passe par une action serveur.
-- =====================================================================
create table if not exists public.prospects (
  id             uuid primary key default gen_random_uuid(),
  email          text not null,
  nom            text not null default '',
  magasin        text not null default '',
  telephone      text not null default '',
  ville          text not null default '',
  logiciel       text not null default '',
  message        text not null default '',
  source         text not null default 'site' check (source in ('site', 'import', 'manuel')),
  statut         text not null default 'nouveau'
                 check (statut in ('nouveau', 'contacte', 'rdv', 'essai', 'client', 'perdu', 'desinscrit')),
  consentement   boolean not null default false,   -- case cochée sur le site (emails Miya)
  utm            jsonb not null default '{}'::jsonb, -- source, medium, campagne de la pub
  notes          text not null default '',
  liste          text not null default '',          -- nom de la liste importée
  jeton          uuid not null default gen_random_uuid(), -- lien de désinscription
  desinscrit_le  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists prospects_email_idx on public.prospects (lower(email));
create unique index if not exists prospects_jeton_idx on public.prospects (jeton);
create index if not exists prospects_statut_idx on public.prospects (statut, created_at desc);
alter table public.prospects enable row level security;
revoke all on public.prospects from anon, authenticated;
