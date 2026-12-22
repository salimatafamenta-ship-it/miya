-- Retour arrière de 20270112_facturation_portail.sql : retire le champ « Qui facture sur le portail » et la réponse
-- posée par la migration dans la carte de Mercer Pro Santé (seulement si elle n'a pas été changée depuis). Les autres
-- réponses de la carte restent telles quelles ; la carte elle-même est gardée.
delete from public.champs_norme where genre = 'plateforme' and cle = 'facturation_portail';

update public.cartes_catalogue
set reponses = reponses - 'facturation_portail', confirmes = array_remove(confirmes, 'facturation_portail'), updated_at = now()
where plateforme_id = 'c15f083f-e90b-4656-9105-000a731d8d09'
  and reponses->>'facturation_portail' = 'L''opticien facture lui-même sur le portail';
