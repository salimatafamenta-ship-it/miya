-- Ce que Miya sait du magasin : la première fois qu'un sujet arrive (ex. une PEC Almerys), une fenêtre
-- de questions s'ouvre pour l'opticien. Les réponses vont dans magasins.parametres.connaissances.
create table if not exists public.connaissances_demandes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sujet text not null,
  statut text not null default 'a_poser' check (statut in ('a_poser', 'repondu', 'plus_tard', 'ignore')),
  plus_tard_jusqu_au timestamptz,
  created_at timestamptz not null default now(),
  repondu_le timestamptz,
  unique (owner_id, sujet)
);
alter table public.connaissances_demandes enable row level security;
create policy connaissances_select_own on public.connaissances_demandes for select using ((select auth.uid()) = owner_id);
create policy connaissances_insert_own on public.connaissances_demandes for insert with check ((select auth.uid()) = owner_id);
create policy connaissances_update_own on public.connaissances_demandes for update using ((select auth.uid()) = owner_id);
