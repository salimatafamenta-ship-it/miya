-- Phase 0 coûts IA : suivi de consommation, budget de campagne, plafonds par opération, réservations.
-- Additif : aucune table ni donnée existante n'est modifiée, sauf la liste des statuts de mission
-- (ajout de « pause_budget », tous les statuts existants sont conservés).
-- Confidentialité : ces tables ne contiennent jamais de texte de demande, de document, d'identifiant ni de mot de passe :
-- seulement des compteurs, des montants, des identifiants techniques et un code d'erreur court.

-- 1. Réglages (une seule ligne, modifiable dans l'espace créateur › Consommation IA)
create table if not exists public.ia_config (
  id boolean primary key default true check (id),
  campagne_nom text not null default 'Première campagne de tests',
  campagne_budget_usd numeric(10,4) not null default 5 check (campagne_budget_usd >= 0),
  campagne_debut timestamptz not null default now(),
  -- Plafond par opération (mission du robot, passage d'un assistant, tour de l'assistant créateur…)
  plafonds jsonb not null default '{"simple": 0.25, "standard": 1, "complexe": 2, "decouverte": 3}',
  -- Catégorie de chaque type d'opération (types de mission du robot, routes des assistants)
  categories jsonb not null default '{
    "mission:annuler_pec": "simple", "mission:archiver_document": "simple",
    "mission:envoyer_pec": "standard", "mission:commander_verres": "standard", "mission:facturer_logiciel": "standard",
    "mission:adaptation_ordonnance": "standard", "mission:executer_savoir_faire": "standard",
    "mission:dossier_pec_complet": "complexe", "mission:apprentissage": "decouverte",
    "agent": "standard", "commentaire": "simple", "ticket": "simple", "job": "simple",
    "assistant_createur": "standard", "banc": "simple"
  }',
  alertes int[] not null default '{50,80,100}',
  alertes_envoyees int[] not null default '{}',
  -- Marge appliquée à l'estimation avant chaque appel (1,5 = on réserve 50 % de plus que prévu)
  marge numeric(4,2) not null default 1.5 check (marge >= 1),
  updated_at timestamptz not null default now()
);
insert into public.ia_config (id) values (true) on conflict do nothing;

-- 2. Une ligne par appel à l'IA (réussi ou non)
create table if not exists public.ia_consommation (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  owner_id uuid,                 -- magasin concerné (null : créateur, tâches globales)
  operation_id uuid,             -- regroupe les appels d'une même opération (mission, passage d'un assistant…)
  mission_id uuid,
  route text not null,           -- ex. agent:pec, superviseur, robot:tour, robot:rediger, assistant_createur, job:lecons
  categorie text,
  modele text not null,
  effort text,
  tokens_entree integer not null default 0,         -- entrée non mise en cache
  tokens_cache_ecriture integer not null default 0,
  tokens_cache_lecture integer not null default 0,
  tokens_sortie integer not null default 0,
  cout_usd numeric(12,6) not null default 0,
  estimation_usd numeric(12,6),
  duree_ms integer,
  succes boolean not null default true,
  arret text,                    -- stop_reason (end_turn, tool_use, refusal, max_tokens…)
  erreur text,                   -- code court uniquement (ex. http_429), jamais de contenu
  banc text,                     -- étiquette d'essai (banc de comparaison), sinon null
  constraint ia_consommation_erreur_courte check (erreur is null or length(erreur) <= 80)
);
create index if not exists ia_consommation_date_idx on public.ia_consommation(created_at desc);
create index if not exists ia_consommation_operation_idx on public.ia_consommation(operation_id);

-- 3. Réservations en cours (protège contre les dépenses simultanées)
create table if not exists public.ia_reservations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  expire_le timestamptz not null default now() + interval '15 minutes',
  owner_id uuid,
  operation_id uuid,
  route text not null,
  montant_usd numeric(12,6) not null check (montant_usd >= 0)
);
create index if not exists ia_reservations_operation_idx on public.ia_reservations(operation_id);

-- Lecture et écriture réservées au serveur (clé secrète) : aucune politique pour les comptes connectés
alter table public.ia_config enable row level security;
alter table public.ia_consommation enable row level security;
alter table public.ia_reservations enable row level security;

-- 4. Statut « pause_budget » : mission arrêtée proprement par un plafond, reprise possible
alter table public.missions drop constraint if exists missions_statut_check;
alter table public.missions add constraint missions_statut_check
  check (statut in ('a_valider', 'en_attente', 'en_cours', 'prise_en_main', 'terminee', 'echec', 'besoin_humain',
                    'annulee', 'attente_document', 'pause_budget'));

-- 5. Alerte au créateur (tâche « À faire » de chaque compte admin, une seule fois tant qu'elle est ouverte)
create or replace function public.ia_alerter(p_titre text, p_detail text) returns void
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in select id from auth.users where raw_app_meta_data->>'role' = 'admin' loop
    if not exists (select 1 from public.taches where owner_id = a.id and titre = p_titre and statut = 'a_faire') then
      insert into public.taches (owner_id, type, source, titre, detail) values (a.id, 'blocage', 'agent', p_titre, p_detail);
    end if;
  end loop;
end $$;

-- 6. Réserver avant un appel : refuse si le budget de campagne ou le plafond de l'opération serait dépassé.
--    Le verrou sur la ligne de réglages rend les réservations simultanées strictement séquentielles.
create or replace function public.ia_reserver(
  p_owner uuid, p_operation uuid, p_route text, p_categorie text, p_estimation numeric
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.ia_config;
  montant numeric := 0;
  depense numeric := 0;
  reserve numeric := 0;
  dep_op numeric := 0;
  res_op numeric := 0;
  plafond numeric;
  cat text;
  rid uuid;
begin
  select * into c from public.ia_config where id for update;
  if not found then
    return jsonb_build_object('ok', false, 'raison', 'config', 'message', 'Réglages du budget IA introuvables.');
  end if;
  montant := greatest(coalesce(p_estimation, 0), 0) * c.marge;
  delete from public.ia_reservations where expire_le < now();

  select coalesce(sum(cout_usd), 0) into depense from public.ia_consommation where created_at >= c.campagne_debut;
  select coalesce(sum(montant_usd), 0) into reserve from public.ia_reservations;
  if depense + reserve + montant > c.campagne_budget_usd then
    perform public.ia_alerter('Budget IA atteint : appels bloqués',
      format('Campagne « %s » : %s $ dépensés, %s $ réservés sur %s $. Les appels à l''IA sont bloqués jusqu''à votre décision (Consommation IA).',
             c.campagne_nom, round(depense, 4), round(reserve, 4), c.campagne_budget_usd));
    return jsonb_build_object('ok', false, 'raison', 'campagne', 'depense', depense, 'reserve', reserve,
                              'budget', c.campagne_budget_usd, 'estimation', montant);
  end if;

  if p_operation is not null then
    -- p_categorie : une catégorie (« simple »…) ou une clé du tableau des catégories (« mission:envoyer_pec », « agent »…)
    cat := coalesce(c.categories->>p_categorie, p_categorie, 'standard');
    if not (c.plafonds ? cat) then cat := 'standard'; end if;
    plafond := (c.plafonds->>cat)::numeric;
    select coalesce(sum(cout_usd), 0) into dep_op from public.ia_consommation where operation_id = p_operation;
    select coalesce(sum(montant_usd), 0) into res_op from public.ia_reservations where operation_id = p_operation;
    if plafond is not null and dep_op + res_op + montant > plafond then
      return jsonb_build_object('ok', false, 'raison', 'operation', 'depense', dep_op, 'reserve', res_op,
                                'plafond', plafond, 'categorie', cat, 'estimation', montant);
    end if;
  end if;

  insert into public.ia_reservations (owner_id, operation_id, route, montant_usd)
  values (p_owner, p_operation, p_route, montant) returning id into rid;
  return jsonb_build_object('ok', true, 'id', rid, 'depense', depense, 'budget', c.campagne_budget_usd);
end $$;

-- 7. Après l'appel : la réservation devient une ligne de consommation ; alertes 50 / 80 / 100 %.
create or replace function public.ia_finaliser(p_reservation uuid, p_ligne jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.ia_config;
  depense numeric;
  pct numeric;
  s int;
  nouveaux int[] := '{}';
begin
  delete from public.ia_reservations where id = p_reservation;
  insert into public.ia_consommation (
    owner_id, operation_id, mission_id, route, categorie, modele, effort,
    tokens_entree, tokens_cache_ecriture, tokens_cache_lecture, tokens_sortie,
    cout_usd, estimation_usd, duree_ms, succes, arret, erreur, banc
  ) values (
    nullif(p_ligne->>'owner_id', '')::uuid, nullif(p_ligne->>'operation_id', '')::uuid, nullif(p_ligne->>'mission_id', '')::uuid,
    coalesce(p_ligne->>'route', 'inconnue'), p_ligne->>'categorie', coalesce(p_ligne->>'modele', 'inconnu'), p_ligne->>'effort',
    coalesce((p_ligne->>'tokens_entree')::int, 0), coalesce((p_ligne->>'tokens_cache_ecriture')::int, 0),
    coalesce((p_ligne->>'tokens_cache_lecture')::int, 0), coalesce((p_ligne->>'tokens_sortie')::int, 0),
    coalesce((p_ligne->>'cout_usd')::numeric, 0), (p_ligne->>'estimation_usd')::numeric, (p_ligne->>'duree_ms')::int,
    coalesce((p_ligne->>'succes')::boolean, true), left(p_ligne->>'arret', 40), left(p_ligne->>'erreur', 80), left(p_ligne->>'banc', 80)
  );

  select * into c from public.ia_config where id for update;
  select coalesce(sum(cout_usd), 0) into depense from public.ia_consommation where created_at >= c.campagne_debut;
  pct := case when c.campagne_budget_usd > 0 then depense * 100 / c.campagne_budget_usd else 100 end;
  foreach s in array c.alertes loop
    if pct >= s and not (s = any(c.alertes_envoyees)) then nouveaux := nouveaux || s; end if;
  end loop;
  if array_length(nouveaux, 1) > 0 then
    update public.ia_config set alertes_envoyees = alertes_envoyees || nouveaux where id;
    perform public.ia_alerter(
      format('Budget IA : %s %% atteint', (select max(x) from unnest(nouveaux) x)),
      format('Campagne « %s » : %s $ dépensés sur %s $. Détail dans Consommation IA.', c.campagne_nom, round(depense, 4), c.campagne_budget_usd));
  end if;
  return jsonb_build_object('depense', depense, 'pourcentage', round(pct, 1), 'alertes', to_jsonb(nouveaux));
end $$;

-- 8. Annuler une réservation (appel refusé par l'API avant facturation)
create or replace function public.ia_liberer(p_reservation uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.ia_reservations where id = p_reservation;
$$;

revoke all on function public.ia_alerter(text, text) from public, anon, authenticated;
revoke all on function public.ia_reserver(uuid, uuid, text, text, numeric) from public, anon, authenticated;
revoke all on function public.ia_finaliser(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.ia_liberer(uuid) from public, anon, authenticated;
grant execute on function public.ia_reserver(uuid, uuid, text, text, numeric) to service_role;
grant execute on function public.ia_finaliser(uuid, jsonb) to service_role;
grant execute on function public.ia_liberer(uuid) to service_role;
