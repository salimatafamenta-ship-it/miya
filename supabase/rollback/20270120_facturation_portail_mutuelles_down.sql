-- Retour arrière de 20270120_facturation_portail_mutuelles.sql : retire le champ « Qui facture sur le portail » du
-- genre « mutuelle » et la réponse posée par la migration dans la carte d'Ociane Matmut (seulement si elle n'a pas été
-- changée depuis). Les autres réponses de la carte restent telles quelles ; la carte elle-même est gardée. Le champ
-- des plateformes (Mercer Pro Santé) n'est pas touché.
delete from public.champs_norme where genre = 'mutuelle' and cle = 'facturation_portail';

update public.cartes_catalogue
set reponses = reponses - 'facturation_portail', confirmes = array_remove(confirmes, 'facturation_portail'), updated_at = now()
where mutuelle_id = '6930eaed-e76e-47ce-970b-f1c0705d4f77'
  and reponses->>'facturation_portail' = 'L''opticien facture lui-même sur le portail';
