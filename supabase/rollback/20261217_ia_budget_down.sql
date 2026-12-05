-- Retour arrière de 20261217_ia_budget.sql.
-- Les missions en « pause_budget » repassent en « besoin_humain » (rien n'est perdu : l'état de reprise reste dans donnees).
-- L'historique (consommation, opérations, suppléments) est conservé : les tables ne sont supprimées que sur décision explicite.
-- ATTENTION : sans ces fonctions, le code refuse tout appel à l'IA (contrôle obligatoire), sauf si la variable
-- d'environnement IA_BUDGET=desactive est posée (retour volontaire à l'ancien fonctionnement, sans plafond).
update public.missions set statut = 'besoin_humain' where statut = 'pause_budget';
alter table public.missions drop constraint if exists missions_statut_check;
alter table public.missions add constraint missions_statut_check
  check (statut in ('a_valider', 'en_attente', 'en_cours', 'prise_en_main', 'terminee', 'echec', 'besoin_humain', 'annulee', 'attente_document'));
drop function if exists public.ia_reserver(uuid, uuid, text, text, numeric, numeric, uuid);
drop function if exists public.ia_finaliser(uuid, jsonb);
drop function if exists public.ia_liberer(uuid);
drop function if exists public.ia_disponible(uuid, uuid);
drop function if exists public.ia_regulariser();
drop function if exists public.ia_alerter(text, text);
