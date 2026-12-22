-- « Qui facture sur le portail » : réglage de « La norme » par plateforme (22/12 : Mercer Pro Santé refuse la
-- facturation faite depuis le Chrome piloté par Miya, erreur 403 ; l'opticien facture lui-même sur ce portail).
-- Strictement additif : un nouveau champ, et une nouvelle clé dans la carte de Mercer Pro Santé, fusionnée avec ses
-- réponses existantes (aucune autre clé n'est touchée). Vide = Miya facture sur le portail, comme avant.
-- La réponse est rangée comme celles écrites depuis « La norme » : le libellé du choix, dans reponses.facturation_portail.

insert into public.champs_norme (genre, cle, nom, question, type, options, plusieurs, qui, facultatif, ordre, onglet)
select 'plateforme', 'facturation_portail', 'Qui facture sur le portail', 'Qui clique sur « Facturer » sur le portail ?', 'choix',
  array['Miya facture sur le portail', 'L''opticien facture lui-même sur le portail'], false, 'tous', true,
  -- rangé près de « facturation » (même rubrique, juste après)
  coalesce((select ordre from public.champs_norme where genre = 'plateforme' and cle = 'facturation'), 75),
  coalesce((select nullif(onglet, '') from public.champs_norme where genre = 'plateforme' and cle = 'facturation'), 'Facture et paiement')
where not exists (select 1 from public.champs_norme where genre = 'plateforme' and cle = 'facturation_portail');

-- Mercer Pro Santé : l'opticien facture lui-même. Réponse fusionnée, et confirmée (décision de l'opticienne, 22/12).
update public.cartes_catalogue
set reponses = coalesce(reponses, '{}'::jsonb) || jsonb_build_object('facturation_portail', 'L''opticien facture lui-même sur le portail'),
  confirmes = case when 'facturation_portail' = any(confirmes) then confirmes else array_append(confirmes, 'facturation_portail') end,
  updated_at = now()
where plateforme_id = 'c15f083f-e90b-4656-9105-000a731d8d09' and coalesce(reponses->>'facturation_portail', '') = '';

insert into public.cartes_catalogue (plateforme_id, reponses, confirmes)
select 'c15f083f-e90b-4656-9105-000a731d8d09', jsonb_build_object('facturation_portail', 'L''opticien facture lui-même sur le portail'),
  array['facturation_portail']
where exists (select 1 from public.plateformes_tp where id = 'c15f083f-e90b-4656-9105-000a731d8d09')
  and not exists (select 1 from public.cartes_catalogue where plateforme_id = 'c15f083f-e90b-4656-9105-000a731d8d09');
