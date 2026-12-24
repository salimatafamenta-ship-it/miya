-- Retour arrière de 20270126_champ_date_depot.sql : retire le champ « Date de dépôt / d'envoi » de la fiche du dossier,
-- seulement la ligne que la migration ajoute (un champ de même clé créé avant par la créatrice, avec un autre nom, une
-- autre section ou un autre ordre, reste). Les dates de dépôt sont sur les factures (details.envoyee_le) : rien n'est
-- perdu, les échéances ne dépendent pas de ce champ.
delete from public.champs_dossier where cle = 'date_depot' and nom = 'Date de dépôt / d''envoi' and section = 'facturation' and ordre = 155;
