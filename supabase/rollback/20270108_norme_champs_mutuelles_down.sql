-- Retour arrière de 20270108_norme_champs_mutuelles.sql. Les réponses déjà enregistrées sous ces clés restent dans les fiches.
delete from public.champs_norme where genre = 'mutuelle' and cle in ('identifiant_type', 'code_securite', 'code_par_qui', 'mdp_oublie', 'compte_commun', 'convention', 'chemin_optique', 'horaires',
  'signe_carte', 'recherche_client', 'droits_en_ligne', 'type_demande', 'choix_verre', 'prescripteur', 'double_equipement', 'limites', 'signature_client',
  'delai_reponse', 'canal_reponse', 'numero_a_garder', 'validite_accord', 'modifier_annuler', 'renouvellement_anticipe',
  'donnees_facture', 'signature_facture', 'delai_paiement', 'ecran_paiements', 'contact');
update public.champs_norme set onglet = '' where genre = 'mutuelle';
