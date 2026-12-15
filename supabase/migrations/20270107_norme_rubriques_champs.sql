-- La norme : des rubriques pour ranger les champs d'une fiche, et les champs tirés des guides des plateformes.
-- Strictement additif : une colonne facultative, de nouveaux champs. Rien d'existant n'est supprimé.
-- Les nouveaux champs sont facultatifs (ils ne bloquent aucune fiche) et valent pour tous (l'opticien ne les voit pas).

alter table public.champs_norme add column if not exists onglet text not null default '';

update public.champs_norme set onglet = 'Demande' where genre = 'plateforme' and onglet = ''
  and cle in ('canal', 'simulation', 'pieces', 'consignes', 'verriers_imposes', 'verriers_imposes_2', 'verriers_autorises', 'verriers_autorises_2');
update public.champs_norme set onglet = 'Facture et paiement' where genre = 'plateforme' and onglet = '' and cle in ('reglement', 'facturation', 'suivi_paiement');
update public.champs_norme set onglet = 'Refus et cas particuliers' where genre = 'plateforme' and onglet = '' and cle = 'habitudes';
update public.champs_norme set onglet = 'Commande' where genre = 'verrier' and onglet = '' and cle in ('canal', 'compte', 'prix', 'delai', 'detourage');
update public.champs_norme set onglet = 'Suivi' where genre = 'verrier' and onglet = '' and cle = 'controle_facture';

insert into public.champs_norme (genre, cle, nom, question, type, options, plusieurs, qui, facultatif, ordre, onglet)
select v.* from (values
  ('plateforme', 'identifiant_type', 'Identifiant', 'Qu''est-ce qui sert d''identifiant sur ce site ?', 'choix', array['Adresse e-mail', 'N° FINESS ou ADELI', 'Identifiant donné par le site', 'N° de client'], false, 'tous', true, 1, 'Connexion'),
  ('plateforme', 'code_securite', 'Code de sécurité', 'Un code de sécurité est-il demandé à la connexion ?', 'choix', array['Non', 'Oui, par SMS', 'Oui, par e-mail', 'Oui, par une application'], false, 'tous', true, 2, 'Connexion'),
  ('plateforme', 'code_par_qui', 'Qui donne le code', 'Qui donne ce code à Miya ?', 'choix', array['L''opticien le saisit quand Miya le demande', 'Miya le lit dans la boîte mail du magasin'], false, 'defaut', true, 3, 'Connexion'),
  ('plateforme', 'mdp_oublie', 'Mot de passe oublié', 'Comment retrouver le mot de passe ?', 'texte', '{}'::text[], false, 'tous', true, 4, 'Connexion'),
  ('plateforme', 'compte_commun', 'Compte commun', 'Le même compte sert-il à d''autres sites ?', 'texte', '{}'::text[], false, 'tous', true, 5, 'Connexion'),
  ('plateforme', 'convention', 'Convention', 'Une convention est-elle à signer avant ?', 'oui_non', '{}'::text[], false, 'tous', true, 6, 'Connexion'),
  ('plateforme', 'chemin_optique', 'Chemin jusqu''à l''optique', 'Une fois connecté, par où passer pour arriver à l''optique ?', 'texte', '{}'::text[], false, 'tous', true, 7, 'Connexion'),
  ('plateforme', 'horaires', 'Horaires d''ouverture', 'Le site a-t-il des horaires d''ouverture ?', 'texte', '{}'::text[], false, 'tous', true, 8, 'Connexion'),
  ('plateforme', 'signe_carte', 'Signe sur la carte', 'À quoi reconnaît-on cette plateforme sur la carte mutuelle ?', 'texte', '{}'::text[], false, 'tous', true, 9, 'Carte et client'),
  ('plateforme', 'recherche_client', 'Retrouver le client', 'Avec quoi retrouve-t-on le client sur le site ?', 'texte', '{}'::text[], false, 'tous', true, 9, 'Carte et client'),
  ('plateforme', 'droits_en_ligne', 'Vérifier les droits', 'Peut-on vérifier les droits du client avant la demande ?', 'oui_non', '{}'::text[], false, 'tous', true, 9, 'Carte et client'),
  ('plateforme', 'type_demande', 'Devis ou demande', 'Comment se fait la demande sur ce site ?', 'choix', array['Demande directe', 'Un devis d''abord, puis la demande', 'Devis ou demande, selon l''assureur'], false, 'tous', true, 62, 'Demande'),
  ('plateforme', 'choix_verre', 'Choix du verre', 'Comment se choisit le verre sur ce site ?', 'choix', array['Dans un catalogue', 'Par codes LPP', 'Les deux'], false, 'tous', true, 63, 'Demande'),
  ('plateforme', 'prescripteur', 'Prescripteur', 'Qu''est-ce qui est demandé sur le prescripteur ?', 'texte', '{}'::text[], false, 'tous', true, 64, 'Demande'),
  ('plateforme', 'double_equipement', 'Deux équipements', 'Comment saisir deux équipements (près et loin) ?', 'texte', '{}'::text[], false, 'tous', true, 65, 'Demande'),
  ('plateforme', 'limites', 'Limites et blocages', 'Quelles limites ou blocages faut-il connaître ?', 'texte', '{}'::text[], false, 'tous', true, 66, 'Demande'),
  ('plateforme', 'signature_client', 'Signature du client', 'Le client doit-il signer avant l''envoi ?', 'oui_non', '{}'::text[], false, 'tous', true, 67, 'Demande'),
  ('plateforme', 'delai_reponse', 'Délai de réponse', 'En combien de temps la réponse arrive-t-elle ?', 'texte', '{}'::text[], false, 'tous', true, 68, 'Réponse'),
  ('plateforme', 'canal_reponse', 'Où arrive la réponse', 'Où arrive la réponse ?', 'choix', array['Sur le site seulement', 'Sur le site et par e-mail'], false, 'tous', true, 68, 'Réponse'),
  ('plateforme', 'numero_a_garder', 'Numéro à garder', 'Quel numéro faut-il garder après l''accord ?', 'texte', '{}'::text[], false, 'tous', true, 68, 'Réponse'),
  ('plateforme', 'validite_accord', 'Validité de l''accord', 'Combien de temps l''accord est-il valable ?', 'texte', '{}'::text[], false, 'tous', true, 68, 'Réponse'),
  ('plateforme', 'modifier_annuler', 'Modifier ou annuler', 'Comment modifier ou annuler une demande ?', 'texte', '{}'::text[], false, 'tous', true, 68, 'Réponse'),
  ('plateforme', 'renouvellement_anticipe', 'Renouvellement anticipé', 'Que faire pour un renouvellement avant la date normale ?', 'texte', '{}'::text[], false, 'tous', true, 68, 'Réponse'),
  ('plateforme', 'donnees_facture', 'À saisir pour facturer', 'Que faut-il saisir ou joindre pour facturer ?', 'texte', '{}'::text[], false, 'tous', true, 76, 'Facture et paiement'),
  ('plateforme', 'signature_facture', 'Signature de la facture', 'Le client doit-il signer la facture ?', 'oui_non', '{}'::text[], false, 'tous', true, 77, 'Facture et paiement'),
  ('plateforme', 'delai_paiement', 'Délai de paiement', 'En combien de temps la plateforme paie-t-elle ?', 'texte', '{}'::text[], false, 'tous', true, 81, 'Facture et paiement'),
  ('plateforme', 'ecran_paiements', 'Écran des paiements', 'Sur le site, où voit-on les paiements et les rejets ?', 'texte', '{}'::text[], false, 'tous', true, 82, 'Facture et paiement'),
  ('plateforme', 'contact', 'Contact', 'Qui contacter en cas de problème ?', 'texte', '{}'::text[], false, 'tous', true, 83, 'Facture et paiement'),
  ('verrier', 'logiciel_a_installer', 'Logiciel à installer', 'Un logiciel est-il à installer sur l''ordinateur du magasin ?', 'texte', '{}'::text[], false, 'tous', true, 52, 'Commande'),
  ('verrier', 'types_commande', 'Types de commande', 'Quels types de commande ce site propose-t-il ?', 'texte', '{}'::text[], false, 'tous', true, 53, 'Commande'),
  ('verrier', 'references', 'Références à saisir', 'Quelles références faut-il saisir ?', 'texte', '{}'::text[], false, 'tous', true, 54, 'Commande'),
  ('verrier', 'centrage', 'Mesures de centrage', 'Quelles mesures de centrage sont demandées ?', 'texte', '{}'::text[], false, 'tous', true, 55, 'Commande'),
  ('verrier', 'validation_commande', 'Envoi de la commande', 'Qu''est-ce qui fait que la commande part vraiment ?', 'texte', '{}'::text[], false, 'tous', true, 56, 'Commande'),
  ('verrier', 'creneau', 'Heure limite', 'Y a-t-il une heure limite ou un créneau à connaître ?', 'texte', '{}'::text[], false, 'tous', true, 57, 'Commande'),
  ('verrier', 'suivi_commande', 'Suivi de la commande', 'Où suit-on la commande ?', 'texte', '{}'::text[], false, 'tous', true, 61, 'Suivi'),
  ('verrier', 'factures_bl', 'Factures et bons', 'Où trouver les factures et les bons de livraison ?', 'texte', '{}'::text[], false, 'tous', true, 62, 'Suivi'),
  ('verrier', 'contact', 'Contact', 'Qui contacter en cas de problème ?', 'texte', '{}'::text[], false, 'tous', true, 63, 'Suivi')
) as v(genre, cle, nom, question, type, options, plusieurs, qui, facultatif, ordre, onglet)
where not exists (select 1 from public.champs_norme c where c.genre = v.genre and c.cle = v.cle);
