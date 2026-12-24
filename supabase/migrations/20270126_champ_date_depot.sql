-- Fiche du dossier : le champ « Date de dépôt / d'envoi » (demande de l'opticienne, 24/12 : « dès que l'opticien
-- marque facturé, la date de dépôt ou la date d'envoi doit être dans le dossier »). Rempli tout seul au clic
-- « Facturé sur … » ou à « Envoyée à la mutuelle » (lib/date-depot.ts), modifiable par l'opticien comme les autres
-- champs. Ajout seulement : aucune donnée existante n'est modifiée, aucune échéance n'est recalculée (le suivi du
-- paiement part toujours de details.envoyee_le de la facture). Le code marche avant cette migration : la date est déjà
-- écrite dans dossiers.champs.date_depot, la fiche la montre une fois le champ ajouté.
insert into public.champs_dossier (cle, nom, type, options, section, types_dossier, ordre, consigne) values
  ('date_depot', 'Date de dépôt / d''envoi', 'date', '{}'::text[], 'facturation', array['tous'], 155,
   'La date à laquelle la facture a été déposée sur le portail de la plateforme ou envoyée à la mutuelle (e-mail, envoi par Miya). Remplie toute seule au clic « Facturé sur … » ou à l''envoi. Jamais la date de la facture.')
on conflict (cle) do nothing;
