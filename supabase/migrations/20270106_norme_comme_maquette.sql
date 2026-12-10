-- La norme : mêmes champs et mêmes questions que la maquette validée, et de quoi « confirmer » une réponse.
-- Ajouts seulement. Les réponses déjà saisies (cartes_catalogue.reponses, consignes) ne sont pas modifiées.

alter table public.champs_norme add column if not exists facultatif boolean not null default false;
-- Liste de choix propre à une fiche (ex. les verriers autorisés par Santéclair) : { "p:<uuid>": ["…", "…"] }
alter table public.champs_norme add column if not exists options_fiche jsonb not null default '{}'::jsonb;
-- Clés des champs dont la réponse a été relue et confirmée par la créatrice
alter table public.cartes_catalogue add column if not exists confirmes text[] not null default '{}';
alter table public.fiches_norme add column if not exists confirmes text[] not null default '{}';

-- Champs retirés : jamais remplis, absents de la maquette
delete from public.champs_norme where (genre, cle) in (
  ('plateforme', 'email_pec'),
  ('mutuelle', 'canal'), ('mutuelle', 'email_pec'), ('mutuelle', 'simulation'), ('mutuelle', 'verriers_imposes'),
  ('mutuelle', 'reglement'), ('mutuelle', 'facturation'), ('verrier', 'habitudes'));

insert into public.champs_norme (genre, cle, nom, question, type, options, plusieurs, qui, facultatif, ordre) values
  ('plateforme', 'canal', 'Prise en charge', 'Comment faites-vous la demande de prise en charge ?', 'choix', array['Sur son site (portail)', 'Depuis mon logiciel (PEC électronique)', 'Par email', 'Je ne l''utilise pas'], false, 'opticien', false, 10),
  ('plateforme', 'simulation', 'Simulation', 'Faites-vous d''abord une simulation ?', 'choix', array['Oui, toujours', 'Non', 'Seulement si je n''ai pas le tableau de garanties'], false, 'defaut', false, 20),
  ('plateforme', 'pieces', 'Pièces à joindre', 'Quelles pièces joindre à la demande ?', 'choix', array['Aucune', 'Ordonnance', 'Devis signé', 'Carte ou attestation de mutuelle'], true, 'tous', false, 30),
  ('plateforme', 'consignes', 'Où cliquer', 'Où cliquer sur le site pour faire la demande ?', 'etapes', '{}', false, 'tous', false, 40),
  ('plateforme', 'verriers_imposes', 'Impose des verriers', 'Cette plateforme impose-t-elle des verriers ?', 'choix', array['Oui, dans une liste', 'Non, l''opticien choisit librement'], false, 'tous', false, 50),
  ('plateforme', 'verriers_autorises', 'Verriers autorisés', 'Parmi quels verriers l''opticien doit-il choisir ?', 'choix', '{}', true, 'opticien', false, 60),
  ('plateforme', 'reglement', 'Facturation', 'Comment se fait la facturation avec cette plateforme ?', 'choix', array['Automatiquement après télétransmission', 'En déposant la facture sur le portail', 'En envoyant la facture par email'], false, 'tous', false, 70),
  ('plateforme', 'facturation', 'Après la facture', 'Que faut-il envoyer après la facture, et comment ?', 'texte', '{}', false, 'tous', true, 75),
  ('plateforme', 'suivi_paiement', 'Suivi du paiement', 'Où voyez-vous que cette plateforme vous a payé ?', 'choix', array['Sur son portail', 'Par email', 'Par courrier', 'Retours Noémie dans le logiciel'], true, 'opticien', false, 80),
  ('plateforme', 'habitudes', 'Refus, cas particuliers', 'Que faire en cas de refus, de dérogation ou de cas particulier ?', 'carnet', '{}', false, 'tous', true, 90),
  ('mutuelle', 'via', 'Plateforme', 'Par quelle plateforme passe cette mutuelle ?', 'choix', '{}', true, 'tous', false, 10),
  ('mutuelle', 'habitudes', 'Particularités', 'Une particularité à connaître pour cette mutuelle ?', 'texte', array['Rien de particulier'], false, 'tous', true, 20),
  ('mutuelle', 'pieces', 'Pièces à joindre', 'Quelles pièces joindre pour cette mutuelle ?', 'texte', '{}', false, 'tous', true, 30),
  ('mutuelle', 'consignes', 'Où cliquer', 'Où cliquer sur le site de cette mutuelle ?', 'etapes', '{}', false, 'tous', true, 40),
  ('verrier', 'canal', 'Commande', 'Comment commandez-vous chez ce verrier ?', 'choix', array['Depuis mon logiciel (EDI)', 'Sur leur site', 'Par email', 'Par téléphone / commercial'], true, 'opticien', false, 10),
  ('verrier', 'compte', 'N° de compte', 'Quel est votre numéro de compte client ?', 'texte', '{}', false, 'opticien', false, 20),
  ('verrier', 'prix', 'Grille tarifaire', 'Quelle est votre grille tarifaire chez ce verrier ?', 'texte', '{}', false, 'opticien', false, 30),
  ('verrier', 'delai', 'Délai de livraison', 'En combien de temps ce verrier livre-t-il ?', 'choix', array['48 heures', '3 à 5 jours', '7 jours'], false, 'tous', false, 40),
  ('verrier', 'detourage', 'Détourage', 'Ce verrier livre-t-il les verres détourés ?', 'choix', array['Oui, verres détourés', 'Non, détourage au magasin', 'Selon la commande'], false, 'opticien', false, 50),
  ('verrier', 'controle_facture', 'Contrôle des factures', 'Miya doit-elle contrôler leurs factures avec vos commandes ?', 'oui_non', '{}', false, 'opticien', false, 60),
  ('autre', 'role', 'À quoi ça sert', 'À quoi sert ce site pour Miya ?', 'choix', array['Commander des montures', 'Vérifier les droits d''un client', 'Lire et envoyer des e-mails', 'Faire ou ranger des factures'], true, 'tous', false, 10),
  ('autre', 'consigne', 'Consignes', 'Une consigne à donner à Miya pour ce site ?', 'texte', array['Rien de particulier'], false, 'tous', true, 20)
on conflict (genre, cle) do update set nom = excluded.nom, question = excluded.question, type = excluded.type, options = excluded.options,
  plusieurs = excluded.plusieurs, qui = excluded.qui, facultatif = excluded.facultatif, ordre = excluded.ordre, updated_at = now();
