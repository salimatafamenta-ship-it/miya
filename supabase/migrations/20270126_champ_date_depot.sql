-- Fiche du dossier : le champ « Date de dépôt / d'envoi » (demande de l'opticienne, 24/12 : « dès que l'opticien
-- marque facturé, la date de dépôt ou la date d'envoi doit être dans le dossier »). Il montre la date enregistrée sur la
-- facture partie le plus récemment (details.envoyee_le, au clic « Facturé sur … », à « Envoyée à la mutuelle », à
-- l'envoi par Miya) : une seule date de dépôt, d'où part le suivi du paiement (lib/date-depot.ts). L'opticien peut la
-- corriger dans la fiche : la date de dépôt et l'échéance de la facture suivent (même règle qu'au dépôt).
-- Ajout seulement : aucune donnée existante n'est modifiée, aucune échéance n'est recalculée. Le code marche avant
-- cette migration (la date reste sur la facture et dans « Déposée sur … le … » ; la fiche la montre une fois le champ
-- ajouté). Avant de l'appliquer, vérifier en lecture seule qu'aucun champ n'a déjà cette clé :
--   select cle, nom, section, ordre from public.champs_dossier where cle = 'date_depot';
-- (un champ « Date dépôt » créé par la créatrice aurait la même clé : la migration le laisserait tel quel).
insert into public.champs_dossier (cle, nom, type, options, section, types_dossier, ordre, consigne) values
  ('date_depot', 'Date de dépôt / d''envoi', 'date', '{}'::text[], 'facturation', array['tous'], 155,
   'Reprise toute seule de la facture déposée sur le portail ou envoyée à la mutuelle (« Facturé sur … », envoi) : ne la remplis jamais toi-même, jamais avec une date lue dans un document. Jamais la date de la facture.')
on conflict (cle) do nothing;
