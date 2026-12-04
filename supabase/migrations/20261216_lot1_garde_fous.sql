-- Lot 1 — garde-fous côté base (s'appliquent à TOUS les chemins d'écriture : éditeur, Assistant,
-- robot, démonstration, API). Migration additive : aucune colonne ni donnée supprimée.
-- Retour arrière : supabase/rollback/20261216_lot1_garde_fous_down.sql

-- =====================================================================================
-- 1. Versions des tâches et mini-tâches (sauvegarde + restauration)
-- =====================================================================================
create table if not exists public.savoir_faire_versions (
  id bigint generated always as identity primary key,
  savoir_faire_id uuid not null,
  owner_id uuid not null,
  titre text,
  description text,
  procedure text,
  etapes jsonb,
  declencheur text,
  acces_id uuid,
  site text,
  publie boolean,
  motif text not null,
  auteur uuid,
  cree_le timestamptz not null default now()
);
create index if not exists savoir_faire_versions_sf_idx on public.savoir_faire_versions (savoir_faire_id, cree_le desc);
alter table public.savoir_faire_versions enable row level security;
drop policy if exists savoir_faire_versions_select_own on public.savoir_faire_versions;
create policy savoir_faire_versions_select_own on public.savoir_faire_versions
  for select to authenticated using ((select auth.uid()) = owner_id);
-- Aucune écriture directe : seules les fonctions ci-dessous écrivent ici.

-- Sauvegarde initiale de toutes les tâches telles qu'elles sont avant le lot 1
insert into public.savoir_faire_versions (savoir_faire_id, owner_id, titre, description, procedure, etapes, declencheur, acces_id, site, publie, motif)
select id, owner_id, titre, description, procedure, etapes, declencheur, acces_id, site, publie, 'Sauvegarde avant le lot 1'
from public.savoir_faire
where not exists (select 1 from public.savoir_faire_versions v where v.motif = 'Sauvegarde avant le lot 1');

create or replace function public.sf_versionner() returns trigger
language plpgsql security definer set search_path = '' as $$
declare motif text;
begin
  if tg_op = 'UPDATE' and not (
       old.etapes is distinct from new.etapes or old.titre is distinct from new.titre
    or old.description is distinct from new.description or old.declencheur is distinct from new.declencheur
    or old.acces_id is distinct from new.acces_id
    -- Procédure écrite à la main (pas d'étapes structurées) : chaque changement de texte compte
    or (old.procedure is distinct from new.procedure and coalesce(jsonb_array_length(case when jsonb_typeof(new.etapes) = 'array' then new.etapes end), 0) = 0)
  ) then
    return new;
  end if;
  motif := coalesce(nullif(current_setting('miya.motif', true), ''),
    case tg_op when 'DELETE' then 'Avant suppression' else 'Avant modification' end);
  insert into public.savoir_faire_versions (savoir_faire_id, owner_id, titre, description, procedure, etapes, declencheur, acces_id, site, publie, motif, auteur)
  values (old.id, old.owner_id, old.titre, old.description, old.procedure, old.etapes, old.declencheur, old.acces_id, old.site, old.publie, motif, auth.uid());
  -- On garde les 50 dernières versions par tâche (la sauvegarde initiale est toujours conservée)
  delete from public.savoir_faire_versions v
  where v.savoir_faire_id = old.id and v.motif <> 'Sauvegarde avant le lot 1'
    and v.id not in (select id from public.savoir_faire_versions where savoir_faire_id = old.id order by cree_le desc, id desc limit 50);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists sf_versionner on public.savoir_faire;
create trigger sf_versionner before update or delete on public.savoir_faire
  for each row execute function public.sf_versionner();

-- =====================================================================================
-- 2. Dépendances entre tâches : références existantes, pas de boucle, profondeur ≤ 6
-- =====================================================================================
-- Arêtes parent → mini-tâche, telles qu'elles sont en base
create or replace function public.sf_aretes() returns table (parent uuid, enfant text)
language sql security definer set search_path = '' stable as $$
  select s.id, e->>'brique'
  from public.savoir_faire s,
       jsonb_array_elements(case when jsonb_typeof(s.etapes) = 'array' then s.etapes else '[]'::jsonb end) e
  where jsonb_typeof(e) = 'object' and coalesce(e->>'brique', '') <> '';
$$;
revoke execute on function public.sf_aretes() from public, anon, authenticated;

create or replace function public.sf_verifier_graphe() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  briques text[];
  manquante text;
  boucle boolean;
  bas int;
  haut int;
  titre_boucle text;
begin
  select coalesce(array_agg(distinct e->>'brique'), '{}')
    into briques
  from jsonb_array_elements(case when jsonb_typeof(new.etapes) = 'array' then new.etapes else '[]'::jsonb end) e
  where jsonb_typeof(e) = 'object' and coalesce(e->>'brique', '') <> '';
  if cardinality(briques) = 0 then return new; end if;

  if new.id::text = any(briques) then
    raise exception 'MIYA_GRAPHE: une tâche ne peut pas s''appeler elle-même.';
  end if;

  select b into manquante from unnest(briques) b
  where not exists (select 1 from public.savoir_faire s where s.id::text = b) limit 1;
  if manquante is not null then
    raise exception 'MIYA_GRAPHE: une mini-tâche utilisée n''existe plus (référence %).', manquante;
  end if;

  -- Boucle : depuis les mini-tâches appelées, on ne doit jamais revenir à cette tâche
  with recursive descente(noeud, chemin) as (
    select b, array[b] from unnest(briques) b
    union all
    select a.enfant, d.chemin || a.enfant
    from descente d join public.sf_aretes() a on a.parent::text = d.noeud
    where a.parent <> new.id and not (a.enfant = any(d.chemin)) and cardinality(d.chemin) < 50
  )
  select exists (select 1 from descente where noeud = new.id::text) into boucle;
  if boucle then
    select s.titre into titre_boucle from public.savoir_faire s where s.id::text = any(briques)
      and exists (with recursive d2(n, c) as (select s.id::text, array[s.id::text] union all
                  select a.enfant, d2.c || a.enfant from d2 join public.sf_aretes() a on a.parent::text = d2.n
                  where a.parent <> new.id and not (a.enfant = any(d2.c)) and cardinality(d2.c) < 50)
                  select 1 from d2 where n = new.id::text) limit 1;
    raise exception 'MIYA_GRAPHE: boucle interdite : « % » appelle déjà cette tâche (directement ou par une autre mini-tâche).', coalesce(titre_boucle, '?');
  end if;

  -- Profondeur sous cette tâche (avec ses nouvelles étapes) + profondeur au-dessus (tâches qui l'appellent)
  with recursive descente(noeud, niveau, chemin) as (
    select b, 1, array[b] from unnest(briques) b
    union all
    select a.enfant, d.niveau + 1, d.chemin || a.enfant
    from descente d join public.sf_aretes() a on a.parent::text = d.noeud
    where a.parent <> new.id and not (a.enfant = any(d.chemin)) and d.niveau < 50
  )
  select coalesce(max(niveau), 0) into bas from descente;
  with recursive montee(noeud, niveau, chemin) as (
    select new.id, 0, array[new.id]
    union all
    select a.parent, m.niveau + 1, m.chemin || a.parent
    from montee m join public.sf_aretes() a on a.enfant = m.noeud::text
    where a.parent <> new.id and not (a.parent = any(m.chemin)) and m.niveau < 50
  )
  select coalesce(max(niveau), 0) into haut from montee;
  if bas + haut > 6 then
    raise exception 'MIYA_GRAPHE: trop de niveaux de mini-tâches (% au total, 6 au maximum).', bas + haut;
  end if;
  return new;
end $$;

drop trigger if exists sf_verifier_graphe on public.savoir_faire;
create trigger sf_verifier_graphe before insert or update of etapes on public.savoir_faire
  for each row execute function public.sf_verifier_graphe();

-- Suppression d'une mini-tâche encore utilisée : refusée, avec la liste des tâches concernées
create or replace function public.sf_bloquer_suppression() returns trigger
language plpgsql security definer set search_path = '' as $$
declare parents text;
begin
  select string_agg('« ' || s.titre || ' »', ', ' order by s.titre) into parents
  from public.savoir_faire s
  where s.id <> old.id and exists (select 1 from public.sf_aretes() a where a.parent = s.id and a.enfant = old.id::text);
  if parents is not null then
    raise exception 'MIYA_GRAPHE: cette mini-tâche est utilisée par %. Retirez-la de ces tâches avant de la supprimer.', parents;
  end if;
  return old;
end $$;

drop trigger if exists sf_bloquer_suppression on public.savoir_faire;
-- Nom choisi pour passer avant « sf_versionner » (ordre alphabétique) : rien n'est sauvegardé si c'est refusé
create trigger sf_bloquer_suppression before delete on public.savoir_faire
  for each row execute function public.sf_bloquer_suppression();

-- =====================================================================================
-- 3. Confirmations de l'Assistant : un seul clic exécute (pas de double clic ni de rejeu)
-- =====================================================================================
create table if not exists public.assistant_confirmations (
  action_id text primary key,
  conversation_id uuid not null,
  owner_id uuid not null,
  decision text not null check (decision in ('confirmee', 'annulee')),
  cree_le timestamptz not null default now()
);
alter table public.assistant_confirmations enable row level security;
-- Aucune politique : seul le serveur (clé secrète) lit et écrit.

-- =====================================================================================
-- 4. Horloge : un seul passage par heure d'horloge (et plus « 45 minutes »)
--    Trois appelants possibles (pg_cron minute 7, Vercel 3 h, robot serveur) : le premier de
--    chaque heure travaille, les autres répondent « déjà passé ». Aucune heure sautée.
-- =====================================================================================
create or replace function public.prendre_passage_cron() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.cron_passages; passage boolean; distiller boolean;
begin
  select * into p from public.cron_passages where id = 1 for update;
  passage := p.dernier is null or date_trunc('hour', p.dernier) < date_trunc('hour', now());
  distiller := passage and extract(hour from now() at time zone 'utc') >= 3
    and (p.derniere_distillation is null or p.derniere_distillation < (now() at time zone 'utc')::date);
  if passage then
    update public.cron_passages set dernier = now(),
      derniere_distillation = case when distiller then (now() at time zone 'utc')::date else derniere_distillation end
    where id = 1;
  end if;
  return jsonb_build_object('passage', passage, 'distiller', distiller);
end $$;
revoke execute on function public.prendre_passage_cron() from public, anon, authenticated;
grant execute on function public.prendre_passage_cron() to service_role;

-- =====================================================================================
-- 5. Droits : le passage en mode réel suit la règle de l'application, même par l'API directe
--    (règle existante de basculerModeDemo : abonnement actif requis, sauf compte créateur)
-- =====================================================================================
create or replace function public.magasins_garde_mode_reel() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.mode_demo and not new.mode_demo
     and auth.uid() is not null
     and coalesce((auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
     and exists (select 1 from public.abonnements a where a.owner_id = new.owner_id and a.statut <> 'actif') then
    raise exception 'MIYA_DROITS: le mode réel demande un abonnement actif.';
  end if;
  return new;
end $$;
drop trigger if exists magasins_garde_mode_reel on public.magasins;
create trigger magasins_garde_mode_reel before update of mode_demo on public.magasins
  for each row execute function public.magasins_garde_mode_reel();

-- Paiements : les deux politiques d'insertion s'additionnaient (OU). La vérification
-- « la facture appartient au même magasin » devient obligatoire (ET).
drop policy if exists paiements_facture_meme_owner_obligatoire on public.paiements;
create policy paiements_facture_meme_owner_obligatoire on public.paiements
  as restrictive for insert to authenticated
  with check (exists (select 1 from public.factures f where f.id = paiements.facture_id and f.owner_id = (select auth.uid())));
