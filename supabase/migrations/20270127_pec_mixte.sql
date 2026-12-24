-- Lunettes et lentilles d'un même client (demande de l'opticienne du 24/12, « Particularité Korelio ») : quatre réglages
-- de « La norme » sur la fiche d'une plateforme ou d'une mutuelle, lus par le site (lib/pec-mixte.ts) et par le robot
-- (consigne écrite en tête des missions de demande, outil « consulter_fiche ») :
--   pec_mixte               Autorise les PEC mixtes lunettes et lentilles            Oui / Non / À confirmer
--   pec_simultanees         Autorise plusieurs PEC simultanées pour un même bénéficiaire  Oui / Non / À confirmer
--   deblocage_deuxieme_pec  Condition de déblocage de la deuxième PEC              Facturation / Paiement / Autre / Aucune
--   saisie_mixte            Mode de saisie de l'équipement mixte dans le logiciel (texte, selon sa version)
-- Règle générale de la créatrice (qui = 'tous') : l'opticien ne voit jamais ces questions. Réponse vide ou « À confirmer » :
-- tout se passe exactement comme avant (deux dossiers, deux demandes).
-- Strictement additif et rejouable : quatre champs pour les genres plateforme et mutuelle (rubrique « Demande », au rang
-- de « Deux équipements » : à rang égal, La norme range par nom, d'où ces noms qui se suivent), et les réponses de
-- Korelio (catalogue commun) posées seulement là où la case est vide.
-- Aucun parcours ni aucune action (savoir_faire) n'est touché.

insert into public.champs_norme (genre, cle, nom, question, type, options, plusieurs, qui, facultatif, ordre, onglet)
select g.genre, c.cle, c.nom, c.question, c.type, c.options, false, 'tous', true,
  coalesce((select ordre from public.champs_norme where genre = g.genre and cle = 'double_equipement'), g.ordre),
  coalesce((select nullif(onglet, '') from public.champs_norme where genre = g.genre and cle = 'double_equipement'), 'Demande')
from (values ('plateforme', 65), ('mutuelle', 44)) as g(genre, ordre)
cross join (values
  ('pec_mixte', 'PEC mixtes lunettes et lentilles', 'Autorise les PEC mixtes lunettes et lentilles ?', 'choix',
    array['Oui', 'Non', 'À confirmer']),
  ('pec_simultanees', 'PEC simultanées', 'Autorise plusieurs PEC simultanées pour un même bénéficiaire ?', 'choix',
    array['Oui', 'Non', 'À confirmer']),
  ('deblocage_deuxieme_pec', 'PEC suivante : condition de déblocage', 'Condition de déblocage de la deuxième PEC', 'choix',
    array['Facturation de la première', 'Paiement de la première', 'Autre condition', 'Aucune']),
  ('saisie_mixte', 'Saisie de l''équipement mixte', 'Mode de saisie de l''équipement mixte dans le logiciel, selon sa version', 'texte',
    '{}'::text[])
) as c(cle, nom, question, type, options)
where not exists (select 1 from public.champs_norme n where n.genre = g.genre and n.cle = c.cle);

-- Korelio (plateforme du catalogue commun) : demande mixte permise, pas deux demandes en même temps, la deuxième après
-- la facturation de la première, et la saisie mixte décrite par l'opticienne. Chaque réponse n'est posée que si la case
-- est vide (une réponse déjà donnée dans « La norme » n'est jamais remplacée), puis confirmée.
update public.cartes_catalogue
set reponses = coalesce(reponses, '{}'::jsonb) || jsonb_build_object('pec_mixte', 'Oui'),
  confirmes = case when 'pec_mixte' = any(confirmes) then confirmes else array_append(confirmes, 'pec_mixte') end,
  updated_at = now()
where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3' and coalesce(reponses->>'pec_mixte', '') = '';

update public.cartes_catalogue
set reponses = coalesce(reponses, '{}'::jsonb) || jsonb_build_object('pec_simultanees', 'Non'),
  confirmes = case when 'pec_simultanees' = any(confirmes) then confirmes else array_append(confirmes, 'pec_simultanees') end,
  updated_at = now()
where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3' and coalesce(reponses->>'pec_simultanees', '') = '';

update public.cartes_catalogue
set reponses = coalesce(reponses, '{}'::jsonb) || jsonb_build_object('deblocage_deuxieme_pec', 'Facturation de la première'),
  confirmes = case when 'deblocage_deuxieme_pec' = any(confirmes) then confirmes else array_append(confirmes, 'deblocage_deuxieme_pec') end,
  updated_at = now()
where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3' and coalesce(reponses->>'deblocage_deuxieme_pec', '') = '';

update public.cartes_catalogue
set reponses = coalesce(reponses, '{}'::jsonb) || jsonb_build_object('saisie_mixte',
    'Une seule visite lunettes dans le logiciel. Composer normalement l''équipement lunettes. Ajouter les lentilles dans la rubrique Divers avec leurs références, quantités et tarifs. Une seule demande de PEC mixte. Les deux ordonnances et l''accord sur la même visite.'),
  confirmes = case when 'saisie_mixte' = any(confirmes) then confirmes else array_append(confirmes, 'saisie_mixte') end,
  updated_at = now()
where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3' and coalesce(reponses->>'saisie_mixte', '') = '';

-- Carte absente : elle est créée avec ces seules réponses
insert into public.cartes_catalogue (plateforme_id, reponses, confirmes)
select '8f039bd8-4860-4887-8a08-fde4604f47d3',
  jsonb_build_object('pec_mixte', 'Oui', 'pec_simultanees', 'Non', 'deblocage_deuxieme_pec', 'Facturation de la première',
    'saisie_mixte', 'Une seule visite lunettes dans le logiciel. Composer normalement l''équipement lunettes. Ajouter les lentilles dans la rubrique Divers avec leurs références, quantités et tarifs. Une seule demande de PEC mixte. Les deux ordonnances et l''accord sur la même visite.'),
  array['pec_mixte', 'pec_simultanees', 'deblocage_deuxieme_pec', 'saisie_mixte']
where exists (select 1 from public.plateformes_tp where id = '8f039bd8-4860-4887-8a08-fde4604f47d3' and owner_id is null)
  and not exists (select 1 from public.cartes_catalogue where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3');
