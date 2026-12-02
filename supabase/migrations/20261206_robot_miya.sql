-- Robot Miya : robot installé sur le PC d'un magasin, jumelé par un code affiché dans Miya.
-- Le robot ne reçoit jamais la clé secrète : il présente son jeton au serveur, qui vérifie
-- l'abonnement puis lui ouvre une session aux droits du magasin (RLS).

create table if not exists public.robots_magasin (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  nom text not null default 'PC du magasin',
  jeton_hash text not null unique,          -- sha256 du jeton ; le jeton lui-même n'est connu que du robot
  created_at timestamptz not null default now(),
  vu_le timestamptz,
  revoque_le timestamptz
);
create index if not exists robots_magasin_owner on public.robots_magasin(owner_id);
alter table public.robots_magasin enable row level security;
-- L'opticien voit et révoque ses robots ; la création passe par le serveur (jumelage)
create policy robots_magasin_select_own on public.robots_magasin for select using ((select auth.uid()) = owner_id);
create policy robots_magasin_update_own on public.robots_magasin for update using ((select auth.uid()) = owner_id);

create table if not exists public.codes_jumelage (
  code_hash text primary key,               -- sha256 du code à 8 caractères
  owner_id uuid not null references auth.users(id) on delete cascade,
  expire_le timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.codes_jumelage enable row level security;
-- Aucune politique : seul le serveur (clé secrète) lit et écrit les codes

-- Droits qui manquaient au robot quand il travaille avec la session du magasin
create policy commandes_update_own on public.commandes_mission for update using ((select auth.uid()) = owner_id);
-- Démonstration en mode démo : proposée au créateur, jamais partagée directement
create policy savoir_faire_proposition_own on public.savoir_faire for insert
  with check ((select auth.uid()) = owner_id and partage = false and statut = 'propose');
-- Consigne apprise pendant une prise en main : simple proposition, validée par le créateur
create policy lecons_proposition on public.lecons for insert to authenticated
  with check (statut = 'proposee');

-- Capture d'écran du robot en direct : remplacée à chaque étape (upsert = mise à jour)
create policy documents_mise_a_jour on storage.objects for update
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
