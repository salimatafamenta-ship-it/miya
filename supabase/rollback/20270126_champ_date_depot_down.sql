-- Retour arrière de 20270126_champ_date_depot.sql : retire le champ « Date de dépôt / d'envoi » de la fiche du dossier.
-- Les dates déjà écrites restent dans dossiers.champs.date_depot (rien n'est perdu, la fiche ne les montre plus) ; les
-- échéances des factures ne dépendent pas de ce champ.
delete from public.champs_dossier where cle = 'date_depot';
