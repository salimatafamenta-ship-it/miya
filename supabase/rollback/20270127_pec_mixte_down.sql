-- Retour arrière de 20270127_pec_mixte.sql : retire les quatre réglages « lunettes et lentilles » des genres plateforme et
-- mutuelle, et les réponses posées par la migration dans la carte de Korelio (seulement celles restées identiques). Les
-- autres réponses de la carte restent telles quelles ; la carte elle-même est gardée. Le site et le robot reviennent
-- alors au fonctionnement d'avant (réponse absente = deux dossiers, deux demandes).
-- Attention : les réponses données depuis dans « La norme » pour d'autres fiches restent dans leurs réponses (sans le
-- champ, elles ne s'affichent plus ; le site les lirait encore). Les dossiers mis en attente (dossiers.attente, genre
-- « facturation_lunettes ») gardent leur attente : levez-la depuis la fiche du dossier si besoin.
-- Avant d'appliquer, vérifier EN LECTURE SEULE qu'aucun de ces champs n'existait avant la migration (même clé créée à
-- la main dans « La norme ») : ils seraient supprimés aussi. Lecture :
--   select genre, cle, nom, updated_at from public.champs_norme
--   where genre in ('plateforme', 'mutuelle') and cle in ('pec_mixte', 'pec_simultanees', 'deblocage_deuxieme_pec', 'saisie_mixte');
-- Seules les lignes au nom posé par la migration sont retirées (un champ renommé depuis reste : retirez-le dans « La norme »).
delete from public.champs_norme
where genre in ('plateforme', 'mutuelle') and cle in ('pec_mixte', 'pec_simultanees', 'deblocage_deuxieme_pec', 'saisie_mixte')
  and nom in ('PEC mixtes lunettes et lentilles', 'PEC simultanées', 'PEC suivante : condition de déblocage', 'Saisie de l''équipement mixte');

update public.cartes_catalogue
set reponses = reponses - 'pec_mixte', confirmes = array_remove(confirmes, 'pec_mixte'), updated_at = now()
where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3' and reponses->>'pec_mixte' = 'Oui';

update public.cartes_catalogue
set reponses = reponses - 'pec_simultanees', confirmes = array_remove(confirmes, 'pec_simultanees'), updated_at = now()
where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3' and reponses->>'pec_simultanees' = 'Non';

update public.cartes_catalogue
set reponses = reponses - 'deblocage_deuxieme_pec', confirmes = array_remove(confirmes, 'deblocage_deuxieme_pec'), updated_at = now()
where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3' and reponses->>'deblocage_deuxieme_pec' = 'Facturation de la première';

update public.cartes_catalogue
set reponses = reponses - 'saisie_mixte', confirmes = array_remove(confirmes, 'saisie_mixte'), updated_at = now()
where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3'
  and reponses->>'saisie_mixte' = 'Une seule visite lunettes dans le logiciel. Composer normalement l''équipement lunettes. Ajouter les lentilles dans la rubrique Divers avec leurs références, quantités et tarifs. Une seule demande de PEC mixte. Les deux ordonnances et l''accord sur la même visite.';
