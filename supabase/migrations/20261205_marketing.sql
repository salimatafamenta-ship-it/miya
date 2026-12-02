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
