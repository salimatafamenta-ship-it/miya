-- Retour arrière de 20270107_norme_rubriques_champs.sql : retire les champs ajoutés et la colonne des rubriques.
-- Les réponses déjà enregistrées sous ces clés restent dans les fiches.
delete from public.champs_norme where (genre = 'plateforme' and cle in ('identifiant_type', 'code_securite', 'code_par_qui', 'mdp_oublie', 'compte_commun', 'convention', 'chemin_optique', 'horaires',
  'signe_carte', 'recherche_client', 'droits_en_ligne', 'type_demande', 'choix_verre', 'prescripteur', 'double_equipement', 'limites', 'signature_client', 'delai_reponse', 'canal_reponse',
  'numero_a_garder', 'validite_accord', 'modifier_annuler', 'renouvellement_anticipe', 'donnees_facture', 'signature_facture', 'delai_paiement', 'ecran_paiements', 'contact'))
  or (genre = 'verrier' and cle in ('logiciel_a_installer', 'types_commande', 'references', 'centrage', 'validation_commande', 'creneau', 'suivi_commande', 'factures_bl', 'contact'));
alter table public.champs_norme drop column if exists onglet;
