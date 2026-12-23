-- « Qui facture sur le portail » aussi pour les mutuelles qui ont leur propre portail (23/12 : Ociane Matmut n'accepte
-- pas les robots sur son site ; l'opticien y facture lui-même, comme sur Mercer Pro Santé). Même clé et mêmes choix que
-- le champ des plateformes (20270112_facturation_portail.sql), rangé près des champs de facturation des mutuelles.
-- Strictement additif : un nouveau champ pour le genre « mutuelle », et une nouvelle clé dans la carte d'Ociane Matmut,
-- fusionnée avec ses réponses existantes (aucune autre clé n'est touchée). Vide = Miya facture sur le portail, comme avant.
-- La réponse est rangée comme celles écrites depuis « La norme » : le libellé du choix, dans reponses.facturation_portail.
-- Le site lit ce réglage pour un dossier qui ne nomme aucune plateforme (ou qui nomme le portail de la mutuelle) ;
-- une demande passée par une plateforme (Almerys, Viamedis…) se facture toujours sur cette plateforme.

insert into public.champs_norme (genre, cle, nom, question, type, options, plusieurs, qui, facultatif, ordre, onglet)
select 'mutuelle', 'facturation_portail', 'Qui facture sur le portail', 'Qui clique sur « Facturer » sur le portail ?', 'choix',
  array['Miya facture sur le portail', 'L''opticien facture lui-même sur le portail'], false, 'tous', true,
  -- rangé près de « Signature de la facture » / « À saisir pour facturer » (même rubrique)
  coalesce((select ordre from public.champs_norme where genre = 'mutuelle' and cle = 'signature_facture'),
    (select ordre from public.champs_norme where genre = 'mutuelle' and cle = 'donnees_facture'), 49),
  coalesce((select nullif(onglet, '') from public.champs_norme where genre = 'mutuelle' and cle = 'signature_facture'),
    (select nullif(onglet, '') from public.champs_norme where genre = 'mutuelle' and cle = 'donnees_facture'), 'Facture et paiement')
where not exists (select 1 from public.champs_norme where genre = 'mutuelle' and cle = 'facturation_portail');

-- Ociane Matmut (mutuelle du catalogue commun) : l'opticien facture lui-même. Réponse fusionnée, et confirmée
-- (décision de l'opticienne, 23/12). Une réponse déjà donnée dans « La norme » n'est pas remplacée.
update public.cartes_catalogue
set reponses = coalesce(reponses, '{}'::jsonb) || jsonb_build_object('facturation_portail', 'L''opticien facture lui-même sur le portail'),
  confirmes = case when 'facturation_portail' = any(confirmes) then confirmes else array_append(confirmes, 'facturation_portail') end,
  updated_at = now()
where mutuelle_id = '6930eaed-e76e-47ce-970b-f1c0705d4f77' and coalesce(reponses->>'facturation_portail', '') = '';

-- Carte absente : elle est créée avec cette seule réponse
insert into public.cartes_catalogue (mutuelle_id, reponses, confirmes)
select '6930eaed-e76e-47ce-970b-f1c0705d4f77', jsonb_build_object('facturation_portail', 'L''opticien facture lui-même sur le portail'),
  array['facturation_portail']
where exists (select 1 from public.mutuelles where id = '6930eaed-e76e-47ce-970b-f1c0705d4f77' and owner_id is null)
  and not exists (select 1 from public.cartes_catalogue where mutuelle_id = '6930eaed-e76e-47ce-970b-f1c0705d4f77');
