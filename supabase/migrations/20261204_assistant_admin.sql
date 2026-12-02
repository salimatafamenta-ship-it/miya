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
