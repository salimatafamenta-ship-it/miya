-- Tickets de support : l'opticien écrit à l'équipe Miya (fil de messages, pièces jointes, notes internes).
-- L'Admin (et plus tard le Support) lit et répond côté serveur, après vérification du rôle.
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  auteur_nom text,
  categorie text not null default 'question'
    check (categorie in ('bug', 'erreur_miya', 'question', 'nouvelle_tache', 'abonnement')),
  urgence text not null default 'normale' check (urgence in ('normale', 'urgente')),
  statut text not null default 'ouvert' check (statut in ('ouvert', 'en_cours', 'attente_opticien', 'resolu')),
  titre text not null check (char_length(titre) between 1 and 200),
  dossier_id uuid references public.dossiers(id) on delete set null,
  mission_id uuid references public.missions(id) on delete set null,
  contexte jsonb not null default '{}'::jsonb,
  assigne_a uuid references auth.users(id) on delete set null,
  non_lu_opticien boolean not null default false,
  non_lu_admin boolean not null default true,
  resolu_le timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists tickets_numero_idx on public.tickets(numero);
create index if not exists tickets_owner_idx on public.tickets(owner_id, updated_at desc);
create index if not exists tickets_statut_idx on public.tickets(statut, urgence, updated_at desc);

create table if not exists public.ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  auteur_role text not null default 'opticien' check (auteur_role in ('opticien', 'admin', 'support', 'miya')),
  auteur_nom text,
  texte text not null default '',
  interne boolean not null default false,
  pieces jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ticket_messages_ticket_idx on public.ticket_messages(ticket_id, created_at);
create index if not exists ticket_messages_owner_idx on public.ticket_messages(owner_id);

alter table public.tickets enable row level security;
alter table public.ticket_messages enable row level security;

-- L'opticien : ses tickets uniquement ; il crée, et ne peut que marquer lu / résolu / rouvrir
create policy tickets_select_own on public.tickets for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy tickets_insert_own on public.tickets for insert to authenticated
  with check ((select auth.uid()) = owner_id and assigne_a is null);
create policy tickets_update_own on public.tickets for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

-- Messages : jamais les notes internes ; il n'écrit qu'en son nom, sans note interne
create policy ticket_messages_select_own on public.ticket_messages for select to authenticated
  using ((select auth.uid()) = owner_id and not interne);
create policy ticket_messages_insert_own on public.ticket_messages for insert to authenticated
  with check ((select auth.uid()) = owner_id and not interne and auteur_role = 'opticien'
    and exists (select 1 from public.tickets t where t.id = ticket_id and t.owner_id = (select auth.uid())));

-- Les colonnes de traitement restent à l'équipe Miya
revoke update on public.tickets from authenticated;
grant update (statut, non_lu_opticien, non_lu_admin, resolu_le, updated_at) on public.tickets to authenticated;
