-- Statut « en_pause » d'une mission : mise en pause par l'opticien (page de la mission) ou par Miya Desktop (« Mettre
-- en pause » du poste) ; le robot s'est arrêté au prochain geste sûr en gardant ce qui est déjà fait, la mission
-- repart d'où elle s'était arrêtée avec « Reprendre ».
-- Ajout seulement : la contrainte des statuts reçoit une valeur de plus, toutes les autres restent permises. Aucune
-- donnée existante n'est modifiée. Avant cette migration, le robot se replie sur « besoin_humain » (mission reprenable
-- avec « Reprendre », rien n'est perdu ni refait).
-- Retour arrière : supabase/rollback/20270119_mission_en_pause_down.sql.

alter table public.missions drop constraint if exists missions_statut_check;
alter table public.missions add constraint missions_statut_check
  check (statut in ('a_valider', 'en_attente', 'en_cours', 'prise_en_main', 'terminee', 'echec', 'besoin_humain',
                    'annulee', 'attente_document', 'pause_budget', 'en_pause'));
