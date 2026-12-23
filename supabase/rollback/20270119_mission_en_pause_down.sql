-- Retour arrière de 20270119_mission_en_pause.sql : la contrainte des statuts d'avant (20261217_ia_budget.sql).
-- Une mission « en_pause » ne serait plus permise : elle prend l'état de repli que le robot écrit quand la base refuse
-- « en_pause » (« besoin_humain », raison « Mise en pause par vous… », donnees.pause_par et resultat.pause gardés) ;
-- elle reste reprenable avec « Reprendre », rien de ce qui est déjà fait n'est perdu.

update public.missions
  set statut = 'besoin_humain', updated_at = now(),
      resultat = coalesce(resultat, '{}'::jsonb)
        || jsonb_build_object('raison', 'Mise en pause par vous. Cliquez sur « Reprendre » pour que Miya continue d''où elle s''est arrêtée.',
                              'pause', coalesce(donnees->>'pause_par', 'page'))
  where statut = 'en_pause';

alter table public.missions drop constraint if exists missions_statut_check;
alter table public.missions add constraint missions_statut_check
  check (statut in ('a_valider', 'en_attente', 'en_cours', 'prise_en_main', 'terminee', 'echec', 'besoin_humain',
                    'annulee', 'attente_document', 'pause_budget'));

-- Types de commandes d'avant : « pause » et « terminer » ne sont plus permis pour les nouvelles lignes. NOT VALID : les
-- commandes déjà écrites (toutes traitées ou sans effet) restent en place, la contrainte ne les relit pas.
alter table public.commandes_mission drop constraint if exists commandes_mission_type_check;
alter table public.commandes_mission add constraint commandes_mission_type_check
  check (type in ('prendre', 'rendre', 'clic', 'double_clic', 'texte', 'touche', 'defiler', 'consigne', 'arreter')) not valid;
