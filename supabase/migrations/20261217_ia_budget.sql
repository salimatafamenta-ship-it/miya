-- Phases 0/1 coûts IA : suivi de consommation, budget de campagne, plafond par magasin, plafond cumulé par opération,
-- réservations (protection contre les dépenses simultanées) et régularisation des dépenses non enregistrées.
-- Additif : aucune table ni donnée existante n'est modifiée, sauf la liste des statuts de mission
-- (ajout de « pause_budget », tous les statuts existants sont conservés).
-- Confidentialité : ces tables ne contiennent jamais de texte de demande, de document, d'identifiant ni de mot de passe :
-- seulement des compteurs, des montants, des identifiants techniques et un code d'erreur court.
-- Retour arrière : supabase/rollback/20261217_ia_budget_down.sql — Test local : supabase/tests/ia_budget_pglite.mjs

-- 1. Réglages (une seule ligne, modifiable dans l'espace créateur › Consommation IA)
create table if not exists public.ia_config (
  id boolean primary key default true check (id),
  campagne_nom text not null default 'Première campagne de tests',
  campagne_budget_usd numeric(10,4) not null default 5 check (campagne_budget_usd >= 0),
  campagne_debut timestamptz not null default now(),
  -- Plafond CUMULÉ par opération (une mission du robot, reprises comprises ; un passage d'assistant…)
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
  -- Plafond par magasin sur la campagne (valeur commune) et exceptions par magasin {owner_id: montant}
  plafond_magasin_usd numeric(10,4) not null default 2 check (plafond_magasin_usd >= 0),
  plafonds_magasins jsonb not null default '{}',
  alertes int[] not null default '{50,80,100}',
  alertes_envoyees int[] not null default '{}',
  -- Multiplicateur appliqué à la borne haute envoyée par l'application (1 = borne telle quelle)
  marge numeric(4,2) not null default 1 check (marge >= 1),
  updated_at timestamptz not null default now()
);
insert into public.ia_config (id) values (true) on conflict do nothing;

-- 2. Une ligne par appel à l'IA (réussi ou non) ; une réservation non régularisée devient une ligne à son montant maximal
create table if not exists public.ia_consommation (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  reservation_id uuid unique,    -- rend l'enregistrement idempotent (un appel = une ligne, même si on réessaie)
  owner_id uuid,                 -- magasin concerné (null : créateur, tâches globales)
  operation_id uuid,             -- regroupe les appels d'une même opération (mission, passage d'un assistant…)
  mission_id uuid,
  route text not null,           -- ex. agent:pec, superviseur:pec, robot:tour, assistant_createur, job:lecons
  categorie text,
  modele text not null,
  effort text,
  tokens_entree integer not null default 0,         -- entrée non mise en cache
  tokens_cache_ecriture integer not null default 0,
  tokens_cache_lecture integer not null default 0,
  tokens_sortie integer not null default 0,
  cout_usd numeric(12,6) not null default 0,
  estimation_usd numeric(12,6),  -- coût attendu (affichage) ; la réservation, elle, est la borne haute
  duree_ms integer,
  succes boolean not null default true,
  arret text,                    -- stop_reason (end_turn, tool_use, refusal, max_tokens…)
  erreur text,                   -- code court uniquement (ex. http_429, non_regularise), jamais de contenu
  banc text,                     -- étiquette d'essai (banc de comparaison), sinon null
  constraint ia_consommation_erreur_courte check (erreur is null or length(erreur) <= 80)
);
create index if not exists ia_consommation_date_idx on public.ia_consommation(created_at desc);
create index if not exists ia_consommation_operation_idx on public.ia_consommation(operation_id);
create index if not exists ia_consommation_owner_idx on public.ia_consommation(owner_id, created_at);

-- 3. Réservations en cours : borne haute de chaque appel, retenue tant que le coût réel n'est pas connu
create table if not exists public.ia_reservations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  expire_le timestamptz not null default now() + interval '30 minutes',
  owner_id uuid,
  operation_id uuid,
  mission_id uuid,
  route text not null,
  categorie text,
  montant_usd numeric(12,6) not null check (montant_usd >= 0),
  estimation_usd numeric(12,6)
);
create index if not exists ia_reservations_operation_idx on public.ia_reservations(operation_id);

-- 4. Opérations : catégorie et plafond FIXÉS au premier appel (un appel suivant ne peut pas les changer)
create table if not exists public.ia_operations (
  operation_id uuid primary key,
  created_at timestamptz not null default now(),
  owner_id uuid,
  mission_id uuid,
  categorie text not null,
  plafond_base_usd numeric(10,4) not null
);

-- 5. Suppléments accordés par la créatrice (seul moyen d'augmenter le plafond cumulé d'une opération)
create table if not exists public.ia_supplements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  operation_id uuid not null references public.ia_operations(operation_id) on delete cascade,
  montant_usd numeric(10,4) not null check (montant_usd > 0 and montant_usd <= 100),
  accorde_par uuid not null,
  motif text not null default '' check (length(motif) <= 200)
);
create index if not exists ia_supplements_operation_idx on public.ia_supplements(operation_id);

-- Lecture et écriture réservées au serveur (clé secrète) : aucune politique pour les comptes connectés
alter table public.ia_config enable row level security;
alter table public.ia_consommation enable row level security;
alter table public.ia_reservations enable row level security;
alter table public.ia_operations enable row level security;
alter table public.ia_supplements enable row level security;

-- 6. Statut « pause_budget » : mission arrêtée proprement par un plafond, reprise possible
alter table public.missions drop constraint if exists missions_statut_check;
alter table public.missions add constraint missions_statut_check
  check (statut in ('a_valider', 'en_attente', 'en_cours', 'prise_en_main', 'terminee', 'echec', 'besoin_humain',
                    'annulee', 'attente_document', 'pause_budget'));

-- 7. Alerte au créateur (tâche « À faire » de chaque compte admin, une seule fois tant qu'elle est ouverte)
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

-- 8. Régularisation : une réservation expirée sans enregistrement (processus arrêté, base injoignable…) devient
--    une dépense à son montant MAXIMAL. Une dépense non enregistrée ne rend donc jamais de budget.
create or replace function public.ia_regulariser() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with expirees as (
    delete from public.ia_reservations where expire_le < now() returning *
  )
  insert into public.ia_consommation (reservation_id, owner_id, operation_id, mission_id, route, categorie, modele,
                                      cout_usd, estimation_usd, succes, erreur, created_at)
  select id, owner_id, operation_id, mission_id, route, categorie, 'inconnu', montant_usd, estimation_usd, false, 'non_regularise', created_at
  from expirees
  on conflict (reservation_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- 9. Réserver avant un appel : refuse si le budget de campagne, le plafond du magasin ou le plafond cumulé
--    de l'opération serait dépassé. Le verrou sur la ligne de réglages rend les réservations strictement séquentielles.
create or replace function public.ia_reserver(
  p_owner uuid, p_operation uuid, p_route text, p_categorie text, p_montant numeric,
  p_estimation numeric default null, p_mission uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.ia_config;
  op public.ia_operations;
  montant numeric;
  depense numeric; reserve numeric;
  plafond numeric; supplements numeric;
  cat text;
  rid uuid;
begin
  if p_montant is null or p_montant < 0 then
    return jsonb_build_object('ok', false, 'raison', 'config', 'message', 'Montant de réservation invalide.');
  end if;
  select * into c from public.ia_config where id for update;
  if not found then
    return jsonb_build_object('ok', false, 'raison', 'config', 'message', 'Réglages du budget IA introuvables.');
  end if;
  perform public.ia_regulariser();
  montant := p_montant * c.marge;

  -- a. Budget de la campagne
  select coalesce(sum(cout_usd), 0) into depense from public.ia_consommation where created_at >= c.campagne_debut;
  select coalesce(sum(montant_usd), 0) into reserve from public.ia_reservations;
  if depense + reserve + montant > c.campagne_budget_usd then
    perform public.ia_alerter('Budget IA atteint : appels bloqués',
      format('Campagne « %s » : %s $ dépensés, %s $ réservés sur %s $. Les appels à l''IA sont bloqués jusqu''à votre décision (Consommation IA).',
             c.campagne_nom, round(depense, 4), round(reserve, 4), c.campagne_budget_usd));
    return jsonb_build_object('ok', false, 'raison', 'campagne', 'depense', depense, 'reserve', reserve,
                              'budget', c.campagne_budget_usd, 'montant', montant);
  end if;

  -- b. Plafond du magasin sur la campagne
  if p_owner is not null then
    plafond := coalesce((c.plafonds_magasins->>p_owner::text)::numeric, c.plafond_magasin_usd);
    select coalesce(sum(cout_usd), 0) into depense from public.ia_consommation where owner_id = p_owner and created_at >= c.campagne_debut;
    select coalesce(sum(montant_usd), 0) into reserve from public.ia_reservations where owner_id = p_owner;
    if depense + reserve + montant > plafond then
      perform public.ia_alerter('Budget IA : plafond d''un magasin atteint',
        format('Un magasin a atteint son plafond de %s $ sur la campagne « %s ». Ses appels sont bloqués jusqu''à votre décision (Consommation IA).', plafond, c.campagne_nom));
      return jsonb_build_object('ok', false, 'raison', 'magasin', 'depense', depense, 'reserve', reserve, 'plafond', plafond, 'montant', montant);
    end if;
  end if;

  -- c. Plafond CUMULÉ de l'opération (catégorie figée au premier appel, suppléments accordés par la créatrice)
  if p_operation is not null then
    select * into op from public.ia_operations where operation_id = p_operation;
    if not found then
      cat := coalesce(c.categories->>p_categorie, p_categorie, 'standard');
      if not (c.plafonds ? cat) then cat := 'standard'; end if;
      insert into public.ia_operations (operation_id, owner_id, mission_id, categorie, plafond_base_usd)
      values (p_operation, p_owner, p_mission, cat, (c.plafonds->>cat)::numeric)
      returning * into op;
    end if;
    select coalesce(sum(montant_usd), 0) into supplements from public.ia_supplements where operation_id = p_operation;
    plafond := op.plafond_base_usd + supplements;
    -- Toutes campagnes confondues : une reprise ne remet jamais le compteur à zéro
    select coalesce(sum(cout_usd), 0) into depense from public.ia_consommation where operation_id = p_operation;
    select coalesce(sum(montant_usd), 0) into reserve from public.ia_reservations where operation_id = p_operation;
    if depense + reserve + montant > plafond then
      return jsonb_build_object('ok', false, 'raison', 'operation', 'depense', depense, 'reserve', reserve,
                                'plafond', plafond, 'categorie', op.categorie, 'montant', montant);
    end if;
  end if;

  insert into public.ia_reservations (owner_id, operation_id, mission_id, route, categorie, montant_usd, estimation_usd)
  values (p_owner, p_operation, p_mission, p_route, coalesce(op.categorie, p_categorie), montant, p_estimation) returning id into rid;
  return jsonb_build_object('ok', true, 'id', rid, 'montant', montant);
end $$;

-- 10. Après l'appel : la réservation devient une ligne de consommation ; alertes 50 / 80 / 100 %.
--     Idempotent : un second envoi ne compte rien en plus ; un envoi arrivé après régularisation remplace
--     le montant maximal par le coût réel.
create or replace function public.ia_finaliser(p_reservation uuid, p_ligne jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.ia_config;
  r public.ia_reservations;
  depense numeric;
  pct numeric;
  s int;
  nouveaux int[] := '{}';
begin
  select * into c from public.ia_config where id for update;
  delete from public.ia_reservations where id = p_reservation returning * into r;
  if r.id is null and p_reservation is not null then
    -- Déjà régularisée : on remplace le montant maximal par le coût réel ; déjà finalisée : rien
    update public.ia_consommation set
      modele = coalesce(p_ligne->>'modele', modele), effort = p_ligne->>'effort',
      tokens_entree = coalesce((p_ligne->>'tokens_entree')::int, 0), tokens_cache_ecriture = coalesce((p_ligne->>'tokens_cache_ecriture')::int, 0),
      tokens_cache_lecture = coalesce((p_ligne->>'tokens_cache_lecture')::int, 0), tokens_sortie = coalesce((p_ligne->>'tokens_sortie')::int, 0),
      cout_usd = coalesce((p_ligne->>'cout_usd')::numeric, cout_usd), duree_ms = (p_ligne->>'duree_ms')::int,
      succes = coalesce((p_ligne->>'succes')::boolean, false), arret = left(p_ligne->>'arret', 40), erreur = left(p_ligne->>'erreur', 80)
    where reservation_id = p_reservation and erreur = 'non_regularise';
    return jsonb_build_object('deja', true);
  end if;
  insert into public.ia_consommation (
    reservation_id, owner_id, operation_id, mission_id, route, categorie, modele, effort,
    tokens_entree, tokens_cache_ecriture, tokens_cache_lecture, tokens_sortie,
    cout_usd, estimation_usd, duree_ms, succes, arret, erreur, banc
  ) values (
    p_reservation,
    coalesce(r.owner_id, nullif(p_ligne->>'owner_id', '')::uuid), coalesce(r.operation_id, nullif(p_ligne->>'operation_id', '')::uuid),
    coalesce(r.mission_id, nullif(p_ligne->>'mission_id', '')::uuid),
    coalesce(r.route, p_ligne->>'route', 'inconnue'), coalesce(r.categorie, p_ligne->>'categorie'), coalesce(p_ligne->>'modele', 'inconnu'), p_ligne->>'effort',
    coalesce((p_ligne->>'tokens_entree')::int, 0), coalesce((p_ligne->>'tokens_cache_ecriture')::int, 0),
    coalesce((p_ligne->>'tokens_cache_lecture')::int, 0), coalesce((p_ligne->>'tokens_sortie')::int, 0),
    coalesce((p_ligne->>'cout_usd')::numeric, 0), coalesce(r.estimation_usd, (p_ligne->>'estimation_usd')::numeric), (p_ligne->>'duree_ms')::int,
    coalesce((p_ligne->>'succes')::boolean, true), left(p_ligne->>'arret', 40), left(p_ligne->>'erreur', 80), left(p_ligne->>'banc', 80)
  ) on conflict (reservation_id) do nothing;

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

-- 11. Annuler une réservation : SEULEMENT quand l'appel n'a pas pu être facturé (refusé avant envoi).
create or replace function public.ia_liberer(p_reservation uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.ia_reservations where id = p_reservation;
$$;

-- 12. Reste disponible pour une opération (avant de relancer une mission en pause) : le plus petit des trois plafonds.
create or replace function public.ia_disponible(p_owner uuid, p_operation uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.ia_config; op public.ia_operations;
  campagne numeric; magasin numeric := null; operation numeric := null;
begin
  select * into c from public.ia_config where id;
  if not found then return jsonb_build_object('installe', false); end if;
  campagne := c.campagne_budget_usd
    - (select coalesce(sum(cout_usd), 0) from public.ia_consommation where created_at >= c.campagne_debut)
    - (select coalesce(sum(montant_usd), 0) from public.ia_reservations);
  if p_owner is not null then
    magasin := coalesce((c.plafonds_magasins->>p_owner::text)::numeric, c.plafond_magasin_usd)
      - (select coalesce(sum(cout_usd), 0) from public.ia_consommation where owner_id = p_owner and created_at >= c.campagne_debut)
      - (select coalesce(sum(montant_usd), 0) from public.ia_reservations where owner_id = p_owner);
  end if;
  select * into op from public.ia_operations where operation_id = p_operation;
  if found then
    operation := op.plafond_base_usd
      + (select coalesce(sum(montant_usd), 0) from public.ia_supplements where operation_id = p_operation)
      - (select coalesce(sum(cout_usd), 0) from public.ia_consommation where operation_id = p_operation)
      - (select coalesce(sum(montant_usd), 0) from public.ia_reservations where operation_id = p_operation);
  end if;
  return jsonb_build_object('installe', true, 'campagne', campagne, 'magasin', magasin, 'operation', operation,
    'reste', least(campagne, coalesce(magasin, campagne), coalesce(operation, campagne)));
end $$;

revoke all on function public.ia_alerter(text, text) from public, anon, authenticated;
revoke all on function public.ia_regulariser() from public, anon, authenticated;
revoke all on function public.ia_reserver(uuid, uuid, text, text, numeric, numeric, uuid) from public, anon, authenticated;
revoke all on function public.ia_finaliser(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.ia_liberer(uuid) from public, anon, authenticated;
revoke all on function public.ia_disponible(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ia_regulariser() to service_role;
grant execute on function public.ia_reserver(uuid, uuid, text, text, numeric, numeric, uuid) to service_role;
grant execute on function public.ia_finaliser(uuid, jsonb) to service_role;
grant execute on function public.ia_liberer(uuid) to service_role;
grant execute on function public.ia_disponible(uuid, uuid) to service_role;
