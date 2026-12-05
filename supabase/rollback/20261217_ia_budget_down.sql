-- Retour arrière de 20261217_ia_budget.sql.
-- Les missions en « pause_budget » repassent en « besoin_humain » (rien n'est perdu : l'état de reprise reste dans donnees).
-- L'historique de consommation est conservé (tables non supprimées) : les supprimer seulement si c'est explicitement décidé.
update public.missions set statut = 'besoin_humain' where statut = 'pause_budget';
alter table public.missions drop constraint if exists missions_statut_check;
alter table public.missions add constraint missions_statut_check
  check (statut in ('a_valider', 'en_attente', 'en_cours', 'prise_en_main', 'terminee', 'echec', 'besoin_humain', 'annulee', 'attente_document'));
drop function if exists public.ia_reserver(uuid, uuid, text, text, numeric);
drop function if exists public.ia_finaliser(uuid, jsonb);
drop function if exists public.ia_liberer(uuid);
drop function if exists public.ia_alerter(text, text);
-- Sans ces fonctions, le code de Miya considère le suivi comme « non installé » et laisse passer les appels (comportement d'avant).
