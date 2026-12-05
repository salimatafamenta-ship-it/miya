-- Phase 2 — Routeur multi-modèles.
--  1. ia_config.routage : modèle choisi par la créatrice pour chaque route ({} = tout sur Opus, aucun changement).
--  2. ia_consommation.escalade : rang de l'essai (0 = premier modèle essayé, 1 = après une escalade…).
--  3. ia_finaliser enregistre ce rang ; le reste de la fonction est STRICTEMENT identique à 20261217.
-- Additive et réversible : supabase/rollback/20261219_routeur_down.sql.

alter table public.ia_config add column if not exists routage jsonb not null default '{}'::jsonb;
do $$ begin
  alter table public.ia_config add constraint ia_config_routage_objet check (jsonb_typeof(routage) = 'object');
exception when duplicate_object then null; end $$;
alter table public.ia_consommation add column if not exists escalade smallint not null default 0;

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
    cout_usd, estimation_usd, duree_ms, succes, arret, erreur, banc, escalade
  ) values (
    p_reservation,
    coalesce(r.owner_id, nullif(p_ligne->>'owner_id', '')::uuid), coalesce(r.operation_id, nullif(p_ligne->>'operation_id', '')::uuid),
    coalesce(r.mission_id, nullif(p_ligne->>'mission_id', '')::uuid),
    coalesce(r.route, p_ligne->>'route', 'inconnue'), coalesce(r.categorie, p_ligne->>'categorie'), coalesce(p_ligne->>'modele', 'inconnu'), p_ligne->>'effort',
    coalesce((p_ligne->>'tokens_entree')::int, 0), coalesce((p_ligne->>'tokens_cache_ecriture')::int, 0),
    coalesce((p_ligne->>'tokens_cache_lecture')::int, 0), coalesce((p_ligne->>'tokens_sortie')::int, 0),
    coalesce((p_ligne->>'cout_usd')::numeric, 0), coalesce(r.estimation_usd, (p_ligne->>'estimation_usd')::numeric), (p_ligne->>'duree_ms')::int,
    coalesce((p_ligne->>'succes')::boolean, true), left(p_ligne->>'arret', 40), left(p_ligne->>'erreur', 80), left(p_ligne->>'banc', 80),
    least(greatest(coalesce((p_ligne->>'escalade')::smallint, 0), 0), 9)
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

revoke all on function public.ia_finaliser(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ia_finaliser(uuid, jsonb) to service_role;
